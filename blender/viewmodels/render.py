# Renders the view-model frames from art/blender/vm_<weapon>.blend into art/view/<weapon>/:
#   <state>_<n>.png     colour (chunky pixel art, hard alpha)
#   <state>_<n>_n.png   camera-space normal map (x right, y up, z toward the viewer; RGB = n*0.5+0.5), same alpha
#   frames.json         {"<state>_<n>": {"sx", "sy", "w", "h"}}: top-left of the frame on the 640x360 screen at rest
# Frames are the timeline markers in the .blend (idle_0, fire_0, ...). Edit the .blend, then run:
#   python3 blender/viewmodels/render.py [old_faithful|twang_gun|low_end|all] [--only idle_0,fire_1] [--keep-raw DIR]
#   blender -b art/blender/vm_old_faithful.blend --python blender/viewmodels/render.py -- old_faithful
# PNGs you changed by hand are kept (see art/.placeholders-view.json); delete one to get the render back.
#
# How: four cheap Cycles passes per frame at 3x resolution with emission-only materials (1 sample, no bounces):
# albedo (+ emission), camera-space normal, material id and distance. They are reduced to pixel art here: area
# downscale, hard alpha, soft baked form light, dark ink lines where a nearer part overlaps a farther one, a 1 px
# outline round the silhouette and one limited palette per instrument.
import sys, os, json, time, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import vmlib as L

WEAPONS = ['old_faithful', 'twang_gun', 'low_end']
K = 3                     # supersampling factor
NORMAL_STEP = 8           # normal x/y quantised to 1/8
CROP_BOTTOM = 346         # screen rows below this are always under the HUD bar
PALETTE = 20              # k-means shades per instrument (plus one colour per material)
OUTLINE = np.array([20, 12, 28], np.float32) / 255.0   # #140c1c, same ink as the rest of the game
LIGHT = np.array([-0.35, 0.55, 0.75]); LIGHT /= np.linalg.norm(LIGHT)
TMP = os.path.join(os.environ.get('TMPDIR', '/tmp'), 'sd_vm_render')

# ------------------------------------------------------------------ pass materials
def principled(m):
    if not m.node_tree:
        return None
    return next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)

def setup_pass_nodes(m, idx):
    nt = m.node_tree
    if nt is None:
        try:
            m.use_nodes = True
        except Exception:
            pass
        nt = m.node_tree
    for n in [n for n in nt.nodes if n.name.startswith('SD_')]:
        nt.nodes.remove(n)
    p = principled(m)
    N = lambda t, name: (lambda n: (setattr(n, 'name', name), n)[1])(nt.nodes.new(t))
    # albedo + emission
    ea = N('ShaderNodeEmission', 'SD_alb')
    ee = N('ShaderNodeEmission', 'SD_emit')
    add = N('ShaderNodeAddShader', 'SD_add')
    oa = N('ShaderNodeOutputMaterial', 'SD_out_albedo')
    nt.links.new(ea.outputs[0], add.inputs[0]); nt.links.new(ee.outputs[0], add.inputs[1]); nt.links.new(add.outputs[0], oa.inputs[0])
    if p is not None and p.inputs['Base Color'].is_linked:
        nt.links.new(p.inputs['Base Color'].links[0].from_socket, ea.inputs['Color'])
    # normal
    g = N('ShaderNodeNewGeometry', 'SD_geo')
    vt = N('ShaderNodeVectorTransform', 'SD_vt')
    vt.vector_type = 'NORMAL'; vt.convert_from = 'WORLD'; vt.convert_to = 'CAMERA'
    ma = N('ShaderNodeVectorMath', 'SD_ma'); ma.operation = 'MULTIPLY_ADD'
    ma.inputs[1].default_value = (0.5, 0.5, -0.5)   # Blender camera space has +z forward; ours points at the viewer
    ma.inputs[2].default_value = (0.5, 0.5, 0.5)
    en = N('ShaderNodeEmission', 'SD_nrm')
    on = N('ShaderNodeOutputMaterial', 'SD_out_normal')
    nt.links.new(g.outputs['Normal'], vt.inputs[0]); nt.links.new(vt.outputs[0], ma.inputs[0])
    nt.links.new(ma.outputs[0], en.inputs[0]); nt.links.new(en.outputs[0], on.inputs[0])
    # id: R = material index, G = draws ink lines on what is behind
    ei = N('ShaderNodeEmission', 'SD_id')
    ei.inputs['Color'].default_value = (idx / 255.0, 1.0 if m.get('sd_outline', 1) else 0.0, 0.0, 1.0)
    oi = N('ShaderNodeOutputMaterial', 'SD_out_id')
    nt.links.new(ei.outputs[0], oi.inputs[0])
    # distance from the eye (metres / 4)
    cd = N('ShaderNodeCameraData', 'SD_cam')
    dv = N('ShaderNodeMath', 'SD_div'); dv.operation = 'DIVIDE'; dv.inputs[1].default_value = 4.0
    ed = N('ShaderNodeEmission', 'SD_dist')
    od = N('ShaderNodeOutputMaterial', 'SD_out_depth')
    nt.links.new(cd.outputs['View Distance'], dv.inputs[0]); nt.links.new(dv.outputs[0], ed.inputs['Color'])
    nt.links.new(ed.outputs[0], od.inputs[0])
    for o in (oa, on, oi, od):
        o.target = 'CYCLES'

def update_albedo(m):
    """Copy the (possibly animated) Principled values into the albedo pass nodes for the current frame."""
    nt = m.node_tree
    p = principled(m)
    ea, ee = nt.nodes.get('SD_alb'), nt.nodes.get('SD_emit')
    if ea is None:
        return
    if p is None:
        ea.inputs['Color'].default_value = tuple(m.diffuse_color)
        ee.inputs['Strength'].default_value = 0.0
        return
    if not p.inputs['Base Color'].is_linked:
        ea.inputs['Color'].default_value = tuple(p.inputs['Base Color'].default_value)
    ee.inputs['Color'].default_value = tuple(p.inputs['Emission Color'].default_value)
    ee.inputs['Strength'].default_value = p.inputs['Emission Strength'].default_value * 0.12

def activate(mode):
    for m in bpy.data.materials:
        if not m.node_tree:
            continue
        for n in m.node_tree.nodes:
            if n.type == 'OUTPUT_MATERIAL':
                n.is_active_output = (n.name == 'SD_out_' + mode)

# ------------------------------------------------------------------ render
def setup_render():
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 1
    sc.cycles.use_adaptive_sampling = False
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 0
    sc.cycles.pixel_filter_type = 'BOX'
    sc.cycles.filter_width = 1.0
    sc.cycles.seed = 1
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Raw'
    sc.view_settings.look = 'None'
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.render.image_settings.color_depth = '16'
    sc.render.resolution_percentage = 100 * K
    sc.render.use_persistent_data = True

def render_pass(mode, path):
    activate(mode)
    sc = bpy.context.scene
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return L.read_image(path)

# ------------------------------------------------------------------ pixel-art reduction
def lin2srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)

def reduce(alb, nrm, idp, dep):
    h, w = alb.shape[0] // K, alb.shape[1] // K
    blk = lambda a: a[:h * K, :w * K].reshape(h, K, w, K, -1)
    a = blk(alb)[..., 3]
    cov = a.mean(axis=(1, 3))
    wsum = np.maximum(a.sum(axis=(1, 3)), 1e-6)[..., None]
    col = (blk(alb)[..., :3] * a[..., None]).sum(axis=(1, 3)) / wsum
    n = blk(nrm)[..., :3] * 2 - 1
    n = (n * a[..., None]).sum(axis=(1, 3))
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
    # a visible surface cannot face away; smooth shading at silhouettes sometimes says it does
    n[..., 2] = np.maximum(n[..., 2], 0.05)
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
    # id/depth: the nearest opaque sample in the block (keeps thin near parts such as strings)
    d = blk(dep)[..., 0] + (1 - blk(dep)[..., 3]) * 100
    flat = d.transpose(0, 2, 1, 3).reshape(h, w, K * K)
    arg = flat.argmin(axis=-1)
    ids = blk(idp)[..., :2].transpose(0, 2, 1, 3, 4).reshape(h, w, K * K, 2)
    idv = np.take_along_axis(ids, arg[..., None, None], axis=2)[:, :, 0]
    depth = np.take_along_axis(flat, arg[..., None], axis=2)[..., 0]
    mask = cov >= 0.5
    return col, n, np.round(idv[..., 0] * 255).astype(int), idv[..., 1] > 0.5, depth, mask

def shift(a, dy, dx, fill):
    """a shifted by (dy, dx) like np.roll, but the edges are filled instead of wrapping round."""
    out = np.full_like(a, fill)
    h, w = a.shape[:2]
    out[max(dy, 0):h + min(dy, 0), max(dx, 0):w + min(dx, 0)] = a[max(-dy, 0):h + min(-dy, 0), max(-dx, 0):w + min(-dx, 0)]
    return out

def shade(col, n, mask, ids, ink_ok, depth):
    lam = np.clip((n * LIGHT).sum(-1), 0, 1)
    c = col * (0.80 + 0.32 * lam)[..., None]
    # ink: darken a pixel when a neighbour belongs to another part that is clearly nearer to the eye
    ink = np.zeros(mask.shape, bool)
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        nid = shift(ids, dy, dx, 0); nd = shift(depth, dy, dx, 100.0)
        nm = shift(mask, dy, dx, False); nok = shift(ink_ok, dy, dx, False)
        ink |= mask & nm & ((nok & (nid != ids) & (nd < depth - 0.012 / 4)) | (nd < depth - 0.035 / 4))
    c[ink] = c[ink] * 0.35 + OUTLINE * 0.65
    return lin2srgb(c)

def outline(c, n, mask):
    """1 px dark outline outside the silhouette; its normal points outward."""
    out = np.zeros(mask.shape, bool)
    vx = np.zeros(mask.shape); vy = np.zeros(mask.shape)
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        nm = shift(mask, dy, dx, False)
        hit = nm & ~mask
        out |= hit
        vx[hit] -= dx; vy[hit] += dy    # from the shape toward this pixel (image y down -> normal y up)
    c = c.copy(); n = n.copy()
    c[out] = lin2srgb(OUTLINE)
    on = np.stack([vx, vy, np.full(mask.shape, 0.6)], -1)
    on /= np.linalg.norm(on, axis=-1, keepdims=True)
    n[out] = on[out]
    return c, n, mask | out

def kmeans(px, k, iters=14):
    rng = np.random.default_rng(1)
    if len(px) > 60000:
        px = px[rng.choice(len(px), 60000, replace=False)]
    uniq = np.unique(np.round(px * 255) / 255, axis=0)
    k = min(k, len(uniq))
    cen = uniq[rng.choice(len(uniq), k, replace=False)].copy()
    for _ in range(iters):
        d = ((px[:, None, :] - cen[None]) ** 2).sum(-1)
        lab = d.argmin(1)
        for j in range(k):
            sel = px[lab == j]
            if len(sel):
                cen[j] = sel.mean(0)
    return cen

def quantize(c, pal):
    flat = c.reshape(-1, 3)
    out = np.empty_like(flat)
    for s in range(0, len(flat), 50000):
        d = ((flat[s:s + 50000, None, :] - pal[None]) ** 2).sum(-1)
        out[s:s + 50000] = pal[d.argmin(1)]
    return out.reshape(c.shape)

# ------------------------------------------------------------------ main
def render_weapon(weapon, only=None, keep_raw=None):
    blend = os.path.join(L.ART, 'blender', 'vm_%s.blend' % weapon)
    if bpy.data.filepath != blend:
        bpy.ops.wm.open_mainfile(filepath=blend)
    sc = bpy.context.scene
    over = int(sc.get('sd_over', 32))
    setup_render()
    for i, m in enumerate(bpy.data.materials):
        setup_pass_nodes(m, i + 1)
    markers = sorted(sc.timeline_markers, key=lambda m: m.frame)
    if only:
        markers = [m for m in markers if m.name in only]
    os.makedirs(TMP, exist_ok=True)
    frames = []
    t0 = time.time()
    for mk in markers:
        sc.frame_set(mk.frame)
        for m in bpy.data.materials:
            if m.node_tree:
                update_albedo(m)
        raw = {mode: render_pass(mode, os.path.join(TMP, '%s_%s_%s.png' % (weapon, mk.name, mode)))
               for mode in ('albedo', 'normal', 'id', 'depth')}
        col, n, ids, ink_ok, depth, mask = reduce(raw['albedo'], raw['normal'], raw['id'], raw['depth'])
        c = shade(col, n, mask, ids, ink_ok, depth)
        c, n, mask = outline(c, n, mask)
        frames.append((mk.name, c, n, mask))
        print('  %s %s rendered' % (weapon, mk.name), flush=True)
    t_render = time.time() - t0
    # palette: every material's own colour (so small accents such as stickers and logos survive) + k-means shades
    fixed = []
    for m in bpy.data.materials:
        p = principled(m)
        if p is not None and not p.inputs['Base Color'].is_linked:
            fixed.append(lin2srgb(np.array(p.inputs['Base Color'].default_value[:3]) * 0.98))
    fixed.append(lin2srgb(OUTLINE))
    pal = np.concatenate([np.array(fixed), kmeans(np.concatenate([c[m] for (_, c, _, m) in frames]), PALETTE)])
    # normals get a limited set too (chunky facets like hand-shaded pixel art; also keeps the PNGs small)
    prot = L.load_protect()
    outdir = os.path.join(L.ART, 'view', weapon)
    os.makedirs(outdir, exist_ok=True)
    fj = os.path.join(outdir, 'frames.json')
    try:
        with open(fj) as f:
            table = json.load(f)
    except Exception:
        table = {}
    kept = 0
    for name, c, n, mask in frames:
        c = quantize(c, pal)
        # normals in 1/NORMAL_STEP steps of x and y (z from unit length), like the sprites: chunky facets, small PNGs
        q = np.round(n[..., :2] * NORMAL_STEP) / NORMAL_STEP
        z = np.sqrt(np.clip(1 - (q ** 2).sum(-1), 0, 1))
        n = np.concatenate([q, z[..., None]], -1)
        n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
        # nothing below the HUD bar (bottom 40 px) can be seen even with the HUD's bob: drop it
        mask = mask.copy()
        mask[over + CROP_BOTTOM:] = False
        ys, xs = np.nonzero(mask)
        y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        rgba = np.zeros(mask.shape + (4,), np.uint8)
        rgba[..., :3] = np.round(c * 255)
        rgba[..., 3] = mask * 255
        nrm = np.zeros(mask.shape + (4,), np.uint8)
        nrm[..., :3] = np.round(np.clip(n * 0.5 + 0.5, 0, 1) * 255)
        nrm[..., 3] = mask * 255
        rgba[~mask] = 0
        nrm[~mask] = 0
        p_c = os.path.join(outdir, name + '.png')
        p_n = os.path.join(outdir, name + '_n.png')
        if L.may_write(p_c, prot) and L.may_write(p_n, prot):
            L.write_png(p_c, rgba[y0:y1, x0:x1])
            L.write_png(p_n, nrm[y0:y1, x0:x1])
            L.record(p_c, prot); L.record(p_n, prot)
            table[name] = {'sx': int(x0) - over, 'sy': int(y0) - over, 'w': int(x1 - x0), 'h': int(y1 - y0)}
        else:
            kept += 1
            print('  keep %s (changed by hand)' % L.rel(p_c))
    with open(fj, 'w') as f:
        f.write('{\n' + ',\n'.join('  %s: %s' % (json.dumps(k), json.dumps(table[k])) for k in sorted(table)) + '\n}\n')
    L.save_protect(prot)
    print('%s: %d frames in %.1f s (%.2f s/frame)%s' % (weapon, len(frames), t_render, t_render / max(1, len(frames)),
                                                       ', %d kept' % kept if kept else ''))

def main(argv):
    only = None
    if '--only' in argv:
        only = set(argv[argv.index('--only') + 1].split(','))
    names = [a for a in argv if not a.startswith('-') and (only is None or a not in ','.join(only))]
    names = [a for a in names if a in WEAPONS + ['all']] or ['all']
    todo = WEAPONS if 'all' in names else names
    for w in todo:
        render_weapon(w, only)

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    main(argv)

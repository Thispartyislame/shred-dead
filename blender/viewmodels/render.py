# Renders the view-model frames from art/blender/vm_<weapon>.blend into art/view/<weapon>/:
#   <state>_<n>.png     colour = albedo x ambient occlusion (+ the strum glow), straight soft alpha
#   <state>_<n>_n.png   camera-space normal map (x right, y up, z toward the viewer; RGB = n*0.5+0.5), same alpha
#   <state>_<n>_r.png   roughness (grey), same alpha
#   frames.json         {"<state>_<n>": {"sx", "sy", "w", "h"}}: top-left of the frame on the 1280x720 reference
#                       screen at rest (C9); may be negative (the art runs past the edges for bob and sway)
# Frames are the timeline markers in the .blend (idle_0, fire_0, ...). Edit the .blend, then run:
#   python3 blender/viewmodels/render.py [old_faithful|twang_gun|low_end|all] [--only idle_0,fire_1]
#   blender -b art/blender/vm_old_faithful.blend --python blender/viewmodels/render.py -- old_faithful
# PNGs you changed by hand are kept (see art/.placeholders-view.json); delete one to get the render back.
#
# How: three Cycles passes per frame with the materials swapped for emission shaders that output what the engine
# needs: (1) base colour x AO, (2) the shading normal (bump included) in camera space, (3) roughness. They are
# rendered at 2x the reference size with a few samples, then area-downscaled (smooth edges, straight alpha). Only the
# part of the frame that holds the instrument is rendered (a tiny alpha pre-pass finds it). No light is baked in:
# the game lights the instrument with its own lights through the normal and roughness maps.
import sys, os, json, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import vmlib as L

WEAPONS = ['old_faithful', 'twang_gun', 'low_end']
K = 2                     # render at 2x the 1280x720 reference
SAMPLES = 2               # per render pixel (x4 render pixels per output pixel = 8)
CROP_BOTTOM = 692         # reference rows below this are always under the HUD bar (bottom 80 px), even with bob
NORMAL_STEP = 64          # normal x/y quantised to 1/64 (invisible; helps compression)
AO_DIST = 0.025           # metres
TMP = os.path.join(os.environ.get('TMPDIR', '/tmp'), 'sd_vm_render')

# ------------------------------------------------------------------ pass materials
def principled(m):
    if not m.node_tree:
        return None
    return next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)

def setup_pass_nodes(m):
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
    count = [0]

    def N(t, name, **kw):
        n = nt.nodes.new(t)
        n.name = name
        count[0] += 1
        n.location = (700, -900 - 60 * count[0])
        for k, v in kw.items():
            setattr(n, k, v)
        return n

    def src(inp):
        return p.inputs[inp].links[0].from_socket if (p is not None and p.inputs[inp].is_linked) else None

    nsrc = src('Normal')
    # (1) colour: base colour x softened AO, plus emission (the strum flash)
    col = N('ShaderNodeRGB', 'SD_base')
    ao = N('ShaderNodeAmbientOcclusion', 'SD_ao', samples=6, only_local=False)
    ao.inputs['Distance'].default_value = AO_DIST
    if nsrc is not None:
        nt.links.new(nsrc, ao.inputs['Normal'])
    aor = N('ShaderNodeMapRange', 'SD_aor')
    aor.inputs['To Min'].default_value = 0.35
    nt.links.new(ao.outputs['AO'], aor.inputs['Value'])
    aoc = N('ShaderNodeCombineColor', 'SD_aoc')
    for i in range(3):
        nt.links.new(aor.outputs['Result'], aoc.inputs[i])
    mul = N('ShaderNodeMix', 'SD_mul', data_type='RGBA', blend_type='MULTIPLY')
    mul.inputs[0].default_value = 1.0
    nt.links.new(src('Base Color') or col.outputs[0], mul.inputs[6])
    nt.links.new(aoc.outputs[0], mul.inputs[7])
    ea = N('ShaderNodeEmission', 'SD_alb')
    nt.links.new(mul.outputs[2], ea.inputs['Color'])
    ee = N('ShaderNodeEmission', 'SD_emit')
    add = N('ShaderNodeAddShader', 'SD_add')
    nt.links.new(ea.outputs[0], add.inputs[0]); nt.links.new(ee.outputs[0], add.inputs[1])
    oa = N('ShaderNodeOutputMaterial', 'SD_out_albedo', target='CYCLES')
    nt.links.new(add.outputs[0], oa.inputs[0])
    # (2) normal: the shading normal the Principled BSDF uses (bump included), world -> camera space
    vt = N('ShaderNodeVectorTransform', 'SD_vt', vector_type='NORMAL', convert_from='WORLD', convert_to='CAMERA')
    if nsrc is not None:
        nt.links.new(nsrc, vt.inputs[0])
    else:
        g = N('ShaderNodeNewGeometry', 'SD_geo')
        nt.links.new(g.outputs['Normal'], vt.inputs[0])
    ma = N('ShaderNodeVectorMath', 'SD_ma', operation='MULTIPLY_ADD')
    ma.inputs[1].default_value = (0.5, 0.5, -0.5)   # Blender camera space has +z forward; ours points at the viewer
    ma.inputs[2].default_value = (0.5, 0.5, 0.5)
    nt.links.new(vt.outputs[0], ma.inputs[0])
    en = N('ShaderNodeEmission', 'SD_nrm')
    nt.links.new(ma.outputs[0], en.inputs[0])
    on = N('ShaderNodeOutputMaterial', 'SD_out_normal', target='CYCLES')
    nt.links.new(en.outputs[0], on.inputs[0])
    # (3) roughness
    rv = N('ShaderNodeValue', 'SD_rough')
    er = N('ShaderNodeEmission', 'SD_rgh')
    nt.links.new(src('Roughness') or rv.outputs[0], er.inputs['Color'])
    orr = N('ShaderNodeOutputMaterial', 'SD_out_rough', target='CYCLES')
    nt.links.new(er.outputs[0], orr.inputs[0])
    # (0) black, for the alpha pre-pass
    eb = N('ShaderNodeEmission', 'SD_black')
    eb.inputs['Color'].default_value = (0, 0, 0, 1)
    ob = N('ShaderNodeOutputMaterial', 'SD_out_alpha', target='CYCLES')
    nt.links.new(eb.outputs[0], ob.inputs[0])

def update_values(m):
    """Copy the (possibly animated) unlinked Principled values into the pass nodes for the current frame."""
    nt = m.node_tree
    p = principled(m)
    b, ee, rv = nt.nodes.get('SD_base'), nt.nodes.get('SD_emit'), nt.nodes.get('SD_rough')
    if b is None:
        return
    if p is None:
        b.outputs[0].default_value = tuple(m.diffuse_color)
        ee.inputs['Strength'].default_value = 0.0
        rv.outputs[0].default_value = 0.6
        return
    b.outputs[0].default_value = tuple(p.inputs['Base Color'].default_value)
    rv.outputs[0].default_value = p.inputs['Roughness'].default_value
    ee.inputs['Color'].default_value = tuple(p.inputs['Emission Color'].default_value)
    ee.inputs['Strength'].default_value = p.inputs['Emission Strength'].default_value * 0.1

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
    sc.cycles.use_adaptive_sampling = False
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 0
    sc.cycles.pixel_filter_type = 'BLACKMAN_HARRIS'
    sc.cycles.filter_width = 1.5
    sc.cycles.seed = 1
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Raw'
    sc.view_settings.look = 'None'
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.render.image_settings.color_depth = '16'
    sc.render.use_persistent_data = True
    sc.render.use_crop_to_border = False

def render_pass(mode, path, pct, samples, border=None):
    activate(mode)
    sc = bpy.context.scene
    sc.cycles.samples = samples
    sc.render.resolution_percentage = pct
    sc.render.use_border = bool(border)
    if border:
        sc.render.border_min_x, sc.render.border_max_x, sc.render.border_min_y, sc.render.border_max_y = border
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return L.read_image(path)

def lin2srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)

def blocks(a, k):
    h, w = a.shape[0] // k, a.shape[1] // k
    return a[:h * k, :w * k].reshape(h, k, w, k, -1)

def reduce(alb, nrm, rgh):
    """Area downscale by K with alpha weighting -> colour (sRGB), normal, roughness, coverage."""
    a = blocks(alb, K)[..., 3]
    cov = a.mean(axis=(1, 3))
    wsum = np.maximum(a.sum(axis=(1, 3)), 1e-6)
    col = (blocks(alb, K)[..., :3] * a[..., None]).sum(axis=(1, 3)) / wsum[..., None]
    n = (blocks(nrm, K)[..., :3] * 2 - 1) * a[..., None]
    n = n.sum(axis=(1, 3))
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
    n[..., 2] = np.maximum(n[..., 2], 0.05)   # a visible surface cannot face away (smooth shading at silhouettes)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    r = (blocks(rgh, K)[..., 0] * a).sum(axis=(1, 3)) / wsum
    return lin2srgb(col), n, np.clip(r, 0, 1), cov

# ------------------------------------------------------------------ main
def render_weapon(weapon, only=None):
    blend = os.path.join(L.ART, 'blender', 'vm_%s.blend' % weapon)
    if bpy.data.filepath != blend:
        bpy.ops.wm.open_mainfile(filepath=blend)
    sc = bpy.context.scene
    over = int(sc.get('sd_over', 48))
    W, H = sc.render.resolution_x, sc.render.resolution_y      # reference size including the overscan
    setup_render()
    for m in bpy.data.materials:
        setup_pass_nodes(m)
    markers = sorted(sc.timeline_markers, key=lambda m: m.frame)
    if only:
        markers = [m for m in markers if m.name in only]
    os.makedirs(TMP, exist_ok=True)
    prot = L.load_protect()
    outdir = os.path.join(L.ART, 'view', weapon)
    os.makedirs(outdir, exist_ok=True)
    fj = os.path.join(outdir, 'frames.json')
    try:
        with open(fj) as f:
            table = json.load(f)
    except Exception:
        table = {}
    if not only:   # a full render replaces the generated set (frames that no longer exist disappear)
        for f in os.listdir(outdir):
            p = os.path.join(outdir, f)
            if f.endswith('.png') and L.may_write(p, prot):
                os.remove(p)
                prot.pop(L.rel(p), None)
                table.pop(f[:-4], None)
    kept = 0
    t0 = time.time()
    for mk in markers:
        sc.frame_set(mk.frame)
        for m in bpy.data.materials:
            if m.node_tree:
                update_values(m)
        # where is the instrument? (small alpha pre-pass) -> render only that part
        pre = render_pass('alpha', os.path.join(TMP, 'pre.png'), 12, 1)
        ys, xs = np.nonzero(pre[..., 3] > 0)
        if len(xs) == 0:
            print('  %s %s: empty, skipped' % (weapon, mk.name))
            continue
        ph, pw = pre.shape[:2]
        y0 = max(0, int((ys.min() - 2) * H / ph)); y1 = min(H, int((ys.max() + 3) * H / ph) + 1)
        x0 = max(0, int((xs.min() - 2) * W / pw)); x1 = min(W, int((xs.max() + 3) * W / pw) + 1)
        y1 = min(y1, over + CROP_BOTTOM)
        if y1 - y0 < 8:
            print('  %s %s: entirely under the HUD bar; move its pose up (not written)' % (weapon, mk.name))
            continue
        border = (x0 / W, x1 / W, 1 - y1 / H, 1 - y0 / H)
        raw = {mode: render_pass(mode, os.path.join(TMP, '%s_%s.png' % (weapon, mode)), 100 * K, SAMPLES, border)
               [y0 * K:y1 * K, x0 * K:x1 * K] for mode in ('albedo', 'normal', 'rough')}
        col, n, r, a = reduce(raw['albedo'], raw['normal'], raw['rough'])
        q = np.round(n[..., :2] * NORMAL_STEP) / NORMAL_STEP
        n = np.concatenate([q, np.sqrt(np.clip(1 - (q ** 2).sum(-1), 0, 1))[..., None]], -1)
        n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
        a8 = np.round(a * 255).astype(np.uint8)
        a8[a8 < 4] = 0
        vis = a8 > 0
        yy, xx = np.nonzero(vis)
        cy0, cy1, cx0, cx1 = yy.min(), yy.max() + 1, xx.min(), xx.max() + 1
        out = {}
        for suffix, rgb in (('', col), ('_n', n * 0.5 + 0.5), ('_r', np.repeat(r[..., None], 3, -1))):
            img = np.zeros(a.shape + (4,), np.uint8)
            img[..., :3] = np.round(np.clip(rgb, 0, 1) * 255)
            img[..., 3] = a8
            img[~vis] = 0
            out[suffix] = img[cy0:cy1, cx0:cx1]
        paths = {s: os.path.join(outdir, mk.name + s + '.png') for s in out}
        if all(L.may_write(p, prot) for p in paths.values()):
            for s, img in out.items():
                L.write_png(paths[s], img)
                L.record(paths[s], prot)
            table[mk.name] = {'sx': int(x0 + cx0) - over, 'sy': int(y0 + cy0) - over, 'w': int(cx1 - cx0), 'h': int(cy1 - cy0)}
            L.save_protect(prot)   # right away: an interrupted run must not leave files that look hand-made
        else:
            kept += 1
            print('  keep %s (changed by hand)' % L.rel(paths['']))
        print('  %s %s %dx%d (%.0f s)' % (weapon, mk.name, cx1 - cx0, cy1 - cy0, time.time() - t0), flush=True)
    t_render = time.time() - t0
    with open(fj, 'w') as f:
        f.write('{\n' + ',\n'.join('  %s: %s' % (json.dumps(k), json.dumps(table[k])) for k in sorted(table)) + '\n}\n')
    L.save_protect(prot)
    print('%s: %d frames in %.1f s (%.2f s/frame)%s' % (weapon, len(markers), t_render, t_render / max(1, len(markers)),
                                                       ', %d kept' % kept if kept else ''))

def main(argv):
    only = None
    if '--only' in argv:
        only = set(argv[argv.index('--only') + 1].split(','))
    names = [a for a in argv if a in WEAPONS + ['all']] or ['all']
    todo = WEAPONS if 'all' in names else names
    for w in todo:
        render_weapon(w, only)

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    main(argv)

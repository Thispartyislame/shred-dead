# Shared helpers for the first-person view models (build scripts and the renderer).
# Plain bpy + numpy (both ship with Blender). No other dependencies.
import bpy, bmesh, math, os, json, hashlib, struct, zlib
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
ART = os.path.join(ROOT, 'art')
PROTECT_FILE = os.path.join(ART, '.placeholders-view.json')

# ---------------------------------------------------------------- protection
# Files we generate are recorded with their sha1. A file that exists but does not match its record was changed
# by hand (Steve) and is never overwritten. Delete it to get the generated one back.

def sha1_file(p):
    with open(p, 'rb') as f:
        return hashlib.sha1(f.read()).hexdigest()

def load_protect():
    try:
        with open(PROTECT_FILE) as f:
            return json.load(f)
    except Exception:
        return {}

def save_protect(d):
    with open(PROTECT_FILE, 'w') as f:
        f.write('{' + ',\n'.join('%s:%s' % (json.dumps(k), json.dumps(d[k])) for k in sorted(d)) + '}\n')

def rel(p):
    return os.path.relpath(p, ART).replace('\\', '/')

def may_write(p, prot):
    """True if p is missing or still exactly what we generated last time."""
    if not os.path.exists(p):
        return True
    return prot.get(rel(p)) == sha1_file(p)

def record(p, prot):
    prot[rel(p)] = sha1_file(p)

# ---------------------------------------------------------------- PNG io (RGBA8)

def write_png(path, rgba):
    """rgba: numpy uint8 array (h, w, 4), row 0 = top."""
    h, w = rgba.shape[:2]
    raw = b''.join(b'\x00' + rgba[y].tobytes() for y in range(h))
    def chunk(t, d):
        c = struct.pack('>I', len(d)) + t + d
        return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + \
        chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f:
        f.write(data)

def read_image(path):
    """Load any image via Blender as float32 (h, w, 4), row 0 = top, values as stored (no colour transform)."""
    import numpy as np
    im = bpy.data.images.load(path, check_existing=False)
    im.colorspace_settings.name = 'Non-Color'
    w, h = im.size
    a = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return a.reshape(h, w, 4)[::-1].copy()

# ---------------------------------------------------------------- scene and materials

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def srgb(hexstr):
    """'#rrggbb' -> linear rgba tuple (Blender colours are linear)."""
    hexstr = hexstr.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(hexstr[i:i + 2], 16) / 255.0
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (out[0], out[1], out[2], 1.0)

# Material kind per name (build.py fills this): decides the procedural surface detail (colour variation, roughness
# breakup and bump) so the renders read as real materials. Unknown names get 'plastic'.
KINDS = {}

def _n(nt, t, loc, **kw):
    n = nt.nodes.new(t)
    n.location = loc
    for k, v in kw.items():
        if hasattr(n, k):
            setattr(n, k, v)
        else:  # an input socket, e.g. detail=4 -> 'Detail'
            n.inputs[k.replace('_', ' ').title()].default_value = v
    return n

def _mix(nt, a, b, fac, loc, blend='MIX'):
    """Colour mix node: a, b are sockets or rgba tuples, fac socket or float. Returns the colour output."""
    m = _n(nt, 'ShaderNodeMix', loc, data_type='RGBA', blend_type=blend)
    for idx, v in ((6, a), (7, b)):
        if isinstance(v, tuple):
            m.inputs[idx].default_value = v
        else:
            nt.links.new(v, m.inputs[idx])
    if isinstance(fac, (int, float)):
        m.inputs[0].default_value = fac
    else:
        nt.links.new(fac, m.inputs[0])
    return m.outputs[2]

def _tex(nt, kind, loc, scale, coord, stretch=(1, 1, 1), **kw):
    """Procedural texture in object space (metres), optionally stretched along axes (grain, scratches, windings)."""
    mp = _n(nt, 'ShaderNodeMapping', (loc[0] - 200, loc[1]))
    mp.inputs['Scale'].default_value = stretch
    nt.links.new(coord, mp.inputs['Vector'])
    t = _n(nt, kind, loc, **kw)
    nt.links.new(mp.outputs[0], t.inputs['Vector'])
    t.inputs['Scale'].default_value = scale
    return t

def _range(nt, src, a, b, lo, hi, loc):
    r = _n(nt, 'ShaderNodeMapRange', loc)
    nt.links.new(src, r.inputs['Value'])
    r.inputs['From Min'].default_value = a; r.inputs['From Max'].default_value = b
    r.inputs['To Min'].default_value = lo; r.inputs['To Max'].default_value = hi
    return r.outputs['Result']

def mat(name, color, rough=0.6, metal=0.0, emit=None, emit_strength=0.0, outline=True, kind=None):
    """Principled PBR material (what Steve sees and edits in Blender) with procedural detail for its kind:
    lacquer (gloss paint with pick scratches), wood, rosewood, satin, metal, string (wound), leather, glove, skin,
    plastic, head (frosted drum head), paper. The renderer reads Base Color, Roughness and Normal from it."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    kind = kind or KINDS.get(name, 'plastic')
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    p = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    base = srgb(color)
    p.inputs['Base Color'].default_value = base
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    p.inputs['Emission Color'].default_value = srgb(emit or color)
    p.inputs['Emission Strength'].default_value = emit_strength
    if kind == 'skin':
        p.inputs['Subsurface Weight'].default_value = 0.15
        p.inputs['Subsurface Radius'].default_value = (1.0, 0.35, 0.2)
    m.diffuse_color = base
    m['sd_kind'] = kind
    m['sd_outline'] = 1 if outline else 0
    co = _n(nt, 'ShaderNodeTexCoord', (-1400, 0)).outputs['Object']
    dark = tuple([c * 0.72 for c in base[:3]] + [1.0])
    lite = tuple([min(1.0, c * 1.18) for c in base[:3]] + [1.0])
    height = None
    bump_strength, bump_dist = 0.3, 0.0005
    if kind == 'lacquer':
        n1 = _tex(nt, 'ShaderNodeTexNoise', (-900, 300), 6.0, co, detail=4.0)
        p_col = _mix(nt, dark, lite, _range(nt, n1.outputs['Factor'], 0.35, 0.65, 0.35, 0.6, (-700, 300)), (-500, 300))
        # pick scratches: two sets of fine stretched streaks, roughness goes up and the surface dips along them
        s1 = _tex(nt, 'ShaderNodeTexNoise', (-900, -100), 40.0, co, stretch=(1, 30, 1), detail=2.0)
        s2 = _tex(nt, 'ShaderNodeTexNoise', (-900, -400), 40.0, co, stretch=(25, 1, 1), detail=2.0)
        mx = _n(nt, 'ShaderNodeMath', (-700, -250), operation='MAXIMUM')
        nt.links.new(_range(nt, s1.outputs['Factor'], 0.62, 0.70, 0, 1, (-750, -100)), mx.inputs[0])
        nt.links.new(_range(nt, s2.outputs['Factor'], 0.63, 0.70, 0, 1, (-750, -400)), mx.inputs[1])
        nt.links.new(_range(nt, mx.outputs[0], 0, 1, rough, rough + 0.35, (-500, -250)), p.inputs['Roughness'])
        nt.links.new(p_col, p.inputs['Base Color'])
        height = mx.outputs[0]; bump_strength, bump_dist = -0.25, 0.0002
    elif kind in ('wood', 'rosewood', 'satin'):
        st = (1, 18, 18) if kind != 'satin' else (1, 1, 1)
        w = _tex(nt, 'ShaderNodeTexWave', (-900, 300), 30.0 if kind != 'satin' else 4.0, co, stretch=st,
                 wave_type='BANDS', bands_direction='X')
        w.inputs['Distortion'].default_value = 6.0; w.inputs['Detail'].default_value = 3.0
        n1 = _tex(nt, 'ShaderNodeTexNoise', (-900, 0), 40.0, co, stretch=(0.2, 3, 3), detail=6.0)
        f = _n(nt, 'ShaderNodeMath', (-650, 200), operation='MULTIPLY')
        nt.links.new(w.outputs['Factor'], f.inputs[0]); nt.links.new(n1.outputs['Factor'], f.inputs[1])
        amt = 0.85 if kind != 'satin' else 0.35
        nt.links.new(_mix(nt, dark, lite, _range(nt, f.outputs[0], 0.0, 0.6, 0.5 - amt / 2, 0.5 + amt / 2, (-500, 200)), (-300, 300)),
                     p.inputs['Base Color'])
        nt.links.new(_range(nt, n1.outputs['Factor'], 0.3, 0.7, rough - 0.08, rough + 0.12, (-500, -100)), p.inputs['Roughness'])
        height = f.outputs[0]; bump_strength, bump_dist = 0.15, 0.0003
    elif kind in ('metal', 'string'):
        n1 = _tex(nt, 'ShaderNodeTexNoise', (-900, 0), 120.0, co, detail=5.0)
        nt.links.new(_range(nt, n1.outputs['Factor'], 0.3, 0.75, rough, rough + 0.3, (-600, -100)), p.inputs['Roughness'])
        nt.links.new(_mix(nt, dark, base, _range(nt, n1.outputs['Factor'], 0.3, 0.7, 0.6, 1.0, (-600, 200)), (-300, 300)),
                     p.inputs['Base Color'])
        if kind == 'string':  # windings around the string's own axis (local X)
            w = _tex(nt, 'ShaderNodeTexWave', (-900, -300), 1400.0, co, wave_type='BANDS', bands_direction='X')
            height = w.outputs['Factor']; bump_strength, bump_dist = 0.6, 0.0002
        else:
            height = n1.outputs['Factor']; bump_strength, bump_dist = 0.05, 0.0002
    elif kind in ('leather', 'glove'):
        # soft folds (large, low noise) + pebbled grain (fine noise); matte where folded, a little sheen on the rises
        folds = _tex(nt, 'ShaderNodeTexNoise', (-900, 300), 14.0 if kind == 'leather' else 30.0, co, detail=2.0)
        grain = _tex(nt, 'ShaderNodeTexNoise', (-900, 0), 700.0 if kind == 'leather' else 1100.0, co, detail=1.0)
        h = _n(nt, 'ShaderNodeMath', (-650, 150), operation='MULTIPLY_ADD')
        nt.links.new(grain.outputs['Factor'], h.inputs[0]); h.inputs[1].default_value = 0.08
        nt.links.new(_range(nt, folds.outputs['Factor'], 0.3, 0.7, 0.0, 1.0, (-700, 300)), h.inputs[2])
        nt.links.new(_mix(nt, dark, lite, _range(nt, folds.outputs['Factor'], 0.3, 0.7, 0.2, 0.6, (-500, -150)), (-300, 300)),
                     p.inputs['Base Color'])
        nt.links.new(_range(nt, folds.outputs['Factor'], 0.3, 0.7, rough + 0.12, rough - 0.12, (-500, -300)), p.inputs['Roughness'])
        height = h.outputs[0]; bump_strength, bump_dist = 0.6, 0.004
    elif kind == 'skin':
        n1 = _tex(nt, 'ShaderNodeTexNoise', (-900, 300), 30.0, co, detail=3.0)
        nt.links.new(_mix(nt, base, srgb('#c97a62'), _range(nt, n1.outputs['Factor'], 0.4, 0.7, 0.0, 0.45, (-700, 300)), (-500, 300)),
                     p.inputs['Base Color'])
        pores = _tex(nt, 'ShaderNodeTexNoise', (-900, 0), 900.0, co, detail=2.0)
        nt.links.new(_range(nt, pores.outputs['Factor'], 0.3, 0.7, rough - 0.08, rough + 0.08, (-600, -100)), p.inputs['Roughness'])
        height = pores.outputs['Factor']; bump_strength, bump_dist = 0.12, 0.0002
    elif kind == 'head':
        n1 = _tex(nt, 'ShaderNodeTexNoise', (-900, 300), 25.0, co, detail=6.0)
        nt.links.new(_mix(nt, dark, lite, _range(nt, n1.outputs['Factor'], 0.3, 0.7, 0.25, 0.6, (-700, 300)), (-500, 300)),
                     p.inputs['Base Color'])
        fr = _tex(nt, 'ShaderNodeTexNoise', (-900, 0), 1500.0, co, detail=1.0)
        height = fr.outputs['Factor']; bump_strength, bump_dist = 0.35, 0.0002
    else:  # plastic, paper, stickers
        n1 = _tex(nt, 'ShaderNodeTexNoise', (-900, 0), 60.0, co, detail=4.0)
        nt.links.new(_range(nt, n1.outputs['Factor'], 0.3, 0.7, rough - 0.05, rough + 0.1, (-600, -100)), p.inputs['Roughness'])
        height = n1.outputs['Factor']; bump_strength, bump_dist = 0.03, 0.0002
    if height is not None:
        b = _n(nt, 'ShaderNodeBump', (-250, -400))
        b.inputs['Strength'].default_value = abs(bump_strength)
        b.invert = bump_strength < 0
        b.inputs['Distance'].default_value = bump_dist
        nt.links.new(height, b.inputs['Height'])
        nt.links.new(b.outputs['Normal'], p.inputs['Normal'])
    return m

def link(obj, parent=None):
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj

def empty(name, parent=None, loc=(0, 0, 0), rot=(0, 0, 0)):
    o = bpy.data.objects.new(name, None)
    o.empty_display_size = 0.05
    o.location = loc
    o.rotation_euler = rot
    return link(o, parent)

def mesh_obj(name, verts, faces, material, parent=None, smooth=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    if smooth is not None:
        for i, p in enumerate(me.polygons):
            p.use_smooth = smooth(i, p) if callable(smooth) else bool(smooth)
    me.materials.append(material)
    return link(bpy.data.objects.new(name, me), parent)

# ---------------------------------------------------------------- shapes

def chaikin(pts, n=3, closed=True):
    pts = [Vector(p) for p in pts]
    for _ in range(n):
        out = []
        m = len(pts) if closed else len(pts) - 1
        if not closed:
            out.append(pts[0])
        for i in range(m):
            a, b = pts[i], pts[(i + 1) % len(pts)]
            out.append(a * 0.75 + b * 0.25)
            out.append(a * 0.25 + b * 0.75)
        if not closed:
            out.append(pts[-1])
        pts = out
    return pts

def circle(r, n=48, cx=0.0, cy=0.0):
    return [Vector((cx + r * math.cos(2 * math.pi * i / n), cy + r * math.sin(2 * math.pi * i / n))) for i in range(n)]

def rrect(w, h, r, n=4, cx=0.0, cy=0.0):
    pts = []
    for (sx, sy, a0) in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        ccx, ccy = cx + sx * (w / 2 - r), cy + sy * (h / 2 - r)
        for k in range(n + 1):
            a = math.radians(a0 + 90 * k / n)
            pts.append(Vector((ccx + r * math.cos(a), ccy + r * math.sin(a))))
    return pts

def _area(pts):
    return sum(pts[i].x * pts[(i + 1) % len(pts)].y - pts[(i + 1) % len(pts)].x * pts[i].y for i in range(len(pts))) / 2

def slab(name, outline, h, r, material, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), steps=3, z0=None):
    """Extrude a closed 2D outline (in local XY) to thickness h along Z with rounded edges of radius r.
    Bottom at z0 (default -h/2)."""
    pts = [Vector((p[0], p[1])) for p in outline]
    if _area(pts) < 0:
        pts.reverse()
    n = len(pts)
    inward = []
    for i in range(n):
        a, b = pts[i - 1], pts[(i + 1) % n]
        t = (b - a).normalized()
        inward.append(Vector((-t.y, t.x)))  # CCW polygon: left normal points inside
    zb = -h / 2 if z0 is None else z0
    zt = zb + h
    r = min(r, h / 2 - 1e-4) if h > 2e-4 else 0
    rings = []
    # bottom arc then top arc: (offset, z)
    prof = []
    for k in range(steps + 1):
        t = math.pi / 2 * k / steps
        prof.append((r * (1 - math.sin(t)), zb + r * (1 - math.cos(t))))
    for k in range(steps + 1):
        t = math.pi / 2 * k / steps
        prof.append((r * (1 - math.cos(t)), zt - r + r * math.sin(t)))
    verts = []
    for off, z in prof:
        for i in range(n):
            p = pts[i] + inward[i] * off
            verts.append((p.x, p.y, z))
    faces = []
    R = len(prof)
    for j in range(R - 1):
        for i in range(n):
            a = j * n + i
            b = j * n + (i + 1) % n
            faces.append((a, b, b + n, a + n))
    nside = len(faces)
    faces.append(tuple(range(n - 1, -1, -1)))  # bottom
    faces.append(tuple(range((R - 1) * n, R * n)))  # top
    o = mesh_obj(name, verts, faces, material, parent, smooth=lambda i, p: i < nside)
    o.location = loc
    o.rotation_euler = rot
    return o

def tube(name, points, radii, material, parent=None, sides=10, caps=True, up=(0, 0, 1)):
    """Smooth tube through 3D points (local coords) with a radius per point and rounded caps."""
    P = [Vector(p) for p in points]
    if isinstance(radii, (int, float)):
        radii = [radii] * len(P)
    R = list(radii)
    if caps:
        d0 = (P[0] - P[1]).normalized()
        d1 = (P[-1] - P[-2]).normalized()
        capA = [(P[0] + d0 * R[0] * math.sin(math.radians(a)), R[0] * math.cos(math.radians(a))) for a in (60, 30)]
        capB = [(P[-1] + d1 * R[-1] * math.sin(math.radians(a)), R[-1] * math.cos(math.radians(a))) for a in (30, 60)]
        P = [c[0] for c in reversed(capA)] + P + [c[0] for c in capB]
        R = [c[1] for c in reversed(capA)] + R + [c[1] for c in capB]
    n = len(P)
    upv = Vector(up)
    verts = []
    prev_side = None
    for i in range(n):
        t = (P[min(i + 1, n - 1)] - P[max(i - 1, 0)]).normalized()
        side = t.cross(upv)
        if side.length < 1e-4:
            side = t.cross(Vector((1, 0, 0)))
        side.normalize()
        if prev_side is not None and side.dot(prev_side) < 0:
            side = -side
        prev_side = side
        up2 = side.cross(t).normalized()
        for k in range(sides):
            a = 2 * math.pi * k / sides
            v = P[i] + (side * math.cos(a) + up2 * math.sin(a)) * R[i]
            verts.append(tuple(v))
    faces = []
    for i in range(n - 1):
        for k in range(sides):
            a = i * sides + k
            b = i * sides + (k + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    if caps:
        verts.append(tuple(P[0] + (P[0] - P[1]).normalized() * 1e-4))
        verts.append(tuple(P[-1] + (P[-1] - P[-2]).normalized() * 1e-4))
        c0, c1 = len(verts) - 2, len(verts) - 1
        for k in range(sides):
            faces.append((c0, (k + 1) % sides, k))
            base = (n - 1) * sides
            faces.append((c1, base + k, base + (k + 1) % sides))
    return mesh_obj(name, verts, faces, material, parent, smooth=True)

def box(name, size, material, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), r=0.003):
    sx, sy, sz = size
    o = slab(name, rrect(sx, sy, min(r, sx / 2.01, sy / 2.01), 2), sz, r, material, parent, loc, rot, steps=2)
    return o

def sphere(name, r, material, parent=None, loc=(0, 0, 0), scale=(1, 1, 1), seg=16):
    rings = seg // 2
    verts = [(0, 0, -r)]
    for j in range(1, rings):
        ph = -math.pi / 2 + math.pi * j / rings
        for k in range(seg):
            a = 2 * math.pi * k / seg
            verts.append((r * math.cos(ph) * math.cos(a), r * math.cos(ph) * math.sin(a), r * math.sin(ph)))
    verts.append((0, 0, r))
    faces = []
    for k in range(seg):
        faces.append((0, 1 + (k + 1) % seg, 1 + k))
    for j in range(rings - 2):
        for k in range(seg):
            a = 1 + j * seg + k
            b = 1 + j * seg + (k + 1) % seg
            faces.append((a, b, b + seg, a + seg))
    top = len(verts) - 1
    base = 1 + (rings - 2) * seg
    for k in range(seg):
        faces.append((top, base + k, base + (k + 1) % seg))
    o = mesh_obj(name, verts, faces, material, parent, smooth=True)
    o.location = loc
    o.scale = scale
    return o

def basis(x, z, origin):
    """Matrix whose local X points along x and local Z along (z made perpendicular to x)."""
    x = Vector(x).normalized()
    z = Vector(z)
    z = (z - x * z.dot(x)).normalized()
    y = z.cross(x)
    m = Matrix((x, y, z)).transposed().to_4x4()
    m.translation = Vector(origin)
    return m

# ---------------------------------------------------------------- keyframes

def key(obj, frame, loc=None, rot=None, scale=None):
    if loc is not None:
        obj.location = loc
        obj.keyframe_insert('location', frame=frame)
    if rot is not None:
        obj.rotation_euler = rot
        obj.keyframe_insert('rotation_euler', frame=frame)
    if scale is not None:
        obj.scale = scale
        obj.keyframe_insert('scale', frame=frame)

def key_emit(material, frame, strength):
    p = next(n for n in material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    s = p.inputs['Emission Strength']
    s.default_value = strength
    s.keyframe_insert('default_value', frame=frame)

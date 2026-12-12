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

def mat(name, color, rough=0.6, metal=0.0, emit=None, emit_strength=0.0, outline=True):
    """Principled material (what Steve sees and edits). `outline=False` means thin parts (strings, frets) that do
    not draw ink lines on what is behind them."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    p = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    p.inputs['Base Color'].default_value = srgb(color)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    p.inputs['Emission Color'].default_value = srgb(emit or color)
    p.inputs['Emission Strength'].default_value = emit_strength
    m.diffuse_color = srgb(color)
    m['sd_outline'] = 1 if outline else 0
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

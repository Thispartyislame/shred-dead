# Modelling kit for the sprite models (needs bpy): materials and chunky primitives built in world space.
# Units are game units (1 = one grid cell; the player is 0.875 tall). Models face -Y, +Z is up, +X is the model's left.
import math

import bpy  # before bmesh: the pip bpy module provides bmesh only after bpy is imported
import bmesh
import mathutils
from mathutils import Vector

V = Vector


def reset():
    """Empty scene (keeps nothing from the startup file)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = 'METRIC'
    sc.render.fps = 12
    return sc


def link(ob, coll=None):
    (coll or bpy.context.scene.collection).objects.link(ob)
    return ob


# ------------------------------------------------------------------ materials
def hexrgb(h):
    """'#rrggbb' (sRGB, like a colour picker) -> linear RGBA for Blender."""
    if not isinstance(h, str):
        return tuple(h) + ((1.0,) if len(h) == 3 else ())
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    lin = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return (lin[0], lin[1], lin[2], 1.0)


def mat(name, color, rough=0.6, emit=None, emit_strength=1.0, pattern=None, color2=None, scale=10.0, metal=0.0, colors=None,
        ss=0.0, coat=0.0, bump=0.0, bump_scale=200.0, grime=0.0, rough_var=0.0):
    """Principled material. pattern: None | 'stripes' | 'hstripes' | 'plaid' | 'checker' | 'dots' | 'noise' (mixes
    color and color2 with a procedural texture in object space, so it stays put while the model moves)."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    c1 = hexrgb(color)
    bsdf.inputs['Base Color'].default_value = c1
    m.diffuse_color = c1  # what Blender's solid view shows
    if emit is not None:
        e = hexrgb(emit)
        bsdf.inputs['Emission Color'].default_value = e
        bsdf.inputs['Emission Strength'].default_value = emit_strength
    _pbr_extras(m, bsdf, ss, coat, bump, bump_scale, rough_var)
    if pattern:
        c2 = hexrgb(color2 or '#000000')
        tc = nt.nodes.new('ShaderNodeTexCoord')
        mp = nt.nodes.new('ShaderNodeMapping')
        mp.inputs['Scale'].default_value = (scale, scale, scale)
        nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
        mix = nt.nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        mix.inputs['A'].default_value = c1
        mix.inputs['B'].default_value = c2
        fac = None
        if pattern in ('stripes', 'hstripes', 'diag'):
            # bands `1/scale` units apart: horizontal (along Z), vertical (along X) or diagonal
            sep = nt.nodes.new('ShaderNodeSeparateXYZ')
            nt.links.new(mp.outputs['Vector'], sep.inputs[0])
            src = sep.outputs['Z' if pattern == 'hstripes' else 'X']
            if pattern == 'diag':  # x + y + z: diagonal on walls (XZ) and on flat (XY) parts alike
                ad = nt.nodes.new('ShaderNodeMath')
                ad.operation = 'ADD'
                nt.links.new(sep.outputs['X'], ad.inputs[0])
                nt.links.new(sep.outputs['Z'], ad.inputs[1])
                ad2 = nt.nodes.new('ShaderNodeMath')
                ad2.operation = 'ADD'
                nt.links.new(ad.outputs[0], ad2.inputs[0])
                nt.links.new(sep.outputs['Y'], ad2.inputs[1])
                src = ad2.outputs[0]
            fr = nt.nodes.new('ShaderNodeMath')
            fr.operation = 'FRACT'
            nt.links.new(src, fr.inputs[0])
            r = nt.nodes.new('ShaderNodeMath')
            r.operation = 'GREATER_THAN'
            r.inputs[1].default_value = 0.5
            nt.links.new(fr.outputs[0], r.inputs[0])
            fac = r.outputs[0]
        elif pattern == 'checker':
            t = nt.nodes.new('ShaderNodeTexChecker')
            t.inputs['Scale'].default_value = 1.0
            nt.links.new(mp.outputs['Vector'], t.inputs['Vector'])
            fac = t.outputs['Fac']
        elif pattern == 'plaid':
            # two sets of bands (x and z) added: darker where they cross, like flannel
            sep = nt.nodes.new('ShaderNodeSeparateXYZ')
            nt.links.new(mp.outputs['Vector'], sep.inputs[0])
            acc = None
            for ax, wgt in (('X', 0.5), ('Z', 0.5)):
                fr = nt.nodes.new('ShaderNodeMath')
                fr.operation = 'FRACT'
                nt.links.new(sep.outputs[ax], fr.inputs[0])
                gt = nt.nodes.new('ShaderNodeMath')
                gt.operation = 'GREATER_THAN'
                gt.inputs[1].default_value = 0.55
                nt.links.new(fr.outputs[0], gt.inputs[0])
                mu = nt.nodes.new('ShaderNodeMath')
                mu.operation = 'MULTIPLY'
                mu.inputs[1].default_value = wgt
                nt.links.new(gt.outputs[0], mu.inputs[0])
                if acc is None:
                    acc = mu.outputs[0]
                else:
                    ad = nt.nodes.new('ShaderNodeMath')
                    ad.operation = 'ADD'
                    nt.links.new(acc, ad.inputs[0])
                    nt.links.new(mu.outputs[0], ad.inputs[1])
                    acc = ad.outputs[0]
            fac = acc
        elif pattern == 'dots':
            v = nt.nodes.new('ShaderNodeTexVoronoi')
            v.feature = 'F1'
            v.inputs['Scale'].default_value = 1.0
            v.inputs['Randomness'].default_value = 0.4
            nt.links.new(mp.outputs['Vector'], v.inputs['Vector'])
            lt = nt.nodes.new('ShaderNodeMath')
            lt.operation = 'LESS_THAN'
            lt.inputs[1].default_value = 0.22
            nt.links.new(v.outputs['Distance'], lt.inputs[0])
            fac = lt.outputs[0]
        elif pattern == 'swirl':  # psychedelic bands through `colors`
            wv = nt.nodes.new('ShaderNodeTexWave')
            wv.wave_type = 'RINGS'
            wv.inputs['Scale'].default_value = 0.6
            wv.inputs['Distortion'].default_value = 6.0
            wv.inputs['Detail'].default_value = 1.0
            nt.links.new(mp.outputs['Vector'], wv.inputs['Vector'])
            cr = nt.nodes.new('ShaderNodeValToRGB')
            cr.color_ramp.interpolation = 'CONSTANT'
            cols = colors or [color, color2 or '#000000']
            els = cr.color_ramp.elements
            while len(els) < len(cols):
                els.new(0.5)
            for i, c in enumerate(cols):
                els[i].position = i / len(cols)
                els[i].color = hexrgb(c)
            nt.links.new(wv.outputs['Fac'], cr.inputs['Fac'])
            nt.links.new(cr.outputs['Color'], bsdf.inputs['Base Color'])
            if grime:
                _grime(m, bsdf, grime)
            return m
        elif pattern == 'burst':  # sunburst: `colors` from the middle of the part out to its edge (Generated coords)
            tc2 = nt.nodes.new('ShaderNodeTexCoord')
            mp2 = nt.nodes.new('ShaderNodeMapping')
            mp2.inputs['Location'].default_value = (-1, -1, -1)
            mp2.inputs['Scale'].default_value = (2, 2, 2)
            nt.links.new(tc2.outputs['Generated'], mp2.inputs['Vector'])
            gr = nt.nodes.new('ShaderNodeTexGradient')
            gr.gradient_type = 'SPHERICAL'
            nt.links.new(mp2.outputs['Vector'], gr.inputs['Vector'])
            cr = nt.nodes.new('ShaderNodeValToRGB')
            cr.color_ramp.interpolation = 'LINEAR'
            cols = list(reversed(colors or [color, color2 or '#000000']))
            els = cr.color_ramp.elements
            while len(els) < len(cols):
                els.new(0.5)
            for i, c in enumerate(cols):
                els[i].position = i / (len(cols) - 1)
                els[i].color = hexrgb(c)
            nt.links.new(gr.outputs['Fac'], cr.inputs['Fac'])
            nt.links.new(cr.outputs['Color'], bsdf.inputs['Base Color'])
            if grime:
                _grime(m, bsdf, grime)
            return m
        elif pattern == 'noise':
            n = nt.nodes.new('ShaderNodeTexNoise')
            n.inputs['Scale'].default_value = 1.0
            n.inputs['Detail'].default_value = 1.0
            nt.links.new(mp.outputs['Vector'], n.inputs['Vector'])
            cr = nt.nodes.new('ShaderNodeValToRGB')
            cr.color_ramp.interpolation = 'CONSTANT'
            cr.color_ramp.elements[1].position = 0.55
            nt.links.new(n.outputs['Fac'], cr.inputs['Fac'])
            fac = cr.outputs['Color']
        nt.links.new(fac, mix.inputs['Factor'])
        nt.links.new(mix.outputs['Result'], bsdf.inputs['Base Color'])
    if grime:
        _grime(m, bsdf, grime)
    return m


def _set(bsdf, names, v):
    for n in names:
        if n in bsdf.inputs:
            bsdf.inputs[n].default_value = v
            return


def _pbr_extras(m, bsdf, ss, coat, bump, bump_scale, rough_var):
    """Subsurface (skin), clear coat (lacquer), fine bump (fabric weave, pores) and roughness variation."""
    nt = m.node_tree
    if ss:
        _set(bsdf, ('Subsurface Weight', 'Subsurface'), ss)
        _set(bsdf, ('Subsurface Scale',), 0.01)
    if coat:
        _set(bsdf, ('Coat Weight', 'Clearcoat'), coat)
        _set(bsdf, ('Coat Roughness', 'Clearcoat Roughness'), 0.05)
    if bump or rough_var:
        tc = nt.nodes.new('ShaderNodeTexCoord')
        nz = nt.nodes.new('ShaderNodeTexNoise')
        nz.inputs['Scale'].default_value = bump_scale
        nz.inputs['Detail'].default_value = 4.0
        nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
        if bump:
            bp = nt.nodes.new('ShaderNodeBump')
            bp.inputs['Strength'].default_value = bump
            bp.inputs['Distance'].default_value = 0.002
            nt.links.new(nz.outputs['Fac'], bp.inputs['Height'])
            nt.links.new(bp.outputs['Normal'], bsdf.inputs['Normal'])
        if rough_var:
            mr = nt.nodes.new('ShaderNodeMapRange')
            mr.inputs['To Min'].default_value = max(0.0, bsdf.inputs['Roughness'].default_value - rough_var)
            mr.inputs['To Max'].default_value = min(1.0, bsdf.inputs['Roughness'].default_value + rough_var)
            nt.links.new(nz.outputs['Fac'], mr.inputs['Value'])
            nt.links.new(mr.outputs['Result'], bsdf.inputs['Roughness'])


def _grime(m, bsdf, amount):
    """Darken the base colour in blotches (dirt, wear): multiply by a low-frequency noise."""
    nt = m.node_tree
    src = bsdf.inputs['Base Color'].links[0].from_socket if bsdf.inputs['Base Color'].is_linked else None
    base = tuple(bsdf.inputs['Base Color'].default_value)
    tc = nt.nodes.new('ShaderNodeTexCoord')
    nz = nt.nodes.new('ShaderNodeTexNoise')
    nz.inputs['Scale'].default_value = 9.0
    nz.inputs['Detail'].default_value = 6.0
    nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
    cr = nt.nodes.new('ShaderNodeValToRGB')
    cr.color_ramp.elements[0].position = 0.35
    cr.color_ramp.elements[0].color = (1 - amount, 1 - amount * 0.95, 1 - amount * 0.9, 1)
    cr.color_ramp.elements[1].position = 0.65
    cr.color_ramp.elements[1].color = (1, 1, 1, 1)
    nt.links.new(nz.outputs['Fac'], cr.inputs['Fac'])
    mul = nt.nodes.new('ShaderNodeMix')
    mul.data_type = 'RGBA'
    mul.blend_type = 'MULTIPLY'
    mul.inputs['Factor'].default_value = 1.0
    if src is not None:
        nt.links.new(src, mul.inputs['A'])
    else:
        mul.inputs['A'].default_value = base
    nt.links.new(cr.outputs['Color'], mul.inputs['B'])
    nt.links.new(mul.outputs['Result'], bsdf.inputs['Base Color'])


def emissive(name, color, strength=1.0):
    """Glowing material (flames, neon, LEDs): shows up in the emission pass, so it stays bright in the sprite."""
    return mat(name, '#000000', emit=color, emit_strength=strength)


# ------------------------------------------------------------------ mesh helpers
def _obj(name, bm, material, smooth=True, subsurf=0, coll=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    if material:
        mats = material if isinstance(material, (list, tuple)) else [material]
        for m in mats:
            me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    link(ob, coll)
    if subsurf:
        md = ob.modifiers.new('Subdivision', 'SUBSURF')
        md.levels = md.render_levels = subsurf
    return ob


def _frame(p0, p1):
    """Matrix with Y along p0->p1 (like a bone), origin at p0."""
    d = V(p1) - V(p0)
    y = d.normalized()
    ref = V((0, 0, 1)) if abs(y.z) < 0.9 else V((0, -1, 0))
    x = y.cross(ref).normalized()
    z = x.cross(y)
    m = mathutils.Matrix((x, y, z)).transposed().to_4x4()
    m.translation = V(p0)
    return m, d.length


def capsule(name, p0, p1, r0, r1=None, material=None, segs=12, rings=4, squash=1.0, subsurf=0, coll=None):
    """Tapered capsule from p0 (radius r0) to p1 (radius r1): limbs, necks, fingers. squash flattens it (z of the
    local frame), e.g. 0.7 for a flat forearm."""
    r1 = r0 if r1 is None else r1
    m, L = _frame(p0, p1)
    bm = bmesh.new()
    rows = []
    prof = []  # (y, radius) from the bottom pole to the top pole
    for i in range(rings, 0, -1):
        a = math.pi / 2 * i / rings
        prof.append((-r0 * math.sin(a), r0 * math.cos(a)))
    prof.append((0, r0))
    prof.append((L, r1))
    for i in range(1, rings + 1):
        a = math.pi / 2 * i / rings
        prof.append((L + r1 * math.sin(a), r1 * math.cos(a)))
    bot = bm.verts.new(m @ V((0, -r0, 0)))
    for y, r in prof[1:-1]:
        ring = []
        for k in range(segs):
            t = 2 * math.pi * k / segs
            ring.append(bm.verts.new(m @ V((r * math.cos(t), y, r * math.sin(t) * squash))))
        rows.append(ring)
    top = bm.verts.new(m @ V((0, L + r1, 0)))
    for k in range(segs):
        k2 = (k + 1) % segs
        bm.faces.new((bot, rows[0][k2], rows[0][k]))
        bm.faces.new((top, rows[-1][k], rows[-1][k2]))
    for a, b in zip(rows, rows[1:]):
        for k in range(segs):
            k2 = (k + 1) % segs
            bm.faces.new((a[k], a[k2], b[k2], b[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _obj(name, bm, material, subsurf=subsurf, coll=coll)


def ball(name, c, r, material=None, segs=16, rings=10, rot=(0, 0, 0), subsurf=0, coll=None):
    """Ellipsoid at c with radii r (number or (x, y, z)); rot in degrees."""
    if not isinstance(r, (tuple, list)):
        r = (r, r, r)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
    m = mathutils.Euler([math.radians(a) for a in rot]).to_matrix().to_4x4() @ mathutils.Matrix.Diagonal((*r, 1))
    m.translation = V(c)
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    return _obj(name, bm, material, subsurf=subsurf, coll=coll)


def box(name, c, size, material=None, bevel=0.0, rot=(0, 0, 0), smooth=False, coll=None, segments=2):
    """Box centred at c with full size (x, y, z); rot in degrees; bevel rounds the edges (units)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    m = mathutils.Euler([math.radians(a) for a in rot]).to_matrix().to_4x4() @ mathutils.Matrix.Diagonal((*size, 1))
    m.translation = V(c)
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    ob = _obj(name, bm, material, smooth=smooth, coll=coll)
    if bevel:
        b = ob.modifiers.new('Bevel', 'BEVEL')
        b.width = bevel
        b.segments = segments
        b.limit_method = 'NONE'
        for p in ob.data.polygons:
            p.use_smooth = True
        try:
            b.harden_normals = True
        except AttributeError:
            pass
    return ob


def cyl(name, c, r, depth, material=None, axis='Z', segs=16, r2=None, bevel=0.0, rot=None, coll=None, cap=True):
    """Cylinder (or cone with r2) centred at c along axis X/Y/Z (or rot in degrees)."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=cap, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    if rot is None:
        rot = {'Z': (0, 0, 0), 'X': (0, 90, 0), 'Y': (90, 0, 0)}[axis]
    m = mathutils.Euler([math.radians(a) for a in rot]).to_matrix().to_4x4()
    m.translation = V(c)
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    ob = _obj(name, bm, material, smooth=True, coll=coll)
    for p in ob.data.polygons:  # flat caps, smooth sides
        if abs(p.normal.dot(m.to_3x3() @ V((0, 0, 1)))) > 0.99:
            p.use_smooth = False
    if bevel:
        b = ob.modifiers.new('Bevel', 'BEVEL')
        b.width = bevel
        b.segments = 2
        b.limit_method = 'ANGLE'
        try:
            b.harden_normals = True
        except AttributeError:
            pass
    return ob


def slab(name, pts, thick, material=None, plane='XZ', at=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, coll=None):
    """Flat outline extruded to a slab: guitar bodies, headstocks, signs. pts are 2D (u, v) in the plane
    ('XZ' = facing -Y, like the model's front), centred on the thickness; at/rot place it."""
    bm = bmesh.new()
    vs = []
    for u, v in pts:
        p = {'XZ': (u, 0, v), 'XY': (u, v, 0), 'YZ': (0, u, v)}[plane]
        vs.append(bm.verts.new(p))
    f = bm.faces.new(vs)
    bmesh.ops.recalc_face_normals(bm, faces=[f])
    n = {'XZ': V((0, 1, 0)), 'XY': V((0, 0, 1)), 'YZ': V((1, 0, 0))}[plane]
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    moved = [e for e in ext['geom'] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, vec=n * thick, verts=moved)
    bmesh.ops.translate(bm, vec=-n * thick / 2, verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    m = mathutils.Euler([math.radians(a) for a in rot]).to_matrix().to_4x4()
    m.translation = V(at)
    bmesh.ops.transform(bm, matrix=m, verts=bm.verts)
    ob = _obj(name, bm, material, smooth=False, coll=coll)
    if bevel:
        b = ob.modifiers.new('Bevel', 'BEVEL')
        b.width = bevel
        b.segments = 2
        b.limit_method = 'ANGLE'
        for p in ob.data.polygons:
            p.use_smooth = True
        try:
            b.harden_normals = True
        except AttributeError:
            pass
    return ob


def blobs(name, spheres, material=None, resolution=0.02, threshold=0.6, coll=None):
    """Metaball cluster converted to a mesh: big hair, clouds, puddles. spheres: [(centre, radius) or
    (centre, (rx, ry, rz))]; a lone sphere comes out at that radius, overlapping ones melt together."""
    mb = bpy.data.metaballs.new(name)
    mb.resolution = resolution
    mb.render_resolution = resolution
    mb.threshold = threshold
    k = 1.745  # with threshold 0.6 a lone element of radius R shows as a sphere of radius R / 1.745
    for c, r in spheres:
        r = tuple(x * k for x in r) if isinstance(r, (tuple, list)) else r * k
        e = mb.elements.new()
        e.co = V(c)
        if isinstance(r, (tuple, list)):
            e.type = 'ELLIPSOID'
            e.radius = max(r)
            e.size_x, e.size_y, e.size_z = [x / max(r) for x in r]
        else:
            e.radius = r
    tmp = bpy.data.objects.new(name + '_mb', mb)
    link(tmp)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg))
    bpy.data.objects.remove(tmp)
    bpy.data.metaballs.remove(mb)
    me.name = name
    for p in me.polygons:
        p.use_smooth = True
    if material:
        me.materials.append(material)
    ob = bpy.data.objects.new(name, me)
    link(ob, coll)
    return ob


def join(name, obs):
    """Join objects (keeps their materials) into one; modifiers are applied first."""
    dg = bpy.context.evaluated_depsgraph_get()
    bm = bmesh.new()
    mats = []
    for ob in obs:
        ev = ob.evaluated_get(dg)
        me = bpy.data.meshes.new_from_object(ev)
        me.transform(ob.matrix_world)
        off = len(mats)
        for m in me.materials:
            mats.append(m)
        tmp = bmesh.new()
        tmp.from_mesh(me)
        for f in tmp.faces:
            f.material_index += off
        me2 = bpy.data.meshes.new('tmp')
        tmp.to_mesh(me2)
        tmp.free()
        bm.from_mesh(me2)
        bpy.data.meshes.remove(me2)
        bpy.data.meshes.remove(me)
    for ob in obs:
        bpy.data.objects.remove(ob)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    link(ob)
    return ob


def smooth_all(obs):
    for ob in obs:
        if ob.type == 'MESH':
            for p in ob.data.polygons:
                p.use_smooth = True


# ------------------------------------------------------------------ pixel lettering
# 3x5 pixel font (same glyphs as tools/art/pix.js), built as little blocks so signs stay crisp after the reduction:
# with px = whole sprite pixels (k / ppu) and x0, z0 on the pixel grid, every glyph pixel lands on whole pixels.
FONT = {
    'A': '010101111101101', 'B': '110101110101110', 'C': '011100100100011', 'D': '110101101101110', 'E': '111100110100111',
    'F': '111100110100100', 'G': '011100101101011', 'H': '101101111101101', 'I': '111010010010111', 'J': '001001001101010',
    'K': '101101110101101', 'L': '100100100100111', 'M': '101111111101101', 'N': '110101101101101', 'O': '010101101101010',
    'P': '110101110100100', 'Q': '010101101110011', 'R': '110101110101101', 'S': '011100010001110', 'T': '111010010010010',
    'U': '101101101101111', 'V': '101101101101010', 'W': '101101111111101', 'X': '101101010101101', 'Y': '101101010010010',
    'Z': '111001010100111', '0': '111101101101111', '1': '010110010010111', '2': '110001010100111', '3': '110001010001110',
    '4': '101101111001001', '5': '111100110001110', '6': '011100111101111', '7': '111001010010010', '8': '111101111101111',
    '9': '111101111001110', '!': '010010010000010', '?': '110001010000010', '.': '000000000000010', '-': '000000111000000',
    '+': '000010111010000', ' ': '000000000000000', '&': '010101010101011', "'": '010010000000000', '*': '101010101000000'}


def text_width(text, px):
    return (len(text) * 4 - 1) * px


def pixel_text(name, text, x0, z0, px, y, material, depth=0.01, plane='XZ', coll=None):
    """Text in the XZ plane (facing -Y) at y, its bottom-left glyph corner at (x0, z0); returns one mesh object.
    plane 'YZ' writes along +Y on a face looking toward +X (x0 is then the Y start and y the X position)."""
    bm = bmesh.new()
    cx = 0
    for ch in text.upper():
        g = FONT.get(ch, FONT['?'])
        for j in range(5):
            for i in range(3):
                if g[j * 3 + i] != '1':
                    continue
                u = x0 + (cx + i) * px + px / 2
                v = z0 + (4 - j) * px + px / 2
                c = (u, y, v) if plane == 'XZ' else (y, u, v)
                s = (px, depth, px) if plane == 'XZ' else (depth, px, px)
                m = mathutils.Matrix.Diagonal((*s, 1))
                m.translation = c
                bmesh.ops.create_cube(bm, size=1.0, matrix=m)
        cx += 4
    return _obj(name, bm, material, smooth=False, coll=coll)


def text3d(name, text, size, at, material, depth=0.004, bevel=0.0, align='CENTER', rot=(90, 0, 0), font_bold=True):
    """Real text (Blender font) standing in the XZ plane facing -Y: signs, stencils, neon (bevel = tube radius)."""
    cu = bpy.data.curves.new(name, 'FONT')
    cu.body = text
    cu.size = size
    cu.align_x = align
    cu.align_y = 'BOTTOM'
    cu.extrude = depth
    cu.bevel_depth = bevel
    cu.bevel_resolution = 2
    ob = bpy.data.objects.new(name, cu)
    ob.location = at
    ob.rotation_euler = [math.radians(a) for a in rot]
    cu.materials.append(material)
    link(ob)
    return ob

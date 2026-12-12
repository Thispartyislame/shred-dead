# Realistic human for the sprite models (art bible: real proportions, PBR, rendered straight).
#   d = dims(height)                 proportions of a ~7.5-heads-tall adult (keys match human.joints)
#   rig, j = human.make_rig(d, ...)  the same armature and pose vocabulary as before
#   body(rig, j, d, mats, region)    one continuous skinned body (Skin modifier -> subdivided mesh), weights from
#                                    the bones, materials per region (skin, shirt, pants, boots...)
#   head(rig, j, d, mats, ...)       skull, jaw, nose, ears, eyes, brows, lips on the head bone
#   hair(rig, j, d, mat, style)      particle hair (Cycles curves) on a scalp: 'poof', 'long', 'short', 'beard'
import math

import bpy
import bmesh
import numpy as np
from mathutils import Vector

from lib import kit as K, rig as R

V = Vector


def dims(H=1.0, build=1.0, **over):
    """Adult proportions for total height H (top of the head; hair and hats come on top). build > 1 = bulkier."""
    hd = H / 7.5  # head height
    d = dict(
        H=H, build=build, hip=0.52 * H, hipw=0.055 * H, thigh=0.235 * H, shin=0.24 * H, foot=0.11 * H,
        torso=0.31 * H, sh=0.115 * H * (0.85 + 0.15 * build), upper=0.17 * H, fore=0.145 * H, head=hd / 2, neck=0.045 * H,
        hand=0.03 * H,
    )
    d.update(over)
    return d


def _segment_dist(P, a, b):
    ab = b - a
    t = np.clip(((P - a) @ ab) / max(ab @ ab, 1e-9), 0, 1)
    return np.linalg.norm(P - (a + t[:, None] * ab), axis=1)


def body(rig, j, d, mats, region, extra_nodes=None, sub=1):
    """Skinned body. mats: {key: material}; region(bone_name, z) -> material key for each face.
    Returns the mesh object (parented to the rig with an Armature modifier)."""
    H, b = d['H'], d['build']
    hip, chest_z = j['pelvis'].z, j['chest'].z
    # skeleton for the Skin modifier: (name, position, (rx, ry), parent)
    S = []

    def node(name, p, rx, ry, parent):
        S.append((name, V(p), (rx * H, ry * H), parent))

    sw = j['shL'].x
    node('pelvis', j['pelvis'] + V((0, 0.0, 0.01 * H)), 0.092 * b, 0.07 * b, None)
    node('waist', V((0, 0.004, hip + 0.1 * H)), 0.088 * b, 0.066 * b, 'pelvis')
    node('chest', V((0, 0.0, chest_z + 0.02 * H)), 0.108 * b, 0.074 * b, 'waist')
    node('upchest', V((0, 0.004, j['neck'].z - 0.035 * H)), 0.114 * b, 0.068 * b, 'chest')
    node('neck0', j['neck'] + V((0, 0.006, 0.0)), 0.04, 0.042, 'upchest')
    node('neck1', j['neck'] + V((0, 0.004, d['neck'] * 0.9)), 0.036, 0.038, 'neck0')
    for s, side in (('L', 1), ('R', -1)):
        node('clav' + s, V((side * sw * 0.55, 0.004, j['shL'].z + 0.004 * H)), 0.05 * b, 0.046 * b, 'upchest')
        node('sh' + s, j['sh' + s] + V((side * 0.006 * H, 0, 0)), 0.048 * b, 0.048 * b, 'clav' + s)
        node('biceps' + s, (j['sh' + s] + j['elbow' + s]) / 2, 0.044 * b, 0.046 * b, 'sh' + s)
        node('elbow' + s, j['elbow' + s], 0.035 * b, 0.036 * b, 'biceps' + s)
        node('forearm' + s, j['elbow' + s] + (j['wrist' + s] - j['elbow' + s]) * 0.35, 0.039 * b, 0.036 * b, 'elbow' + s)
        node('wrist' + s, j['wrist' + s], 0.026, 0.02, 'forearm' + s)
        hand = j['fist' + s] - j['wrist' + s]
        node('palm' + s, j['wrist' + s] + hand * 0.45, 0.032, 0.015, 'wrist' + s)
        node('fingers' + s, j['wrist' + s] + hand * 1.0, 0.024, 0.013, 'palm' + s)
        node('thumb' + s, j['wrist' + s] + hand * 0.45 + V((0, -0.02 * H, 0)), 0.009, 0.009, 'palm' + s)
        node('hip' + s, j['hip' + s] + V((side * 0.008 * H, 0, -0.03 * H)), 0.062 * b, 0.064 * b, 'pelvis')
        node('thigh' + s, (j['hip' + s] + j['knee' + s]) / 2 + V((side * 0.004 * H, 0, 0)), 0.054 * b, 0.057 * b, 'hip' + s)
        node('knee' + s, j['knee' + s], 0.045 * b, 0.048 * b, 'thigh' + s)
        node('calf' + s, j['knee' + s] + (j['ankle' + s] - j['knee' + s]) * 0.3 + V((0, 0.008 * H, 0)), 0.047 * b, 0.051 * b, 'knee' + s)
        node('ankle' + s, j['ankle' + s] + V((0, 0, 0.012 * H)), 0.033, 0.035, 'calf' + s)
        node('heel' + s, j['ankle' + s] + V((0, 0.012 * H, -0.02 * H)), 0.032, 0.03, 'ankle' + s)
        node('ball' + s, j['ankle' + s] + V((0, -d['foot'] * 0.62, -0.03 * H)), 0.036, 0.02, 'heel' + s)
        node('toe' + s, j['ankle' + s] + V((0, -d['foot'] * 0.98, -0.032 * H)), 0.03, 0.015, 'ball' + s)
    for n in (extra_nodes or []):
        node(*n)
    me = bpy.data.meshes.new('body')
    idx = {n[0]: i for i, n in enumerate(S)}
    me.from_pydata([n[1] for n in S], [(idx[n[3]], i) for i, n in enumerate(S) if n[3]], [])
    ob = bpy.data.objects.new('body', me)
    K.link(ob)
    sk = ob.modifiers.new('Skin', 'SKIN')
    sk.use_smooth_shade = True
    sk.branch_smoothing = 0.6
    for i, n in enumerate(S):
        me.skin_vertices[0].data[i].radius = n[2]
    me.skin_vertices[0].data[idx['pelvis']].use_root = True
    ss = ob.modifiers.new('Subdivision', 'SUBSURF')
    ss.levels = ss.render_levels = 2
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    m2 = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    ob = bpy.data.objects.new('body', m2)
    K.link(ob)
    for p in m2.polygons:
        p.use_smooth = True
    # weights: distance to each deforming bone, soft blend between neighbours in the hierarchy
    bones = [bn for bn in rig.data.bones if bn.use_deform and not bn.name.startswith(('ik.', 'pole.', 'guitar', 'fx', 'root'))
             and bn.name in DEFORM]
    P = np.array([v.co[:] for v in m2.vertices], np.float32)
    D = np.stack([_segment_dist(P, np.array(bn.head_local[:]), np.array(bn.tail_local[:])) for bn in bones], 1)
    near = np.argmin(D, 1)
    names = [bn.name for bn in bones]
    adj = np.zeros((len(bones), len(bones)), bool)
    for i, bn in enumerate(bones):
        adj[i, i] = True
        if bn.parent and bn.parent.name in names:
            k = names.index(bn.parent.name)
            adj[i, k] = adj[k, i] = True
    tau = 0.018 * H
    W = np.exp(-(D - D[np.arange(len(P)), near][:, None]) / tau) * adj[near]
    W[W < 0.02] = 0
    W /= W.sum(1, keepdims=True)
    groups = [ob.vertex_groups.new(name=n) for n in names]
    for vi in range(len(P)):
        for bi in np.nonzero(W[vi])[0]:
            groups[bi].add([vi], float(W[vi, bi]), 'REPLACE')
    # materials per face region
    keys = []
    for p in m2.polygons:
        vi = p.vertices[0]
        k = region(names[near[vi]], p.center.z, p.center)
        if k not in keys:
            keys.append(k)
        p.material_index = keys.index(k)
    for k in keys:
        m2.materials.append(mats[k])
    ob.parent = rig
    md = ob.modifiers.new('Armature', 'ARMATURE')
    md.object = rig
    sm = ob.modifiers.new('Subdivision', 'SUBSURF')
    sm.levels = 0
    sm.render_levels = sub
    return ob


DEFORM = ['hips', 'spine', 'chest', 'head'] + [b + '.' + s for s in 'LR' for b in ('thigh', 'shin', 'foot', 'upperarm', 'forearm', 'hand')]


def head(rig, j, d, mats, nose=1.0, jaw=1.0, brow=True, open_mouth=0.0, eye_scale=1.0, ears=True):
    """Head on the head bone: skull + jaw (skin), nose, ears, eyes (white, iris, pupil), brows, lips."""
    H = d['H']
    c = j['head']
    r = d['head']  # half the head height
    skin = mats['skin']
    obs = []
    skull = K.ball('skull', c + V((0, 0.006 * H, 0.012 * H)), (r * 0.78, r * 0.92, r * 0.86), skin, segs=28, rings=18)
    obs.append(skull)
    obs.append(K.ball('jaw', c + V((0, -0.01 * H, -r * 0.42)), (r * 0.62 * jaw, r * 0.68, r * 0.55), skin, segs=24, rings=14))
    obs.append(K.ball('cheeks', c + V((0, -0.02 * H, -r * 0.08)), (r * 0.72, r * 0.6, r * 0.45), skin, segs=24, rings=14))
    fy = c.y - r * 0.8  # face plane
    obs.append(K.capsule('nose', c + V((0, -r * 0.78, r * 0.12)), c + V((0, -r * (0.92 + 0.12 * nose), -r * 0.2)), r * 0.07, r * 0.12 * nose,
                         skin, segs=10, rings=3))
    if ears:
        for s in (1, -1):
            obs.append(K.ball('ear', c + V((s * r * 0.78, 0.004 * H, 0.0)), (r * 0.1, r * 0.2, r * 0.28), skin, segs=12, rings=8))
    white = mats.get('eye_white') or K.mat('eye_white', '#e8e4dc', rough=0.15)
    iris = mats.get('iris') or K.mat('iris', '#4a3020', rough=0.2)
    for s in (1, -1):
        e = c + V((s * r * 0.33, -r * 0.62, r * 0.12))
        er = r * 0.15 * eye_scale
        obs.append(K.ball('eye', e, er, white, segs=12, rings=8))
        obs.append(K.ball('iris', e + V((0, -er * 0.82, 0)), (er * 0.55, er * 0.3, er * 0.55), iris, segs=10, rings=6))
        # socket shadow above the eye, brow ridge
        if brow:
            obs.append(K.capsule('brow', e + V((-s * er * 1.2, -er * 0.6, er * 1.25)), e + V((s * er * 1.3, -er * 0.4, er * 1.4)),
                                 er * 0.28, material=mats.get('brow', skin), segs=8, rings=2))
    lip = mats.get('lips') or K.mat('lips', '#a05a50', rough=0.4, ss=0.1)
    mz = c.z - r * 0.42
    obs.append(K.capsule('lips', c + V((-r * 0.2, -r * 0.8, mz - c.z)), c + V((r * 0.2, -r * 0.8, mz - c.z)), r * 0.06 + open_mouth * r * 0.12,
                         material=lip, segs=10, rings=3, squash=1.0))
    if open_mouth:
        obs.append(K.ball('mouth', c + V((0, -r * 0.82, mz - c.z)), (r * 0.17, r * 0.06, r * 0.1 * (0.5 + open_mouth)), K.mat('mouth_dark', '#2a0e0e', rough=0.6)))
    for o in obs:
        for p in o.data.polygons:
            p.use_smooth = True
        R.attach(o, rig, 'head')
    return obs


def hair(rig, j, d, material, style='poof', length=None, guides=140, per=9, seed=1, bone='head', scale=1.0,
         cover=(-0.35, 1.0), front_cut=0.25, gravity=None, spread=None, curl=0.0, radius=0.0022, scalp=True,
         name='hair', centre=None, deflect=None):
    """Hair as real curves (Blender's Curves object: comb it in Sculpt mode), grown from a scalp cap.
    style 'poof' (hairsprayed, stands out), 'long' (falls past the shoulders), 'short', 'beard', 'flame'.
    Each guide strand is a little simulated path (stiffness against gravity, kept outside the head and the
    `deflect` spheres); `per` child strands clump around each guide."""
    H = d['H']
    rng = np.random.default_rng(seed)
    c = np.array((centre or (j['head'] + V((0, 0.004 * H, 0.008 * H))))[:], np.float32)
    r = d['head']
    radii = np.array((r * 0.82 * scale, r * 0.96 * scale, r * 0.92 * scale), np.float32)
    L = (length or {'poof': 0.17, 'long': 0.32, 'short': 0.035, 'beard': 0.06, 'flame': 0.2}[style]) * H
    g = gravity if gravity is not None else {'poof': 0.15, 'long': 1.0, 'short': 0.3, 'beard': 0.8, 'flame': -0.6}[style]
    stiff = spread if spread is not None else {'poof': 1.0, 'long': 0.35, 'short': 0.9, 'beard': 0.6, 'flame': 0.5}[style]
    # roots: random directions on the ellipsoid in the covered region
    roots, norms = [], []
    while len(roots) < guides:
        v = rng.normal(size=3)
        v /= np.linalg.norm(v)
        if style == 'beard':
            ok = v[2] < -0.15 and v[1] < -0.15 and abs(v[0]) < 0.85
        else:
            ok = cover[0] <= v[2] <= cover[1] and not (v[1] < -front_cut and v[2] < 0.55)
        if ok:
            roots.append(c + v * radii)
            n = v / radii ** 2
            norms.append(n / np.linalg.norm(n))
    defl = [(np.array(p[:], np.float32), rr) for p, rr in (deflect or [])]
    defl.append((c, float(radii.max()) * 1.02))
    K_ = 10
    seg = L / (K_ - 1)
    paths = []
    for p0, n0 in zip(roots, norms):
        pts = [p0]
        dirv = n0 * stiff + rng.normal(size=3) * 0.15
        for k in range(1, K_):
            dirv = dirv / (np.linalg.norm(dirv) + 1e-9)
            dirv = dirv + np.array((0, 0, -g), np.float32) * (0.12 if style == 'poof' else 0.7) + rng.normal(size=3) * ((0.08 if style == 'poof' else 0.03) + curl)
            dirv = dirv / (np.linalg.norm(dirv) + 1e-9)
            q = pts[-1] + dirv * seg
            for dc, dr in defl:  # stay outside the head / shoulders
                off = q - dc
                dist = np.linalg.norm(off)
                if dist < dr:
                    q = dc + off / (dist + 1e-9) * dr
            pts.append(q)
        paths.append(np.array(pts, np.float32))
    # children clump around their guide, loosest at the root
    strands = []
    for P in paths:
        for i in range(per):
            off = rng.normal(size=3) * (0.012 * H)
            t = np.linspace(1.0, 0.35, K_)[:, None]
            strands.append(P + off * t + rng.normal(size=(K_, 3)) * 0.0015 * H)
    cv = bpy.data.hair_curves.new(name)
    cv.add_curves([K_] * len(strands))
    cv.position_data.foreach_set('vector', np.concatenate(strands).astype(np.float32).ravel())
    rad = cv.attributes.new('radius', 'FLOAT', 'POINT')
    rad.data.foreach_set('value', np.tile(np.linspace(radius, radius * 0.35, K_) * H, len(strands)).astype(np.float32))
    cv.materials.append(material)
    ob = bpy.data.objects.new(name, cv)
    K.link(ob)
    obs = [ob]
    if scalp and style != 'beard':
        sc = K.ball(name + '_scalp', V(c.tolist()), tuple((radii * 1.0).tolist()), material, segs=24, rings=16)
        me = sc.data
        bm = bmesh.new()
        bm.from_mesh(me)
        kill = [f for f in bm.faces if not (cover[0] - 0.1 <= (f.calc_center_median() - V(c.tolist())).normalized().z)
                or ((f.calc_center_median() - V(c.tolist())).normalized().y < -front_cut * 1.2 and (f.calc_center_median() - V(c.tolist())).normalized().z < 0.5)]
        bmesh.ops.delete(bm, geom=kill, context='FACES')
        bm.to_mesh(me)
        bm.free()
        obs.append(sc)
    for o in obs:
        R.attach(o, rig, bone)
    return ob

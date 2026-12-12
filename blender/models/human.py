# Shared humanoid: proportions -> rig + chunky body parts, guitars, and a pose vocabulary for the actions.
# Characters (characters.py) pass their own proportions, materials and extra parts (hair, hats, faces, guitars).
#
# Model space: faces -Y, +Z up, the character's LEFT side is +X ("L" bones). Units: game units (player = 0.875 tall).
import math

from mathutils import Vector, Matrix, Euler

from lib import kit as K, rig as R

V = Vector

DIMS = dict(
    hip=0.44, hipw=0.065, thigh=0.2, shin=0.2, foot=0.1, torso=0.3, sh=0.13, upper=0.15, fore=0.14,
    head=0.1, neck=0.03, chest=(0.13, 0.085, 0.11), belly=(0.11, 0.075, 0.08), pelvis=(0.11, 0.075, 0.07),
    limb=0.042, arm=0.036, hand=0.04, boot=(0.05, 0.075, 0.045), stance=0.0, hunch=0.0,
)


def joints(d):
    j = {}
    hip, t = d['hip'], d['torso']
    j['pelvis'] = V((0, 0, hip))
    j['spine0'] = V((0, 0, hip + 0.06))
    j['chest'] = V((0, 0, hip + t * 0.55))
    j['neck'] = V((0, 0, hip + t))
    j['head'] = V((0, 0, hip + t + d['neck'] + d['head']))
    j['top'] = V((0, 0, hip + t + d['neck'] + 2 * d['head']))
    for s, side in (('L', 1), ('R', -1)):
        x = side * d['hipw']
        j['hip' + s] = V((x, 0, hip))
        j['knee' + s] = V((x * 1.05, -0.01, hip - d['thigh']))
        j['ankle' + s] = V((x * 1.1, 0, hip - d['thigh'] - d['shin']))
        j['toe' + s] = V((x * 1.1, -d['foot'], 0.02))
        sx = side * d['sh']
        sz = hip + t - 0.035
        j['sh' + s] = V((sx, 0, sz))
        j['elbow' + s] = V((sx + side * 0.03, 0.01, sz - d['upper']))
        j['wrist' + s] = V((sx + side * 0.045, 0, sz - d['upper'] - d['fore']))
        j['fist' + s] = V((sx + side * 0.05, 0, sz - d['upper'] - d['fore'] - 0.06))
    return j


def make_rig(d, guitar=None):
    """guitar: {'at': centre, 'dir': unit vector along the neck} for the guitar bone (hands follow it by IK)."""
    j = joints(d)
    b = [
        ('root', (0, 0, 0), (0, 0, 0.12), None),
        ('hips', j['pelvis'], j['spine0'], 'root'),
        ('spine', j['spine0'], j['chest'], 'hips', True),
        ('chest', j['chest'], j['neck'], 'spine', True),
        ('head', j['neck'], j['top'], 'chest', True),
    ]
    for s in 'LR':
        b += [
            ('thigh.' + s, j['hip' + s], j['knee' + s], 'hips'),
            ('shin.' + s, j['knee' + s], j['ankle' + s], 'thigh.' + s, True),
            ('foot.' + s, j['ankle' + s], j['toe' + s], 'shin.' + s, True),
            ('upperarm.' + s, j['sh' + s], j['elbow' + s], 'chest'),
            ('forearm.' + s, j['elbow' + s], j['wrist' + s], 'upperarm.' + s, True),
            ('hand.' + s, j['wrist' + s], j['fist' + s], 'forearm.' + s, True),
        ]
    if guitar:
        g = V(guitar['at'])
        b.append(('guitar', g, g + V(guitar['dir']) * 0.15, 'chest'))
        for s in 'LR':
            side = 1 if s == 'L' else -1
            t = V(guitar['hand' + s])
            b.append(('ik.' + s, t, t + V((0, 0, -0.05)), 'guitar'))
            e = j['elbow' + s]
            b.append(('pole.' + s, e + V((side * 0.25, 0.15, -0.05)), e + V((side * 0.25, 0.15, -0.1)), 'chest'))
    rig = R.armature(b)
    if guitar:
        for s in 'LR':
            R.ik(rig, 'forearm.' + s, 'ik.' + s, 'pole.' + s, chain=2)
    return rig, j


def body(rig, j, d, m, skip=()):
    """Standard parts. m: materials dict with keys skin, shirt, sleeve, fore (forearm), hand, pants, shin, boot, belly
    (missing keys fall back sensibly). Returns {part: object}."""
    sk = m['skin']
    g = lambda k, *alt: m.get(k) or next((m[a] for a in alt if m.get(a)), sk)  # noqa: E731
    o = {}

    def add(name, ob, bone):
        if name in skip:
            K.bpy.data.objects.remove(ob)
            return None
        o[name] = R.attach(ob, rig, bone)
        return ob

    add('pelvis', K.ball('pelvis', j['pelvis'] + V((0, 0, 0.01)), d['pelvis'], g('pants')), 'hips')
    add('belly', K.ball('belly', (j['spine0'] + j['chest']) / 2 + V((0, -0.005, 0)), d['belly'], g('belly', 'shirt')), 'spine')
    add('chest', K.ball('chest', j['chest'] + V((0, 0, 0.06)), d['chest'], g('shirt')), 'chest')
    add('neck', K.capsule('neck', j['neck'] - V((0, 0, 0.03)), j['neck'] + V((0, 0, d['neck'] + 0.02)), 0.032, 0.03, sk), 'chest')
    add('head', K.ball('head', j['head'], (d['head'] * 0.95, d['head'] * 0.92, d['head']), g('head', 'skin'), segs=20, rings=12), 'head')
    for s in 'LR':
        side = 1 if s == 'L' else -1
        add('thigh.' + s, K.capsule('thigh.' + s, j['hip' + s], j['knee' + s], d['limb'] * 1.15, d['limb'], g('pants')), 'thigh.' + s)
        add('shin.' + s, K.capsule('shin.' + s, j['knee' + s], j['ankle' + s], d['limb'], d['limb'] * 0.85, g('shin', 'pants')), 'shin.' + s)
        bx, by, bz = d['boot']
        add('boot.' + s, K.ball('boot.' + s, j['ankle' + s] + V((0, -by * 0.45, -0.005)), (bx, by, bz), g('boot')), 'foot.' + s)
        add('upper.' + s, K.capsule('upper.' + s, j['sh' + s], j['elbow' + s], d['arm'] * 1.1, d['arm'], g('sleeve', 'shirt')), 'upperarm.' + s)
        add('fore.' + s, K.capsule('fore.' + s, j['elbow' + s], j['wrist' + s], d['arm'], d['arm'] * 0.9, g('fore', 'skin')), 'forearm.' + s)
        add('hand.' + s, K.ball('hand.' + s, j['wrist' + s] + (j['fist' + s] - j['wrist' + s]) * 0.45, (d['hand'] * 0.8, d['hand'] * 0.9, d['hand']), g('hand', 'skin')), 'hand.' + s)
        add('shoulder.' + s, K.ball('shoulder.' + s, j['sh' + s] + V((-side * 0.005, 0, 0)), d['arm'] * 1.35, g('sleeve', 'shirt')), 'chest')
    return o


def face(rig, j, d, eye='#ffffff', pupil='#140c1c', mouth='#2a0a14', spread=0.042, eye_r=0.024, eye_z=0.02,
         mouth_w=0.05, mouth_h=0.018, mouth_z=-0.045, grin=False, teeth=None, brows=None, droop=0.0, lids=None):
    """Big cartoon eyes and mouth on the front of the head (they must stay readable at ~16 px per head)."""
    # cartoon-sized: features must read at ~16 px per head
    eye_r *= 1.3
    spread *= 1.1
    mouth_w *= 1.3
    mouth_h *= 1.4
    h = j['head']
    r = d['head']
    me, mp, mm = K.mat('eye_white', eye, rough=0.3), K.mat('pupil', pupil), K.mat('mouth', mouth)
    obs = []
    for side in (1, -1):
        c = h + V((side * spread, -r * 0.86, eye_z))
        obs.append(K.ball('eye', c, (eye_r, eye_r * 0.6, eye_r * (1.15 - droop * 0.4)), me))
        obs.append(K.ball('pupil', c + V((-side * eye_r * 0.15, -eye_r * 0.5, -eye_r * 0.1 - droop * 0.008)), eye_r * 0.55, mp))
        if lids:
            obs.append(K.ball('lid', c + V((0, -0.002, eye_r * 0.45)), (eye_r * 1.12, eye_r * 0.7, eye_r * 0.65), K.mat('lid', lids)))
        if brows:
            obs.append(K.box('brow', c + V((0, -eye_r * 0.4, eye_r * 1.3)), (eye_r * 2.2, 0.012, 0.012), K.mat('brow', brows),
                             rot=(0, side * (-14 + droop * 40), 0)))
    mc = h + V((0, -r * 0.9, mouth_z))
    if grin:
        obs.append(K.ball('mouth', mc, (mouth_w, 0.02, mouth_h), mm, rot=(0, 0, 0)))
        if teeth:
            obs.append(K.box('teeth', mc + V((0, -0.012, mouth_h * 0.35)), (mouth_w * 1.4, 0.01, mouth_h * 0.6), K.mat('teeth', teeth)))
    else:
        obs.append(K.ball('mouth', mc, (mouth_w, 0.02, mouth_h), mm))
    for ob in obs:
        R.attach(ob, rig, 'head')
    return obs


# ------------------------------------------------------------------ guitars
def guitar_shape(kind):
    """2D body outline (u along the neck, v across), centred near the bridge; returns (points, neck_len, scale)."""
    pts = []
    if kind == 'v':  # flying V: two wings pointing back
        pts = [(0.09, 0.035), (-0.17, 0.11), (-0.2, 0.08), (-0.03, 0.0), (-0.2, -0.08), (-0.17, -0.11), (0.09, -0.035)]
    elif kind == 'offset':
        for i in range(24):
            a = 2 * math.pi * i / 24
            rx = 0.13 if math.cos(a) < 0 else 0.11
            ry = 0.1 + 0.015 * math.sin(3 * a)
            pts.append((rx * math.cos(a) - 0.02 + 0.015 * math.sin(a), ry * math.sin(a)))
    elif kind == 'hollow':
        for i in range(28):
            a = 2 * math.pi * i / 28
            ry = 0.125 - 0.025 * math.cos(2 * a) * (1 if math.cos(a) > 0 else 0.4)
            pts.append((0.13 * math.cos(a) - 0.02, ry * math.sin(a)))
    elif kind == 'sg':  # double horns
        pts = [(0.08, 0.03), (0.12, 0.07), (0.06, 0.1), (-0.1, 0.1), (-0.15, 0.06), (-0.15, -0.06), (-0.1, -0.1),
               (0.06, -0.1), (0.12, -0.07), (0.08, -0.03)]
    elif kind == 'strat':
        for i in range(28):
            a = 2 * math.pi * i / 28
            ry = 0.1 + 0.02 * math.cos(2 * a)
            horn = 0.03 * max(0, math.sin(2 * a)) if math.cos(a) > 0 else 0
            pts.append(((0.12 + horn) * math.cos(a) - 0.03, ry * math.sin(a)))
    elif kind == 'bass':
        for i in range(28):
            a = 2 * math.pi * i / 28
            ry = 0.11 + 0.02 * math.cos(2 * a)
            horn = 0.05 * max(0, math.sin(2 * a)) if math.cos(a) > 0 else 0
            pts.append(((0.14 + horn) * math.cos(a) - 0.03, ry * math.sin(a)))
    return pts


def guitar(name, kind, body_mat, at, ang=25, lefty=False, upside=False, neck_len=0.36, guard=None, scale=1.0,
           thick=0.045, extra=None, tilt=0, yaw=0):
    """A guitar facing -Y with its neck rising `ang` degrees toward +X (the player's left; -X for lefty).
    Returns (objects, info) where info has the bone 'at'/'dir' and the hand targets for make_rig."""
    neck = K.mat('neck_wood', '#6e4220')
    fret = K.mat('fretboard', '#2a170c')
    metal = K.mat('chrome', '#c8d0dc', rough=0.25, metal=0.0)
    obs = []
    pts = [(u * scale, v * scale) for u, v in guitar_shape(kind)]
    obs.append(K.slab(name + '_body', pts, thick * scale, body_mat, plane='XZ', bevel=0.012 * scale))
    if guard:
        gp = [(u * 0.62 - 0.01, v * 0.62 - 0.02 * scale) for u, v in pts]
        obs.append(K.slab(name + '_guard', gp, 0.006, guard, plane='XZ', at=(0, -thick * scale / 2 - 0.002, 0)))
    L = neck_len * scale
    obs.append(K.box(name + '_neck', (0.05 * scale + L / 2, 0, 0), (L, 0.025, 0.04 * scale), neck, bevel=0.006))
    obs.append(K.box(name + '_board', (0.06 * scale + L / 2, -0.014, 0), (L - 0.02, 0.006, 0.042 * scale), fret))
    hs = 0.05 * scale + L
    obs.append(K.slab(name + '_head', [(0, -0.025), (0.09, -0.035), (0.1, 0.03), (0, 0.025)], 0.022,
                      body_mat if kind in ('v', 'sg') else neck, plane='XZ', at=(hs, 0.004, 0), bevel=0.005))
    for i in range(2):  # pickups
        obs.append(K.box(name + '_pu', (-0.02 - i * 0.06 * scale, -thick * scale / 2 - 0.004, 0), (0.025, 0.008, 0.065 * scale), metal if kind != 'hollow' else K.mat('pickup_black', '#22222a')))
    obs.append(K.box(name + '_bridge', (-0.1 * scale, -thick * scale / 2 - 0.004, 0), (0.02, 0.008, 0.07 * scale), metal))
    if extra:
        obs += extra(name, scale, thick)
    # place: rotate in the XZ plane, mirror for lefty, flip for upside-down
    rot = Euler((0, math.radians(-ang), 0)).to_matrix().to_4x4()
    if tilt or yaw:
        rot = Euler((math.radians(tilt), 0, math.radians(yaw))).to_matrix().to_4x4() @ rot
    m = Matrix.Translation(V(at)) @ (Matrix.Scale(-1, 4, V((1, 0, 0))) if lefty else Matrix()) @ rot
    if upside:
        m = m @ Matrix.Scale(-1, 4, V((0, 0, 1)))
    for ob in obs:
        ob.matrix_world = m @ ob.matrix_world
    for ob in obs:  # bake the transform (mirror flips normals: recalculate)
        ob.data.transform(ob.matrix_world)
        ob.matrix_world = Matrix()
        if lefty != upside:
            ob.data.flip_normals()
    d = (m.to_3x3() @ V((1, 0, 0))).normalized()
    up = (m.to_3x3() @ V((0, 0, 1))).normalized()
    info = {
        'at': V(at), 'dir': d,
        # fretting hand on the neck (just behind the guitar), picking hand over the strings near the bridge
        'fret': V(at) + d * (0.05 * scale + L * 0.55) + V((0, 0.035, 0)),
        'pick': V(at) + d * (-0.04 * scale) + V((0, -0.06, 0)) + up * 0.02,
    }
    return obs, info

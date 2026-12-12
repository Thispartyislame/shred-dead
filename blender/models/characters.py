# The band and the monsters: parodies of guitar-player TYPES (never real people). Art bible: funny content, serious
# rendering: realistic proportions (realbody.py: skinned body, PBR skin/cloth/lacquer, curve hair), the joke is in
# the costume, the gear and the goofy deaths. Each build: proportions + materials + extra parts on the shared rig
# (human.make_rig), then key poses 4 timeline frames apart; the sprite frames are sampled evenly between them
# (art bible counts: idle 6, walk 8, attack 6, pain 3, death 10), so the in-betweens come for free and Steve can
# add or move keys in Blender. scene["sd_sprite"]["actions"] lists the sampled timeline frames.
import math

import bpy
from mathutils import Vector

from lib import kit as K, rig as R, scene as S
from . import human as H
from . import realbody as RB

V = Vector
STEP = 4


def frames(n):
    return [1 + STEP * i for i in range(n)]


# ------------------------------------------------------------------ pose vocabulary
def P(root=None, rootr=None, roots=None, hips=None, spine=None, chest=None, head=None, legL=None, legR=None,
      armL=None, armR=None, guitar=None, gloc=None, extra=None):
    """Readable pose -> rig.key dict. Angles in degrees.
    root=(x, y, z) world offset of the whole body, rootr=(fall forward, turn, lean to the right),
    spine/chest/head=(lean forward, twist, lean right), legX=(swing forward, knee bend, spread), armX=(swing forward,
    elbow bend, spread, twist) only matters where IK is off, guitar=(x, y, z) bone rotation, gloc bone offset."""
    p = {}
    if root or rootr or roots:
        x, y, z = root or (0, 0, 0)
        p['root'] = {'l': (x, z, -y), 'r': rootr or (0, 0, 0), 's': roots or 1}
    if hips:
        p['hips'] = {'r': hips}
    for b, v in (('spine', spine), ('chest', chest), ('head', head)):
        if v:
            p[b] = {'r': v}
    for s, leg in (('L', legL), ('R', legR)):
        if leg:
            side = 1 if s == 'L' else -1
            sw, kn = leg[0], leg[1]
            sp = leg[2] if len(leg) > 2 else 0
            p['thigh.' + s] = {'r': (-sw, 0, -side * sp)}
            p['shin.' + s] = {'r': (kn, 0, 0)}
            p['foot.' + s] = {'r': (-(kn - sw) * 0.4 if kn > sw else 0, 0, 0)}
    for s, arm in (('L', armL), ('R', armR)):
        if arm:
            side = 1 if s == 'L' else -1
            sw, el = arm[0], arm[1]
            sp = arm[2] if len(arm) > 2 else 0
            tw = arm[3] if len(arm) > 3 else 0
            p['upperarm.' + s] = {'r': (-sw, tw, -side * sp)}
            p['forearm.' + s] = {'r': (-el, 0, 0)}
    if guitar or gloc:
        p['guitar'] = {'r': guitar or (0, 0, 0), 'l': gloc or (0, 0, 0)}
    if extra:
        for k, v in extra.items():
            p.setdefault(k, {}).update(v)
    return p


COUNTS = {'idle': 6, 'walk': 8, 'attack': 6, 'pain': 3, 'death': 10, 'play': 8, 'hide': 4}
LOOPS = {'idle', 'walk', 'play', 'hide'}
PENDING = {'actions': {}, 'idle0': None}


def act(rig, name, poses, ik_off=(), n=None, interp='BEZIER'):
    """Key the poses 4 frames apart and sample `n` sprite frames over them. Loops get a closing key (= the first
    pose) so the cycle is seamless; a single pain pose eases back to the first idle pose."""
    poses = list(poses)
    ik_off = list(ik_off) + [()] * (len(poses) + 2)
    loop = name in LOOPS
    if name == 'pain' and len(poses) == 1 and PENDING['idle0']:
        poses = poses + [PENDING['idle0']]
    if loop and len(poses) > 1:
        poses = poses + [poses[0]]
        ik_off = list(ik_off[:len(poses) - 1]) + [ik_off[0]]
    keys = frames(len(poses))
    a = R.new_action(rig, name, keys)
    for i, (f, p) in enumerate(zip(keys, poses)):
        off = ik_off[i] if i < len(ik_off) else ()
        R.key(rig, f, p, influence={'forearm.%s/IK' % s: 0.0 for s in off})
    R.set_interpolation(a, 'LINEAR' if name == 'walk' else interp)
    fr = S.sample_frames(keys[0], keys[-1], n or COUNTS.get(name, 6), loop)
    a['sd_frames'] = fr
    PENDING['actions'][name] = fr
    if name == 'idle':
        PENDING['idle0'] = poses[0]
    return fr


def extra_bone(rig, name, head, tail, parent):
    import bpy
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    eb = rig.data.edit_bones.new(name)
    eb.head, eb.tail = head, tail
    if parent:
        eb.parent = rig.data.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    rig.pose.bones[name].rotation_mode = 'XYZ'
    return name


def char_spec(frame=None, actions=None, palette=None, **kw):
    """Remember the render settings; build() writes them once the actions exist (frame size is measured)."""
    d = {'ppu': 160, 'angles': 8, 'pitch': 0, 'rig': 'rig'}
    d.update(kw)
    PENDING['spec'] = d


def picks_pile(rig, bone, at, n=7, seed=3, spread=0.16):
    """A little heap of guitar picks (goofy gibs) attached to a bone, for death frames."""
    import random
    rnd = random.Random(seed)
    cols = ['#ff2e88', '#ffd400', '#20e0ff', '#b44cff', '#f0ece4']
    obs = []
    for i in range(n):
        m = K.mat('pick_%d' % (i % len(cols)), cols[i % len(cols)], rough=0.2, coat=0.6)
        a = rnd.uniform(0, 2 * math.pi)
        r = rnd.uniform(0.03, spread)
        c = V(at) + V((math.cos(a) * r, math.sin(a) * r * 0.6, 0.012 + rnd.uniform(0, 0.03)))
        ob = K.slab('pick', [(0, 0.03), (-0.024, 0.01), (-0.016, -0.02), (0, -0.03), (0.016, -0.02), (0.024, 0.01)], 0.008, m,
                    plane='XZ', at=c, rot=(rnd.uniform(-60, 60), rnd.uniform(0, 180), rnd.uniform(0, 360)))
        obs.append(R.attach(ob, rig, bone))
    return obs


# ================================================================== Hair Metal Shredder
def outfit(j, d, pants='pants', shirt='shirt', sleeve='skin', fore=None, hand='skin', boot='boot', boot_top=None,
           front=None, waist=0.07):
    """Material region of the skinned body: bone + height (+ face centre) -> material key.
    front = (half width, key): a strip down the chest front (open vest, tee under a flannel, shirt and tie)."""
    H = d['H']
    belt = j['pelvis'].z + waist * H
    fore = fore or sleeve

    def region(bone, z, c):
        if bone.startswith('foot') or (boot_top is not None and z < boot_top and bone.startswith(('shin', 'foot'))):
            return boot
        if bone.startswith(('thigh', 'shin')) or bone == 'hips' or (bone == 'spine' and z < belt):
            return pants
        if bone in ('spine', 'chest'):
            if front and c.y < 0 and abs(c.x) < front[0] * H and z < j['neck'].z - 0.01 * H:
                return front[1]
            return shirt
        if bone.startswith('upperarm'):
            return sleeve
        if bone.startswith('forearm'):
            return fore
        if bone.startswith('hand'):
            return hand
        return 'skin'
    return region


def shredder():
    d = RB.dims(0.95, build=0.9)
    skin = K.mat('shred_skin', '#b8a0cc', rough=0.45, ss=0.15, rough_var=0.12)
    m = {
        'skin': skin,
        'shirt': K.mat('shred_vest', '#1c1a1e', rough=0.3, bump=0.25, bump_scale=300, grime=0.15),
        'pants': K.mat('spandex', '#ff2e88', rough=0.25, pattern='hstripes', color2='#f2ecf0', scale=26, bump=0.05),
        'boot': K.mat('shred_boots', '#ece8f0', rough=0.22, coat=0.4, grime=0.12),
        'brow': K.mat('brow_blonde', '#b08a30', rough=0.6),
        'lips': K.mat('shred_lips', '#8a4060', rough=0.35, ss=0.1),
    }
    vbody = K.mat('shred_vguitar', '#ff2e88', rough=0.12, coat=1.0)
    gobs, gi = H.guitar('vguitar', 'v', vbody, at=(-0.02, -0.11, 0.5), ang=28, guard=K.mat('v_guard', '#121014', rough=0.3, coat=0.5),
                        neck_len=0.36)
    rig, j = H.make_rig(d, {'at': gi['at'], 'dir': gi['dir'], 'handL': gi['fret'], 'handR': gi['pick']})
    RB.body(rig, j, d, m, outfit(j, d, shirt='shirt', sleeve='skin', boot_top=j['kneeL'].z + 0.02, front=(0.035, 'skin')))
    RB.head(rig, j, d, m, open_mouth=0.7)
    for g in gobs:
        R.attach(g, rig, 'guitar')
    # wrist bands and a studded belt
    band = K.mat('shred_band', '#ffd400', rough=0.4, bump=0.2)
    for s in 'LR':
        R.attach(K.cyl('wband.' + s, j['wrist' + s] + (j['elbow' + s] - j['wrist' + s]) * 0.15, 0.024, 0.03, band), rig, 'forearm.' + s)
    R.attach(K.cyl('belt', j['pelvis'] + V((0, 0, 0.06)), 0.088, 0.025, K.mat('belt_leather', '#141214', rough=0.35, bump=0.2)), rig, 'hips')
    for k in range(10):
        a_ = math.radians(36 * k)
        R.attach(K.ball('stud', j['pelvis'] + V((math.cos(a_) * 0.09, math.sin(a_) * 0.075, 0.06)), 0.006, K.mat('chrome', '#c8d0dc', rough=0.2, metal=1.0)), rig, 'hips')
    # THE HAIR: a giant hairsprayed blonde mane (real curves; comb it in Sculpt mode)
    hb = extra_bone(rig, 'hair', j['head'], j['head'] + V((0, 0, 0.12)), 'head')
    hair = K.mat('hair_blonde', '#e2bc58', rough=0.45, rough_var=0.1)
    RB.hair(rig, j, d, hair, 'poof', guides=220, per=12, curl=0.06, bone=hb, length=0.19,
            deflect=[(j['shL'] + V((0, 0, 0.02)), 0.055), (j['shR'] + V((0, 0, 0.02)), 0.055), (j['neck'], 0.05)])
    R.attach(K.cyl('headband', j['head'] + V((0, 0, d['head'] * 0.45)), d['head'] * 0.83, 0.02, K.mat('headband', '#20e0ff', rough=0.5, bump=0.1)), rig, 'head')
    # death gibs: hairspray puddle, the wig and picks on their own bone (scale 0 = hidden)
    fx = extra_bone(rig, 'fx', (0, 0, 0), (0, 0, 0.1), None)
    puddle = K.blobs('puddle', [((0, 0, 0), (0.26, 0.18, 0.03)), ((0.13, 0.05, 0), (0.13, 0.11, 0.025)), ((-0.14, -0.03, 0), (0.12, 0.1, 0.025))],
                     K.mat('hairspray_puddle', '#ff6ab4', rough=0.05, coat=1.0), resolution=0.01)
    R.attach(puddle, rig, fx)
    wigd = dict(d)
    RB.hair(rig, {'head': V((0, 0, 0.02))}, wigd, hair, 'poof', guides=120, per=10, bone=fx, length=0.12, cover=(-0.1, 1.0),
            name='wig', centre=V((0, 0, 0.03)), scalp=True, seed=5)
    picks_pile(rig, fx, (0, -0.02, 0), n=8)
    char_spec()
    # ---- actions
    hide_fx = {'fx': {'s': 0.001}}
    base = dict(extra=hide_fx)
    act(rig, 'idle', [
        P(legL=(4, 8, 6), legR=(-2, 6, 6), root=(0, 0, -0.008), head=(-6, 0, 0), **base),
        P(legL=(6, 16, 6), legR=(0, 14, 6), root=(0, 0, -0.022), head=(18, 0, 4), chest=(6, 0, 0), **base),
    ])
    act(rig, 'walk', [
        P(legL=(28, 10), legR=(-22, 18), root=(0, 0, -0.012), rootr=(0, 6, 0), chest=(4, -6, 0), head=(4, 0, -3), **base),
        P(legL=(4, 30), legR=(-8, 6), root=(0, 0, 0.012), head=(-4, 0, 0), **base),
        P(legL=(-22, 18), legR=(28, 10), root=(0, 0, -0.012), rootr=(0, -6, 0), chest=(4, 6, 0), head=(4, 0, 3), **base),
        P(legL=(-8, 6), legR=(4, 30), root=(0, 0, 0.012), head=(-4, 0, 0), **base),
    ])
    act(rig, 'attack', [
        P(legL=(10, 14, 8), legR=(-10, 8, 8), spine=(-14, 0, 0), chest=(-8, 0, 0), head=(-20, 0, 0), guitar=(0, 0, 0),
          gloc=(0, 0.04, 0), **base),
        P(legL=(16, 26, 10), legR=(-14, 14, 10), root=(0, 0, -0.03), spine=(14, 0, 0), chest=(8, 0, 0), head=(16, 0, 0),
          gloc=(0, -0.02, -0.04), **base),
        P(legL=(14, 22, 10), legR=(-12, 12, 10), root=(0, 0, -0.02), spine=(8, 0, 0), head=(26, 0, 8), **base),
    ])
    act(rig, 'pain', [
        P(legL=(-6, 14, 8), legR=(12, 20, 8), root=(0, 0.03, -0.02), spine=(-16, 0, 6), chest=(-10, 0, 0), head=(-24, 0, 10),
          extra=dict(hide_fx, hair={'s': 1.12})),
    ])
    death = [
        # stagger back, hair puffs up
        P(legL=(-10, 10, 8), legR=(10, 20, 8), root=(0, 0.04, 0), spine=(-20, 0, 0), head=(-30, 0, 0), extra=dict(hide_fx, hair={'s': 1.3})),
        # hair EXPLODES (huge), arms fly up
        P(legL=(-10, 6, 14), legR=(6, 6, 14), root=(0, 0.06, 0.02), spine=(-12, 0, 0), head=(-20, 0, 0), armL=(150, 10, 30), armR=(150, 10, 30),
          extra=dict(hide_fx, hair={'s': 1.9})),
        # spinning
        P(legL=(10, 30, 10), legR=(-10, 10, 10), root=(0, 0.06, 0), rootr=(0, 90, 0), armL=(90, 0, 80), armR=(90, 0, 80), extra=dict(hide_fx, hair={'s': 1.7})),
        # deflating like a balloon
        P(legL=(10, 40, 20), legR=(-10, 40, 20), root=(0, 0.04, -0.06), rootr=(0, 200, 0), roots=(1.15, 0.6, 1.15), armL=(40, 30, 50), armR=(40, 30, 50),
          extra={'fx': {'s': 0.4}, 'hair': {'s': 1.4}}),
        P(legL=(0, 60, 30), legR=(0, 60, 30), root=(0, 0.02, -0.12), rootr=(0, 300, 0), roots=(1.3, 0.35, 1.3), armL=(20, 30, 60), armR=(20, 30, 60),
          extra={'fx': {'s': 0.8}, 'hair': {'s': 1.2}}),
        P(root=(0, 0, -0.1), rootr=(0, 360, 0), roots=(1.2, 0.02, 1.2), extra={'fx': {'s': 1.0}}),
        P(root=(0, 0, -0.1), rootr=(0, 360, 0), roots=(0.001, 0.001, 0.001), extra={'fx': {'s': (1.08, 1.0, 0.85)}}),
    ]
    act(rig, 'death', death, ik_off=[(), ('L', 'R'), ('L', 'R'), ('L', 'R'), ('L', 'R'), ('L', 'R'), ('L', 'R')])
    return rig



# ------------------------------------------------------------------ shared bits
def fx_bone(rig):
    return extra_bone(rig, 'fx', (0, 0, 0), (0, 0, 0.1), None)


HIDE = {'fx': {'s': 0.001}}


def hx(**more):
    d = dict(HIDE)
    d.update(more)
    return d


def puddle(rig, bone, color, name, size=1.0, z=0.05):
    ob = K.blobs(name, [((0, 0, 0), (0.24 * size, 0.17 * size, z)), ((0.12 * size, 0.05, 0), (0.12 * size, 0.1, z * 0.8)),
                        ((-0.13 * size, -0.03, 0), (0.11 * size, 0.09, z * 0.8))], K.mat(name, color, rough=0.15), resolution=0.012)
    return R.attach(ob, rig, bone)


def fedora(rig, bone, top, felt, band, scale=1.0, tilt=(0, 0, 0)):
    obs = [K.cyl('brim', top + V((0, 0, -0.01)), 0.15 * scale, 0.014, felt, segs=24),
           K.cyl('crown', top + V((0, 0, 0.04 * scale)), 0.085 * scale, 0.09 * scale, felt, r2=0.075 * scale, segs=20),
           K.cyl('band', top + V((0, 0, 0.012)), 0.088 * scale, 0.025, band, segs=20),
           K.ball('dent', top + V((0, 0, 0.088 * scale)), (0.06 * scale, 0.03, 0.015), K.mat('hat_dent', '#0a0810'))]
    return [R.attach(o, rig, bone) for o in obs]


def strummer_actions(rig, walk_style='strut', att=None, pain=None, death=None, death_ik=None, idle=None, walk=None):
    act(rig, 'idle', idle)
    act(rig, 'walk', walk)
    act(rig, 'attack', att[0], ik_off=att[1] if len(att) > 1 else ())
    act(rig, 'pain', pain)
    act(rig, 'death', death, ik_off=death_ik or ())


# ================================================================== Grunge Zombie
def grunge():
    d = dict(H.DIMS, hip=0.43, thigh=0.2, shin=0.2, torso=0.3, limb=0.045, arm=0.038, chest=(0.135, 0.09, 0.115),
             belly=(0.115, 0.08, 0.085), head=0.1, hand=0.045, boot=(0.05, 0.08, 0.042))
    skin = K.mat('zombie_skin', '#a4d85c', rough=0.7, pattern='noise', color2='#84b848', scale=18)
    m = {'skin': skin, 'head': skin,
         'shirt': K.mat('flannel', '#f04838', rough=0.9, pattern='plaid', color2='#7a1c18', scale=16),
         'belly': K.mat('tee_grey', '#9a9aae', rough=0.9),
         'sleeve': K.mat('flannel', '#f04838'), 'fore': K.mat('flannel', '#f04838'),
         'pants': K.mat('jeans', '#6a92d8', rough=0.9, pattern='noise', color2='#5078b8', scale=20),
         'boot': K.mat('sneaker', '#e8e4f0', rough=0.8)}
    gbody = K.mat('grunge_guitar', '#4ad8b8', rough=0.4, pattern='noise', color2='#30a088', scale=12)
    gobs, gi = H.guitar('jag', 'offset', gbody, at=(-0.03, -0.11, 0.38), ang=18, guard=K.mat('tortoise', '#7a3a14', pattern='noise', color2='#3a1a08', scale=40))
    rig, j = H.make_rig(d, {'at': gi['at'], 'dir': gi['dir'], 'handL': gi['fret'], 'handR': gi['pick']})
    H.body(rig, j, d, m)
    for g in gobs:
        R.attach(g, rig, 'guitar')
    # open flannel over a grey tee: tee panel down the front
    R.attach(K.box('tee', j['chest'] + V((0, -0.075, 0.03)), (0.09, 0.04, 0.2), m['belly'], bevel=0.02), rig, 'chest')
    R.attach(K.slab('flannel_tail', [(-0.13, 0.04), (0.13, 0.04), (0.14, -0.08), (-0.14, -0.08)], 0.17, m['shirt'], plane='XZ',
                    at=j['pelvis'] + V((0, 0.01, 0.04)), bevel=0.02), rig, 'hips')
    # knee rips
    for s in 'LR':
        R.attach(K.ball('rip.' + s, j['knee' + s] + V((0, -0.038, 0)), (0.03, 0.015, 0.022), skin), rig, 'shin.' + s)
        R.attach(K.ball('sole.' + s, j['ankle' + s] + V((0, -0.035, -0.03)), (0.052, 0.082, 0.016), K.mat('sole', '#d8d4dc')), rig, 'foot.' + s)
    # beanie and long greasy hair hanging in front of the face (one eye peeks through)
    h = j['head']
    hair = K.mat('grunge_hair', '#a06a34', rough=0.9, pattern='noise', color2='#7a4e24', scale=40)
    # greasy curtains from under the beanie down past the shoulders; a lock hangs over one eye
    sph = [(h + V((0.092, 0.01, -0.03)), (0.045, 0.07, 0.1)), (h + V((-0.092, 0.01, -0.03)), (0.045, 0.07, 0.1)),
           (h + V((0.1, 0.02, -0.13)), (0.05, 0.06, 0.08)), (h + V((-0.1, 0.02, -0.13)), (0.05, 0.06, 0.08)),
           (h + V((0, 0.07, -0.04)), (0.1, 0.05, 0.12)), (h + V((0, 0.07, -0.15)), (0.11, 0.05, 0.08)),
           (h + V((-0.05, -0.08, -0.02)), (0.035, 0.025, 0.075))]
    R.attach(K.blobs('hair', sph, hair, resolution=0.012), rig, 'head')
    beanie = K.mat('beanie', '#3e5aa0', rough=0.95, pattern='stripes', color2='#30487e', scale=70)
    R.attach(K.ball('beanie', h + V((0, 0.005, 0.045)), (0.108, 0.106, 0.09), beanie), rig, 'head')
    R.attach(K.cyl('beanie_cuff', h + V((0, 0.005, 0.03)), 0.112, 0.04, beanie, segs=20), rig, 'head')
    H.face(rig, j, d, spread=0.04, eye_r=0.022, eye='#f0f0c0', pupil='#a01010', eye_z=0.012, mouth_w=0.04, mouth_h=0.028,
           mouth_z=-0.05, droop=0.3, lids='#6e9038')
    fx = fx_bone(rig)
    puddle(rig, fx, '#7ab040', 'slime', 1.5, z=0.07)
    R.attach(K.ball('fbeanie', V((0.02, 0, 0.1)), (0.1, 0.1, 0.075), beanie), rig, fx)
    R.attach(K.cyl('fcuff', V((0.02, 0, 0.07)), 0.105, 0.04, beanie, segs=20), rig, fx)
    picks_pile(rig, fx, (0, -0.04, 0), n=5, seed=8)
    char_spec([96, 112], {'idle': frames(2), 'walk': frames(4), 'attack': frames(3), 'pain': frames(1), 'death': frames(7)})
    hunch = dict(spine=(14, 0, 0), chest=(8, 0, 0), head=(-4, 0, 8))
    def Q(**k):  # hunched pose
        b = dict(hunch)
        b.update(k)
        b.setdefault('extra', HIDE)
        return P(**b)
    strummer_actions(rig,
        idle=[Q(legL=(4, 10, 4), legR=(-4, 8, 4), head=(0, 0, 12)), Q(legL=(4, 14, 4), legR=(-4, 12, 4), root=(0, 0, -0.012), head=(10, 0, 18), spine=(18, 0, -3))],
        walk=[Q(legL=(24, 12), legR=(-14, 22), root=(0, 0, -0.015), rootr=(0, 8, -4), head=(4, 0, 16)),
              Q(legL=(8, 20), legR=(-20, 40), root=(0, 0, -0.005), rootr=(0, 0, -6), head=(0, 0, 20)),
              Q(legL=(-14, 22), legR=(20, 8), root=(0, 0, -0.02), rootr=(0, -8, 4), head=(4, 0, 6)),
              Q(legL=(-20, 34), legR=(4, 14), root=(0, 0, -0.008), rootr=(0, 0, 3), head=(-2, 0, 10))],
        # swing the guitar like a club, screaming
        att=([Q(legL=(12, 14, 6), legR=(-14, 10, 6), spine=(-12, 20, 0), chest=(-10, 10, 0), head=(-24, 0, 0), guitar=(0, -110, 30), gloc=(0.1, 0.14, 0.05)),
              Q(legL=(24, 30, 6), legR=(-20, 10, 6), root=(0, -0.04, -0.03), spine=(28, -14, 0), chest=(12, -8, 0), head=(-10, 0, 0), guitar=(70, -40, 0), gloc=(0.0, -0.06, -0.12)),
              Q(legL=(20, 26, 6), legR=(-18, 12, 6), root=(0, -0.03, -0.03), spine=(22, -10, 0), head=(-30, 0, 0), guitar=(40, -20, 0), gloc=(0, 0, -0.06))],),
        pain=[Q(legL=(-8, 16, 8), legR=(14, 20, 8), root=(0, 0.03, -0.02), spine=(-12, 0, 10), head=(-30, 0, 20))],
        death=[Q(legL=(-6, 20, 8), legR=(10, 24, 8), root=(0, 0.03, -0.02), spine=(-14, 0, 10), head=(-30, 0, 24)),
               Q(legL=(10, 70, 8), legR=(10, 70, 8), root=(0, 0, -0.14), spine=(20, 0, -10), head=(30, 0, -20), armL=(-10, 0, 20), armR=(-10, 0, 20)),
               Q(legL=(40, 100, 8), legR=(40, 100, 8), root=(0, -0.04, -0.22), rootr=(30, 0, 0), spine=(30, 0, 0), head=(40, 0, 0), armL=(-20, 0, 30), armR=(-20, 0, 30)),
               Q(legL=(60, 100, 8), legR=(60, 100, 8), root=(0, 0.3, -0.27), rootr=(70, 0, 0), roots=(1.1, 0.8, 1.1), extra={'fx': {'s': 0.4}}),
               Q(legL=(60, 100, 8), legR=(60, 100, 8), root=(0, 0.18, -0.3), rootr=(85, 0, 0), roots=(1.2, 0.45, 1.2), extra={'fx': {'s': 0.7}}),
               P(root=(0, 0.06, -0.32), rootr=(88, 0, 0), roots=(1.3, 0.15, 1.3), extra={'fx': {'s': 0.95}}),
               P(roots=0.001, extra={'fx': {'s': (1.05, 1, 0.9)}})],
        death_ik=[(), ('L', 'R'), ('L', 'R'), ('L', 'R'), ('L', 'R'), ('L', 'R'), ('L', 'R')])
    return rig


# ================================================================== Blues Ghoul
def blues():
    d = dict(H.DIMS, hip=0.44, thigh=0.21, shin=0.21, torso=0.31, limb=0.042, arm=0.036, chest=(0.13, 0.085, 0.115),
             belly=(0.115, 0.08, 0.085), head=0.098, boot=(0.048, 0.08, 0.035))
    skin = K.mat('ghoul_skin', '#7ab4ff', rough=0.6)
    suit = K.mat('blues_suit', '#5a4892', rough=0.7, pattern='stripes', color2='#7a66b8', scale=30)
    m = {'skin': skin, 'shirt': suit, 'belly': suit, 'sleeve': suit, 'fore': suit, 'pants': suit,
         'boot': K.mat('spats', '#f0ece4', rough=0.4)}
    sun = K.mat('sunburst', '#c0601c', rough=0.3, pattern='burst', colors=['#ffd060', '#f8a038', '#d06020', '#7a2a0c'])
    def fholes(name, sc, th):
        fm = K.mat('fhole', '#140c1c')
        return [K.slab(name + '_f', [(-0.02, 0.005), (0.04, 0.012), (0.04, 0.0), (-0.02, -0.006)], 0.004, fm, plane='XZ',
                       at=(-0.03, -th * sc / 2 - 0.002, side * 0.07)) for side in (1, -1)]
    gobs, gi = H.guitar('hollow', 'hollow', sun, at=(-0.03, -0.12, 0.47), ang=22, scale=1.05, thick=0.06, extra=fholes)
    rig, j = H.make_rig(d, {'at': gi['at'], 'dir': gi['dir'], 'handL': gi['fret'], 'handR': gi['pick']})
    H.body(rig, j, d, m)
    for g in gobs:
        R.attach(g, rig, 'guitar')
    shirt = K.mat('white_shirt', '#e8e4f0', rough=0.6)
    R.attach(K.slab('shirtfront', [(-0.035, 0.07), (0.035, 0.07), (0.0, -0.1)], 0.02, shirt, plane='XZ', at=j['chest'] + V((0, -0.085, 0.04))), rig, 'chest')
    R.attach(K.slab('tie', [(-0.014, 0.06), (0.014, 0.06), (0.022, -0.06), (0, -0.085), (-0.022, -0.06)], 0.012, K.mat('red_tie', '#d02a2a', rough=0.4), plane='XZ',
                    at=j['chest'] + V((0, -0.098, 0.03))), rig, 'chest')
    for s in 'LR':
        R.attach(K.ball('toecap.' + s, j['ankle' + s] + V((0, -0.06, -0.012)), (0.044, 0.04, 0.03), K.mat('shoe_black', '#1a1420', rough=0.2)), rig, 'foot.' + s)
    h = j['head']
    felt = K.mat('fedora', '#2a2436', rough=0.8)
    hat = extra_bone(rig, 'hat', h + V((0, 0, d['head'] * 0.75)), h + V((0, 0, 0.2)), 'head')
    fedora(rig, hat, h + V((0, 0, d['head'] * 0.78)), felt, K.mat('hat_band', '#c02828'))
    H.face(rig, j, d, spread=0.04, eye_r=0.022, eye='#f4f4ff', pupil='#140c1c', eye_z=0.005, mouth_w=0.035, mouth_h=0.012,
           mouth_z=-0.05, droop=0.6, lids='#3a5a94', brows='#1a1630')
    R.attach(K.ball('tear', h + V((0.048, -0.09, -0.03)), (0.009, 0.006, 0.013), K.mat('tear', '#b0e8ff', rough=0.1)), rig, 'head')
    R.attach(K.ball('bags', h + V((0, -0.08, -0.012)), (0.07, 0.02, 0.012), K.mat('eyebags', '#3a5a94')), rig, 'head')
    fx = fx_bone(rig)
    puddle(rig, fx, '#3a62b8', 'blue_puddle', 1.0)
    fhat = fedora(rig, fx, V((0.0, 0.0, 0.05)), felt, K.mat('hat_band', '#c02828'), tilt=(0, 0, 0))
    char_spec([96, 120], {'idle': frames(2), 'walk': frames(4), 'attack': frames(3), 'pain': frames(1), 'death': frames(7)})
    sad = dict(spine=(6, 0, 0), chest=(8, 0, 0), head=(14, 0, -6))
    def Q(**k):
        b = dict(sad)
        b.update(k)
        b.setdefault('extra', HIDE)
        return P(**b)
    strummer_actions(rig,
        idle=[Q(legL=(2, 6, 4), legR=(-2, 4, 4)), Q(legL=(2, 8, 4), legR=(-2, 6, 4), root=(0, 0, -0.008), head=(20, 0, -10), chest=(10, 0, 3))],
        walk=[Q(legL=(18, 8), legR=(-14, 14), root=(0, 0, -0.008), head=(16, 0, -10)),
              Q(legL=(4, 18), legR=(-6, 4), root=(0, 0, 0.004), head=(14, 0, -6)),
              Q(legL=(-14, 14), legR=(18, 8), root=(0, 0, -0.008), head=(16, 0, -2)),
              Q(legL=(-6, 4), legR=(4, 18), root=(0, 0, 0.004), head=(14, 0, -6))],
        # bending a note: neck up, head thrown back in agony
        att=([Q(legL=(4, 10, 6), legR=(-4, 8, 6), spine=(0, 0, 0), chest=(-4, 0, 0), head=(0, 0, -10), guitar=(0, 0, 0)),
              Q(legL=(6, 18, 8), legR=(-6, 14, 8), root=(0, 0, -0.02), spine=(-12, 0, 6), chest=(-10, 0, 0), head=(-34, 0, 14), guitar=(0, 0, -25), gloc=(0, 0.03, 0)),
              Q(legL=(6, 18, 8), legR=(-6, 14, 8), root=(0, 0, -0.02), spine=(-14, 0, 8), chest=(-12, 0, 0), head=(-38, 0, 20), guitar=(0, 0, -35), gloc=(0, 0.04, 0))],),
        pain=[Q(legL=(-6, 12, 8), legR=(10, 16, 8), root=(0, 0.03, -0.015), spine=(-14, 0, -8), head=(-26, 0, -14))],
        # sinks slowly through the floor, the hat is left on a blue puddle
        death=[Q(legL=(-4, 10, 4), legR=(6, 14, 4), root=(0, 0.02, -0.01), spine=(-10, 0, 0), head=(-26, 0, 0)),
               Q(legL=(2, 30, 4), legR=(2, 30, 4), root=(0, 0, -0.06), head=(30, 0, -10), spine=(10, 0, 0), extra={'fx': {'s': 0.3}}),
               Q(root=(0, 0, -0.2), head=(30, 0, 10), extra={'fx': {'s': 0.5}, 'hat': {'l': (0, 0.0, 0)}}),
               Q(root=(0, 0, -0.42), head=(30, 0, -10), extra={'fx': {'s': 0.7}}),
               Q(root=(0, 0, -0.66), head=(30, 0, 0), extra={'fx': {'s': 0.85}, 'hat': {'l': (0, 0.12, 0)}}),
               Q(root=(0, 0, -0.95), extra={'fx': {'s': 1.0}, 'hat': {'l': (0, 0.2, 0)}}),
               P(roots=0.001, extra={'fx': {'s': 1.0}})])
    return rig

# ================================================================== Windmill Brute
def windmill():
    d = dict(H.DIMS, hip=0.4, hipw=0.09, thigh=0.18, shin=0.18, torso=0.36, sh=0.24, upper=0.17, fore=0.17, limb=0.066,
             arm=0.066, hand=0.075, head=0.082, neck=0.02, chest=(0.25, 0.15, 0.18), belly=(0.19, 0.13, 0.11),
             pelvis=(0.15, 0.1, 0.09), boot=(0.068, 0.095, 0.05))
    skin = K.mat('brute_skin', '#d4805a', rough=0.6)
    suit = K.mat('boilersuit', '#e8e4ee', rough=0.8)
    m = {'skin': skin, 'shirt': suit, 'belly': suit, 'sleeve': suit, 'fore': skin, 'pants': suit,
         'boot': K.mat('docs', '#a81c1c', rough=0.3)}
    sg = K.mat('sg_red', '#d03028', rough=0.25)
    gobs, gi = H.guitar('sg', 'sg', sg, at=(-0.04, -0.17, 0.52), ang=24, guard=K.mat('sg_guard', '#141418'), scale=1.05)
    rig, j = H.make_rig(d, {'at': gi['at'], 'dir': gi['dir'], 'handL': gi['fret'], 'handR': gi['pick']})
    H.body(rig, j, d, m)
    for g in gobs:
        R.attach(g, rig, 'guitar')
    band = K.mat('wristband', '#34343e', rough=0.7)
    for s_ in 'LR':
        # Popeye forearms and wristbands, rolled-up sleeves
        R.attach(K.ball('forearm_bulge.' + s_, j['elbow' + s_] + (j['wrist' + s_] - j['elbow' + s_]) * 0.4, (0.085, 0.085, 0.1), skin), rig, 'forearm.' + s_)
        R.attach(K.cyl('wband.' + s_, j['wrist' + s_] + (j['elbow' + s_] - j['wrist' + s_]) * 0.12, 0.07, 0.05, band), rig, 'forearm.' + s_)
        R.attach(K.cyl('cuff.' + s_, j['elbow' + s_], 0.078, 0.045, suit), rig, 'upperarm.' + s_)
    R.attach(K.box('zip', j['chest'] + V((0, -0.12, 0.0)), (0.02, 0.02, 0.26), K.mat('zip', '#8a8494')), rig, 'chest')
    R.attach(K.cyl('belt', j['pelvis'] + V((0, 0, 0.05)), 0.152, 0.04, K.mat('belt_black', '#22222a')), rig, 'hips')
    h = j['head']
    R.attach(K.ball('jaw', h + V((0, -0.025, -0.05)), (0.09, 0.075, 0.06), skin), rig, 'head')
    R.attach(K.ball('nose', h + V((0, -0.095, -0.005)), (0.028, 0.035, 0.032), K.mat('nose', '#c06a48')), rig, 'head')
    R.attach(K.ball('buzz', h + V((0, 0.006, 0.03)), (0.088, 0.088, 0.07), K.mat('buzzcut', '#2a1a10', rough=0.9)), rig, 'head')
    for s_ in (1, -1):
        R.attach(K.ball('ear', h + V((s_ * 0.085, 0, 0)), (0.02, 0.03, 0.035), skin), rig, 'head')
    H.face(rig, j, d, spread=0.035, eye_r=0.018, eye_z=0.02, mouth_w=0.045, mouth_h=0.016, mouth_z=-0.06, grin=True, teeth='#ffffff',
           brows='#2a1a10')
    fx = fx_bone(rig)
    for i, (x, z) in enumerate(((-0.12, 0.3), (0.0, 0.38), (0.13, 0.31))):  # cartoon stars over the knocked-out brute
        R.attach(K.slab('star', [(0.035 * math.cos(math.pi / 2 + k * math.pi / 5) * (1 if k % 2 == 0 else 0.45),
                                  0.035 * math.sin(math.pi / 2 + k * math.pi / 5) * (1 if k % 2 == 0 else 0.45)) for k in range(10)],
                        0.012, K.emissive('star', '#fff070', 1.0), plane='XZ', at=(x, -0.1, z)), rig, fx)
    picks_pile(rig, fx, (0, -0.25, 0), n=6, seed=11, spread=0.12)
    char_spec([120, 112], {'idle': frames(2), 'walk': frames(4), 'attack': frames(3), 'pain': frames(1), 'death': frames(7)})
    def Q(**k):
        k.setdefault('extra', HIDE)
        k.setdefault('chest', (4, 0, 0))
        return P(**k)
    up = (175, 0, 12)
    strummer_actions(rig,
        idle=[Q(legL=(6, 10, 12), legR=(-6, 8, 12)), Q(legL=(6, 14, 12), legR=(-6, 12, 12), root=(0, 0, -0.012), chest=(8, 0, 0), head=(6, 0, 0))],
        walk=[Q(legL=(26, 14, 8), legR=(-20, 18, 8), root=(0, 0, -0.015), rootr=(0, 10, -4)),
              Q(legL=(6, 36, 8), legR=(-6, 8, 8), root=(0, 0, 0.01), rootr=(0, 0, -6)),
              Q(legL=(-20, 18, 8), legR=(26, 14, 8), root=(0, 0, -0.015), rootr=(0, -10, 4)),
              Q(legL=(-6, 8, 8), legR=(6, 36, 8), root=(0, 0, 0.01), rootr=(0, 0, 6))],
        att=([Q(legL=(8, 12, 12), legR=(-10, 10, 12), spine=(-10, 0, 8), head=(-14, 0, 0), armR=up),
              Q(legL=(22, 30, 12), legR=(-18, 12, 12), root=(0, -0.05, -0.03), spine=(14, 0, 0), head=(6, 0, 0), armR=(95, 0, 20)),
              Q(legL=(28, 36, 12), legR=(-22, 14, 12), root=(0, -0.08, -0.04), spine=(20, 0, 0), head=(14, 0, 0))],
             [('R',), ('R',), ()]),
        pain=[Q(legL=(-8, 14, 12), legR=(12, 18, 12), root=(0, 0.04, -0.02), spine=(-14, 0, 10), head=(-20, 0, 14))],
        # windmills so hard he takes off like a helicopter, then crashes flat on his back (seeing stars)
        death=[Q(legL=(-6, 14, 12), legR=(10, 18, 12), root=(0, 0.03, -0.02), spine=(-12, 0, 8), head=(-20, 0, 10), armR=up),
               Q(legL=(0, 20, 14), legR=(0, 20, 14), root=(0, 0, 0.04), armL=(170, 0, 30), armR=(170, 0, 30), head=(-20, 0, 0)),
               Q(legL=(-10, 40, 14), legR=(-10, 40, 14), root=(0, 0, 0.16), rootr=(0, 120, 0), armL=(90, 0, 85), armR=(90, 0, 85)),
               Q(legL=(-10, 40, 14), legR=(-10, 40, 14), root=(0, 0, 0.2), rootr=(-20, 260, 0), armL=(90, 0, 85), armR=(90, 0, 85)),
               Q(legL=(20, 10, 14), legR=(20, 10, 14), root=(0, -0.2, 0.08), rootr=(-60, 360, 0), armL=(120, 0, 40), armR=(120, 0, 40)),
               Q(legL=(10, 0, 20), legR=(10, 0, 20), root=(0, -0.45, 0.08), rootr=(-90, 360, 0), armL=(160, 0, 60), armR=(160, 0, 60), head=(-10, 0, 0),
                 extra={'fx': {'s': 0.6}}),
               Q(legL=(10, 0, 20), legR=(10, 0, 20), root=(0, -0.45, 0.08), rootr=(-90, 360, 0), armL=(160, 0, 60), armR=(160, 0, 60), head=(-10, 20, 0),
                 extra={'fx': {'s': 1.0, 'r': (0, 0, 40)}})],
        death_ik=[('R',), ('L', 'R'), ('L', 'R'), ('L', 'R'), ('L', 'R'), ('L', 'R'), ('L', 'R')])
    return rig


# ================================================================== The Burning Lefty (boss)
def lefty():
    d = dict(H.DIMS, hip=0.6, hipw=0.1, thigh=0.28, shin=0.28, foot=0.14, torso=0.46, sh=0.25, upper=0.22, fore=0.21,
             limb=0.07, arm=0.062, hand=0.075, head=0.16, neck=0.03, chest=(0.25, 0.16, 0.19), belly=(0.2, 0.14, 0.13),
             pelvis=(0.155, 0.11, 0.1), boot=(0.075, 0.12, 0.06))
    skin = K.mat('devil_skin', '#ff4a34', rough=0.45)
    jacket = K.mat('lefty_jacket', '#8a62c0', rough=0.6)
    shirt = K.mat('psychedelic', '#ff4040', rough=0.5, pattern='swirl', scale=3.5,
                  colors=['#ff4040', '#ffb030', '#f8f040', '#40d060', '#40a0ff', '#a050ff'])
    m = {'skin': skin, 'shirt': shirt, 'belly': shirt, 'sleeve': jacket, 'fore': jacket,
         'pants': K.mat('lefty_pants', '#6a4a98', rough=0.6, pattern='hstripes', color2='#9a78c8', scale=14),
         'boot': K.mat('lefty_boots', '#22222a', rough=0.3)}
    strat = K.mat('lefty_strat', '#f4f0f8', rough=0.3, pattern='dots', color2='#141418', scale=9)
    fire = K.emissive('fire_orange', '#ff8a1e', 1.6)
    fire2 = K.emissive('fire_yellow', '#ffe060', 1.6)

    def guitar_flames(name, sc, th):
        return [K.blobs(name + '_fl', [((-0.08, -0.04, 0.08), 0.045), ((-0.13, -0.04, 0.03), 0.04), ((-0.03, -0.04, 0.1), 0.035),
                                       ((-0.11, -0.04, 0.13), 0.03), ((0.03, -0.04, 0.09), 0.025), ((-0.15, -0.04, -0.04), 0.03)], fire, resolution=0.01),
                K.blobs(name + '_fl2', [((-0.08, -0.06, 0.07), 0.025), ((-0.12, -0.06, 0.02), 0.02)], fire2, resolution=0.01)]
    gobs, gi = H.guitar('strat', 'strat', strat, at=(0.08, -0.24, 0.7), ang=30, lefty=True, upside=True, scale=1.9,
                        guard=K.mat('strat_guard', '#141418'), extra=guitar_flames)
    rig, j = H.make_rig(d, {'at': gi['at'], 'dir': gi['dir'], 'handL': gi['pick'], 'handR': gi['fret']})
    H.body(rig, j, d, m)
    for g in gobs:
        R.attach(g, rig, 'guitar')
    # open jacket lapels over the psychedelic shirt
    for s_ in (1, -1):
        R.attach(K.ball('lapel', j['chest'] + V((s_ * 0.2, -0.02, 0.03)), (0.07, 0.12, 0.18), jacket), rig, 'chest')
    R.attach(K.cyl('belt', j['pelvis'] + V((0, 0, 0.06)), 0.16, 0.045, K.mat('belt_gold', '#e0b830', rough=0.3)), rig, 'hips')
    h = j['head']
    bone = K.mat('horn', '#f4ecd8', rough=0.5)
    for s_ in (1, -1):
        R.attach(K.cyl('horn', h + V((s_ * 0.13, 0, 0.11)), 0.035, 0.14, bone, r2=0.004, rot=(0, s_ * 30, 0)), rig, 'head')
    R.attach(K.ball('goatee', h + V((0, -0.11, -0.14)), (0.04, 0.03, 0.05), K.mat('goatee', '#3a0c10')), rig, 'head')
    H.face(rig, j, d, eye='#fff070', pupil='#140c1c', spread=0.06, eye_r=0.034, eye_z=0.02, mouth_w=0.08, mouth_h=0.03,
           mouth_z=-0.07, grin=True, teeth='#ffffff', brows='#3a0c10')
    fb = extra_bone(rig, 'flamehair', h + V((0, 0, 0.1)), h + V((0, 0, 0.25)), 'head')
    R.attach(K.blobs('flamehair', [(h + V((0, 0.02, 0.15)), 0.09), (h + V((0.07, 0.02, 0.2)), 0.05), (h + V((-0.07, 0.02, 0.21)), 0.05),
                                    (h + V((0, 0.02, 0.27)), 0.05), (h + V((0.03, 0.0, 0.33)), 0.03), (h + V((-0.1, 0.03, 0.13)), 0.05),
                                    (h + V((0.1, 0.03, 0.13)), 0.05)], fire, resolution=0.012), rig, fb)
    R.attach(K.blobs('flamecore', [(h + V((0, -0.04, 0.16)), 0.06), (h + V((0.02, -0.04, 0.22)), 0.035)], fire2, resolution=0.012), rig, fb)
    # attack flames burst out of the guitar
    gf = extra_bone(rig, 'gfire', gi['at'], gi['at'] + V((0, 0, 0.1)), 'guitar')
    R.attach(K.blobs('gfire', [(gi['at'] + V((0, -0.08, 0.05)), 0.12), (gi['at'] + V((0.1, -0.1, 0.18)), 0.09), (gi['at'] + V((-0.1, -0.1, 0.2)), 0.09),
                               (gi['at'] + V((0, -0.12, 0.3)), 0.08), (gi['at'] + V((0.05, -0.12, 0.42)), 0.05)], fire, resolution=0.015), rig, gf)
    R.attach(K.blobs('gfire2', [(gi['at'] + V((0, -0.16, 0.08)), 0.07), (gi['at'] + V((0, -0.16, 0.2)), 0.05)], fire2, resolution=0.015), rig, gf)
    # death: a bonfire, then a pile of ash with his horns on top
    fx = fx_bone(rig)
    R.attach(K.blobs('ash', [((0, 0, 0), (0.3, 0.22, 0.09)), ((0.1, 0.05, 0.05), (0.15, 0.12, 0.08)), ((-0.12, 0, 0.04), (0.13, 0.1, 0.07))],
                     K.mat('ash', '#4a4a56', rough=1.0, pattern='noise', color2='#2a2a32', scale=30), resolution=0.015), rig, fx)
    for s_ in (1, -1):
        R.attach(K.cyl('ashhorn', (s_ * 0.08, -0.03, 0.15), 0.035, 0.14, bone, r2=0.004, rot=(0, s_ * 30, 0)), rig, fx)
    R.attach(K.blobs('embers', [((0.05, -0.12, 0.06), 0.03), ((-0.1, -0.1, 0.05), 0.025), ((0.15, -0.05, 0.04), 0.02)], fire, resolution=0.01), rig, fx)
    pyre = extra_bone(rig, 'pyre', (0, 0, 0), (0, 0, 0.2), None)
    R.attach(K.blobs('pyre', [((0, -0.02, 0.2), 0.3), ((0.15, -0.02, 0.5), 0.2), ((-0.15, -0.02, 0.55), 0.2), ((0, -0.02, 0.8), 0.18),
                              ((0.08, -0.02, 1.05), 0.1), ((-0.08, -0.02, 1.15), 0.07), ((0.2, -0.02, 0.85), 0.08), ((-0.22, -0.02, 0.9), 0.08)],
                     fire, resolution=0.02), rig, pyre)
    R.attach(K.blobs('pyrecore', [((0, -0.2, 0.25), 0.2), ((0, -0.2, 0.55), 0.13), ((0.0, -0.2, 0.78), 0.07)], fire2, resolution=0.02), rig, pyre)
    char_spec([160, 176], {'idle': frames(2), 'walk': frames(4), 'attack': frames(4), 'pain': frames(1), 'death': frames(8)}, palette=40)
    H0 = {'fx': {'s': 0.001}, 'pyre': {'s': 0.001}, 'gfire': {'s': 0.001}}

    def Q(**k):
        e = dict(H0)
        e.update(k.pop('extra', {}))
        k['extra'] = e
        return P(**k)
    act(rig, 'idle', [Q(legL=(4, 8, 10), legR=(-4, 6, 10), head=(-4, 0, 0)),
                      Q(legL=(4, 12, 10), legR=(-4, 10, 10), root=(0, 0, -0.015), head=(10, 0, -6), chest=(6, 0, 0), extra={'flamehair': {'s': 1.15}})])
    act(rig, 'walk', [Q(legL=(26, 12, 6), legR=(-20, 18, 6), root=(0, 0, -0.02), rootr=(0, 8, 0)),
                      Q(legL=(4, 32, 6), legR=(-8, 6, 6), root=(0, 0, 0.015), extra={'flamehair': {'s': 1.1}}),
                      Q(legL=(-20, 18, 6), legR=(26, 12, 6), root=(0, 0, -0.02), rootr=(0, -8, 0)),
                      Q(legL=(-8, 6, 6), legR=(4, 32, 6), root=(0, 0, 0.015), extra={'flamehair': {'s': 1.1}})])
    act(rig, 'attack', [
        Q(legL=(8, 10, 12), legR=(-8, 8, 12), spine=(-14, 0, 0), chest=(-10, 0, 0), head=(-16, 0, 0), guitar=(0, 0, -50), gloc=(0, 0.25, 0.1)),
        Q(legL=(24, 40, 14), legR=(-16, 20, 14), root=(0, -0.04, -0.08), spine=(24, 0, 0), chest=(10, 0, 0), head=(10, 0, 0), guitar=(0, 0, 30), gloc=(0, -0.1, -0.08),
          extra={'gfire': {'s': 0.6}}),
        Q(legL=(24, 40, 14), legR=(-16, 20, 14), root=(0, -0.04, -0.08), spine=(20, 0, 0), chest=(8, 0, 0), head=(-10, 0, 0), guitar=(0, 0, 20), gloc=(0, -0.08, -0.06),
          extra={'gfire': {'s': 1.3}, 'flamehair': {'s': 1.3}}),
        Q(legL=(12, 20, 12), legR=(-10, 12, 12), root=(0, 0, -0.03), spine=(8, 0, 0), head=(-6, 0, 0), extra={'gfire': {'s': 0.5}})])
    act(rig, 'pain', [Q(legL=(-8, 14, 12), legR=(12, 20, 12), root=(0, 0.05, -0.03), spine=(-14, 0, -8), head=(-24, 0, -12), extra={'flamehair': {'s': 0.8}})])
    death = [
        Q(legL=(-8, 14, 12), legR=(12, 20, 12), root=(0, 0.05, -0.03), spine=(-16, 0, -8), head=(-28, 0, -12)),
        Q(legL=(40, 110, 12), legR=(40, 110, 12), root=(0, 0, -0.3), spine=(-10, 0, 0), head=(-34, 0, 0), armL=(150, 20, 30), armR=(150, 20, 30),
          extra={'gfire': {'s': 1.0}, 'flamehair': {'s': 1.4}}),
        Q(legL=(40, 110, 12), legR=(40, 110, 12), root=(0, 0, -0.3), spine=(-10, 0, 0), head=(-34, 0, 0), armL=(160, 20, 30), armR=(160, 20, 30),
          extra={'gfire': {'s': 1.4}, 'pyre': {'s': 0.6}, 'flamehair': {'s': 1.6}}),
        Q(legL=(40, 110, 12), legR=(40, 110, 12), root=(0, 0, -0.32), roots=(0.9, 0.85, 0.9), armL=(170, 20, 20), armR=(170, 20, 20),
          extra={'pyre': {'s': 1.0}}),
        Q(legL=(40, 110, 12), legR=(40, 110, 12), root=(0, 0, -0.34), roots=(0.75, 0.6, 0.75), armL=(170, 20, 20), armR=(170, 20, 20),
          extra={'pyre': {'s': 1.05}, 'fx': {'s': 0.4}}),
        Q(root=(0, 0, -0.3), roots=(0.5, 0.3, 0.5), extra={'pyre': {'s': 0.8}, 'fx': {'s': 0.8}}),
        Q(roots=0.001, extra={'pyre': {'s': 0.4}, 'fx': {'s': 1.0}}),
        Q(roots=0.001, extra={'pyre': {'s': 0.001}, 'fx': {'s': 1.0}}),
    ]
    act(rig, 'death', death, ik_off=[()] + [('L', 'R')] * 7)
    return rig


# ================================================================== the band: drummer and bassist
def drummer():
    d = dict(H.DIMS, hip=0.42, arm=0.04, limb=0.045, chest=(0.13, 0.085, 0.11), head=0.095)
    skin = K.mat('drummer_skin', '#e8ac7c', rough=0.6)
    m = {'skin': skin, 'shirt': K.mat('tank_black', '#26222c', rough=0.8), 'belly': K.mat('tank_black', '#26222c'),
         'sleeve': skin, 'pants': K.mat('drummer_jeans', '#3a5684', rough=0.9), 'boot': K.mat('drummer_shoes', '#3a3a44')}
    rig, j = H.make_rig(d)
    H.body(rig, j, d, m)
    h = j['head']
    R.attach(K.blobs('hair', [(h + V((0, 0.03, 0.04)), 0.1), (h + V((0.08, 0.04, -0.05)), (0.04, 0.06, 0.09)),
                              (h + V((-0.08, 0.04, -0.05)), (0.04, 0.06, 0.09)), (h + V((0, 0.07, -0.08)), (0.09, 0.05, 0.1))],
                     K.mat('drummer_hair', '#4a2a14', rough=0.9, pattern='noise', color2='#2a170c', scale=40), resolution=0.012), rig, 'head')
    R.attach(K.cyl('headband', h + V((0, 0, 0.04)), 0.101, 0.026, K.mat('headband_red', '#d0302a')), rig, 'head')
    H.face(rig, j, d, spread=0.038, eye_r=0.02, eye_z=0.01, mouth_w=0.035, mouth_h=0.02, mouth_z=-0.05, grin=True, teeth='#ffffff')
    stick = K.mat('stick', '#f0d8a0', rough=0.5)
    for s_ in 'LR':
        w = j['wrist' + s_]
        f = j['fist' + s_]
        R.attach(K.capsule('stick.' + s_, f + V((0, 0.05, 0.02)), f + V((0, -0.2, -0.0)), 0.008, 0.006, stick), rig, 'hand.' + s_)
    seat = extra_bone(rig, 'throne', (0, 0.05, 0), (0, 0.05, 0.1), None)
    R.attach(K.cyl('seat', (0, 0.06, 0.27), 0.13, 0.06, K.mat('throne_seat', '#22222a', rough=0.4), segs=20), rig, seat)
    R.attach(K.cyl('stem', (0, 0.06, 0.13), 0.02, 0.24, K.mat('chrome', '#c8d0dc'), segs=10), rig, seat)
    for k in range(3):
        a_ = math.radians(90 + 120 * k)
        R.attach(K.capsule('leg', (0, 0.06, 0.05), (math.cos(a_) * 0.14, 0.06 + math.sin(a_) * 0.14, 0.0), 0.012, 0.01, K.mat('chrome', '#c8d0dc')), rig, seat)
    char_spec([88, 96], {'play': frames(4)})
    sit = dict(root=(0, 0.02, -0.12), legL=(85, 80, 14), legR=(85, 80, 14))

    def S_(**k):
        b = dict(sit)
        b.update(k)
        return P(**b)
    hi, hiw = (25, 75, 22), (50, 0, 0)    # stick cocked up
    lo, low = (5, 40, 22), (-10, 0, 0)    # stick down on the drum
    def arms(l, r):
        return {'hand.L': {'r': (l, 0, 0)}, 'hand.R': {'r': (r, 0, 0)}}
    act(rig, 'play', [S_(armL=hi, armR=lo, head=(10, 0, 4), chest=(6, 0, 0), extra=arms(hiw[0], low[0])),
                      S_(armL=lo, armR=hi, head=(-4, 0, -2), root=(0, 0.02, -0.115), extra=arms(low[0], hiw[0])),
                      S_(armL=hi, armR=lo, head=(14, 0, -4), chest=(8, 0, 0), legR=(85, 70, 14), extra=arms(hiw[0], low[0])),
                      S_(armL=(15, 55, 30), armR=(15, 55, 30), head=(-8, 0, 0), root=(0, 0.02, -0.115), extra=arms(20, 20))])
    return rig


def bassist():
    d = dict(H.DIMS, hip=0.44, limb=0.04, chest=(0.125, 0.085, 0.11), head=0.095)
    skin = K.mat('bassist_skin', '#c88a5e', rough=0.6)
    tee = K.mat('teal_tee', '#2e9a8a', rough=0.8)
    m = {'skin': skin, 'shirt': tee, 'belly': tee, 'sleeve': tee, 'pants': K.mat('bassist_pants', '#4a4a56', rough=0.8),
         'boot': K.mat('bassist_shoes', '#b02a2a', rough=0.5)}
    bass = K.mat('bass_black', '#1e1e26', rough=0.25)
    gobs, gi = H.guitar('bass', 'bass', bass, at=(-0.03, -0.11, 0.45), ang=24, neck_len=0.5, guard=K.mat('bass_guard', '#7a1a1a'))
    rig, j = H.make_rig(d, {'at': gi['at'], 'dir': gi['dir'], 'handL': gi['fret'], 'handR': gi['pick']})
    H.body(rig, j, d, m)
    for g in gobs:
        R.attach(g, rig, 'guitar')
    h = j['head']
    red = K.mat('beanie_red', '#c02a2a', rough=0.95, pattern='stripes', color2='#a02020', scale=70)
    R.attach(K.ball('beanie', h + V((0, 0.005, 0.045)), (0.102, 0.1, 0.085), red), rig, 'head')
    R.attach(K.cyl('cuff', h + V((0, 0.005, 0.028)), 0.105, 0.04, red, segs=20), rig, 'head')
    R.attach(K.blobs('beard', [(h + V((0, -0.06, -0.06)), (0.075, 0.05, 0.05)), (h + V((0, -0.07, -0.1)), (0.04, 0.03, 0.04))],
                     K.mat('beard', '#3a2210', rough=0.9), resolution=0.01), rig, 'head')
    H.face(rig, j, d, spread=0.036, eye_r=0.019, eye_z=0.01, mouth_w=0.03, mouth_h=0.012, mouth_z=-0.035)
    char_spec([96, 104], {'play': frames(4), 'hide': frames(2)})
    act(rig, 'play', [P(legL=(4, 8, 8), legR=(-4, 6, 8), head=(6, 0, 0)),
                      P(legL=(4, 14, 8), legR=(-4, 12, 8), root=(0, 0, -0.012), head=(16, 0, 4), chest=(4, 0, 0)),
                      P(legL=(4, 8, 8), legR=(-4, 6, 8), head=(6, 0, 0)),
                      P(legL=(4, 14, 8), legR=(-4, 12, 8), root=(0, 0, -0.012), head=(16, 0, -4), chest=(4, 0, 0))])
    # cowering behind the amps: squat, arms over the head, shaking
    cower = dict(legL=(70, 130, 16), legR=(70, 130, 16), root=(0, 0.04, -0.2), spine=(30, 0, 0), chest=(14, 0, 0), head=(30, 0, 0),
                 armL=(150, 110, 10), armR=(150, 110, 10), guitar=(0, 0, 0))
    c2 = dict(cower, root=(0.012, 0.04, -0.205), head=(30, 0, 6))
    act(rig, 'hide', [P(**cower), P(**c2)], ik_off=[('L', 'R'), ('L', 'R')])
    return rig


BUILDERS = {'shredder': shredder, 'grunge': grunge, 'blues': blues, 'windmill': windmill, 'lefty': lefty, 'drummer': drummer,
            'bassist': bassist}


def build(name):
    K.reset()
    PENDING.update({'actions': {}, 'idle0': None, 'spec': {}})
    rig = BUILDERS[name]()
    d = dict(PENDING['spec'])
    d['actions'] = dict(PENDING['actions'])
    sc = bpy.context.scene
    S.set_spec(d)
    spec = S.get_spec(sc)
    spec['frame'] = S.auto_frame(sc, spec)
    S.set_spec(spec)
    R.use_action(rig, 'idle' if bpy.data.actions.get('idle') else 'play')
    sc.frame_set(1)

# Pickups (1 angle, 128 px per unit, seen a little from above). Rendered straight; the joke is what they are.
import math

from mathutils import Vector

from lib import kit as K, scene as S
from . import human as H

V = Vector


def spec(actions=None, pitch=25):
    S.set_spec({'angles': 1, 'pitch': pitch, 'rig': '', 'ppu': 128, 'actions': actions or {'idle': [1]}})


def nachos():
    K.cyl('tray', (0, 0, 0.02), 0.13, 0.04, K.mat('tray', '#d8d0c0', rough=0.6, grime=0.3), r2=0.11, segs=24)
    chip = K.mat('chip', '#e0b040', rough=0.6, bump=0.3, bump_scale=300)
    import random
    rnd = random.Random(3)
    for i in range(14):
        a = rnd.uniform(0, 2 * math.pi)
        r = rnd.uniform(0, 0.09)
        K.slab('chip', [(0, 0.035), (-0.03, -0.02), (0.03, -0.02)], 0.004, chip, plane='XY',
               at=(math.cos(a) * r, math.sin(a) * r, 0.045 + rnd.uniform(0, 0.03)), rot=(rnd.uniform(-30, 30), rnd.uniform(-30, 30), rnd.uniform(0, 360)))
    K.blobs('cheese', [((0.02, 0.0, 0.07), (0.06, 0.05, 0.015)), ((-0.04, 0.02, 0.065), (0.04, 0.03, 0.012))],
            K.mat('cheese', '#f0a020', rough=0.25, coat=0.5), resolution=0.006)
    K.ball('jalapeno', (0.0, -0.03, 0.085), (0.012, 0.012, 0.004), K.mat('jala', '#3a7a2a', rough=0.4))
    spec()


def energy_drink():
    can = K.mat('can', '#20e0ff', rough=0.2, metal=0.8, pattern='hstripes', color2='#141418', scale=20)
    K.cyl('can', (0, 0, 0.1), 0.045, 0.2, can, segs=24)
    K.cyl('lid', (0, 0, 0.202), 0.042, 0.006, K.mat('alu', '#b8bcc4', rough=0.25, metal=1.0), segs=24)
    K.text3d('label', 'AMP', 0.04, (0, -0.046, 0.08), K.mat('canlabel', '#ffd400', rough=0.4), depth=0.0)
    spec(pitch=15)


def picks():
    cols = ['#ff2e88', '#ffd400', '#20e0ff']
    for i, c in enumerate(cols):
        K.slab('pick', [(0, 0.06), (-0.048, 0.02), (-0.032, -0.04), (0, -0.06), (0.032, -0.04), (0.048, 0.02)], 0.008,
               K.mat('pick_' + c, c, rough=0.2, coat=0.7), plane='XY', at=(-0.07 + i * 0.07, 0.02 * i, 0.006 + 0.01 * i), rot=(0, 0, 30 * i - 20))
    spec(pitch=40)


def leather_jacket():
    lth = K.mat('leather', '#1e1a1a', rough=0.35, coat=0.3, bump=0.3, bump_scale=400, grime=0.2)
    K.blobs('jacket', [((0, 0, 0.03), (0.16, 0.12, 0.03)), ((-0.15, 0.0, 0.025), (0.07, 0.05, 0.025)), ((0.15, 0.0, 0.025), (0.07, 0.05, 0.025)),
                       ((0, 0.09, 0.04), (0.08, 0.04, 0.02))], lth, resolution=0.008)
    zip_ = K.mat('zip', '#b8bcc4', rough=0.2, metal=1.0)
    K.box('zip', (0.02, -0.01, 0.062), (0.008, 0.2, 0.004), zip_, rot=(0, 0, 8))
    for x in (-0.08, 0.1):
        K.ball('stud', (x, -0.05, 0.06), 0.008, zip_)
    spec(pitch=45)


def key_pass():
    card = K.mat('pass', '#ffd400', rough=0.4, grime=0.1)
    K.box('card', (0, 0, 0.14), (0.1, 0.006, 0.14), card, bevel=0.006)
    K.text3d('all', 'ALL', 0.028, (0, -0.004, 0.16), K.mat('passtext', '#141214'), depth=0.0)
    K.text3d('acc', 'ACCESS', 0.022, (0, -0.004, 0.125), K.mat('passtext', '#141214'), depth=0.0)
    lan = K.mat('lanyard', '#b44cff', rough=0.7, bump=0.2)
    K.capsule('lan1', (-0.03, 0, 0.21), (-0.07, 0, 0.32), 0.006, material=lan)
    K.capsule('lan2', (0.03, 0, 0.21), (0.07, 0, 0.32), 0.006, material=lan)
    K.capsule('lan3', (-0.07, 0, 0.32), (0.07, 0, 0.32), 0.006, material=lan)
    spec(actions={'idle': [1, 5]}, pitch=5)


def power_encore():
    gold = K.mat('trophy', '#ffd400', rough=0.15, metal=1.0, emit='#ffb000', emit_strength=0.6)
    star = [(0.12 * math.cos(math.pi / 2 + k * math.pi / 5) * (1 if k % 2 == 0 else 0.45),
             0.12 * math.sin(math.pi / 2 + k * math.pi / 5) * (1 if k % 2 == 0 else 0.45)) for k in range(10)]
    st = K.slab('star', star, 0.03, gold, plane='XZ', at=(0, 0, 0.16), bevel=0.008)
    st.rotation_mode = 'XYZ'
    for f in range(4):
        st.rotation_euler = (0, 0, math.radians(f * 22.5))
        st.keyframe_insert('rotation_euler', frame=1 + f * 4)
    spec(actions={'idle': [1, 5, 9, 13]}, pitch=5)


def weapon_twang_gun():
    body = K.mat('banjo_head', '#e8e0d0', rough=0.5, grime=0.2)
    rim = K.mat('banjo_rim', '#b8bcc4', rough=0.2, metal=1.0)
    K.cyl('rim', (-0.12, 0, 0.03), 0.1, 0.04, rim, segs=32)
    K.cyl('head', (-0.12, 0, 0.052), 0.092, 0.004, body, segs=32)
    K.box('neck', (0.1, 0, 0.04), (0.34, 0.03, 0.02), K.mat('neck_wood', '#6e4220', rough=0.5), bevel=0.004)
    K.box('peg', (0.29, 0, 0.04), (0.06, 0.04, 0.02), K.mat('neck_wood', '#6e4220'), bevel=0.004)
    spec(pitch=45)


def weapon_low_end():
    obs, gi = H.guitar('lowend', 'bass', K.mat('bass_body', '#7a1a1a', rough=0.1, coat=1.0, grime=0.1), at=(0, 0, 0.03), ang=0, neck_len=0.5,
                       guard=K.mat('bass_guard', '#141214', coat=0.5))
    for o in obs:
        o.rotation_euler = (math.radians(90), 0, 0)
    spec(pitch=45)


BUILDERS = {'nachos': nachos, 'energy_drink': energy_drink, 'picks': picks, 'leather_jacket': leather_jacket, 'key_pass': key_pass,
            'power_encore': power_encore, 'weapon_twang_gun': weapon_twang_gun, 'weapon_low_end': weapon_low_end}


def build(name):
    import bpy
    K.reset()
    BUILDERS[name]()
    sc = bpy.context.scene
    sc.frame_set(1)
    sp = S.get_spec(sc)
    sp['frame'] = S.auto_frame(sc, sp, margin=1.08)
    S.set_spec(sp)

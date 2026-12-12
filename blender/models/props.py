# Props for The Sticky Floor (1 angle each, 80 px per unit). Same designs as the build-1 pixel art, modelled.
# Things you look down on in the game (tables, stools, the drum kit, the desk) use a camera pitched 12-15 degrees down;
# upright things with lettering use eye level so the pixel lettering stays on whole pixels.
import math

from mathutils import Vector

from lib import kit as K, scene as S

V = Vector
PX = 1 / 128  # one sprite pixel in units (props: 128 px per unit)


def spec(frame=None, actions=None, pitch=12, palette=None, **kw):
    """Render settings; the frame size is measured from the model (frame argument kept for reference only)."""
    d = {'angles': 1, 'pitch': pitch, 'rig': '', 'ppu': 128, 'actions': actions or {'idle': [1]}}
    d.update(kw)
    S.set_spec(d)


def chrome():
    return K.mat('chrome', '#c8ccd4', rough=0.18, metal=1.0, rough_var=0.08)


def black(name='black_tolex', c='#22222a', **kw):
    kw.setdefault('rough', 0.7)
    kw.setdefault('grime', 0.15)
    return K.mat(name, c, **kw)


def centred_text(name, text, z0, px, y, mat, depth=0.01):
    """Lettering `px` sprite pixels per font pixel tall (a 3x5 glyph = 5 px): real font text of the same height."""
    return K.text3d(name, text, size=px * 6.5, at=(0, y, z0), material=mat, depth=depth * 0.3)


# ---------------------------------------------------------------------------------------------- stage
def amp_stack():
    tolex = black(pattern='noise', color2='#1a1a20', scale=60)
    grille = K.mat('grille', '#4a3a2a', rough=0.9, pattern='checker', color2='#2e2418', scale=150, grime=0.2)
    gold = K.mat('amp_gold', '#b89430', rough=0.3, metal=1.0, grime=0.2)
    W, D = 0.54, 0.34
    for i, z in enumerate((0.0, 0.44)):  # two 4x12 cabinets
        K.box('cab%d' % i, (0, 0, z + 0.215), (W, D, 0.43), tolex, bevel=0.02)
        K.box('grille%d' % i, (0, -D / 2 - 0.002, z + 0.215), (W - 0.07, 0.01, 0.36), grille, bevel=0.005)
        for sx in (-1, 1):
            for sz in (-1, 1):
                K.box('corner', (sx * (W / 2 - 0.02), -D / 2 - 0.004, z + 0.215 + sz * 0.195), (0.05, 0.012, 0.05), chrome(), bevel=0.006)
    K.box('head', (0, 0, 0.88 + 0.11), (W, D * 0.9, 0.22), tolex, bevel=0.02)
    K.box('panel', (0, -D * 0.45 - 0.003, 0.88 + 0.15), (W - 0.06, 0.01, 0.07), gold, bevel=0.004)
    for k in range(7):  # knobs
        K.cyl('knob', (-0.2 + k * 0.055, -D * 0.45 - 0.012, 0.88 + 0.15), 0.013, 0.018, black('knob_black', '#101014'), axis='Y', segs=10)
    K.ball('jewel', (0.22, -D * 0.45 - 0.01, 0.88 + 0.06), 0.014, K.emissive('jewel', '#ff3020', 1.2))
    K.box('logoplate', (0, -D * 0.45 - 0.003, 0.88 + 0.055), (0.2, 0.01, 0.09), black('logo_plate', '#101014'))
    K.text3d('logo', 'AMP', 0.05, (0, -D * 0.45 - 0.01, 0.88 + 0.035), gold, depth=0.003)
    K.box('handle', (0, 0, 1.1 + 0.01), (0.16, 0.04, 0.02), black('handle', '#101014'), bevel=0.008)
    spec([48, 96], pitch=0)


def drum_kit():
    shell = K.mat('drum_shell', '#4a2a78', rough=0.15, coat=1.0, metal=0.3, grime=0.1)
    head = K.mat('drum_head', '#e8e2d6', rough=0.6, grime=0.25)
    gold = K.mat('cymbal', '#c8a040', rough=0.3, metal=1.0, grime=0.2)
    # bass drum facing the audience with the club's name
    K.cyl('kick', (0, 0.05, 0.22), 0.22, 0.3, shell, axis='Y', segs=28)
    K.cyl('kickhead', (0, -0.105, 0.22), 0.205, 0.012, head, axis='Y', segs=28)
    K.cyl('kickhoop', (0, -0.1, 0.22), 0.222, 0.02, chrome(), axis='Y', segs=28)
    red = K.mat('kick_logo', '#c81e5a', rough=0.5)
    K.text3d('logo1', 'STICKY', 0.07, (0, -0.112, 0.235), red, depth=0.0)
    K.text3d('logo2', 'FLOOR', 0.07, (0, -0.112, 0.16), red, depth=0.0)
    # toms on the bass drum, floor tom, snare
    for sx in (-1, 1):
        K.cyl('tom', (sx * 0.12, 0.07, 0.5), 0.1, 0.11, shell, rot=(-20, 0, 0), segs=20)
        K.cyl('tomhead', (sx * 0.12, 0.05, 0.555), 0.095, 0.01, head, rot=(-20, 0, 0), segs=20)
    K.cyl('floortom', (0.38, 0.08, 0.23), 0.14, 0.3, shell, segs=24)
    K.cyl('floortomhead', (0.38, 0.08, 0.385), 0.135, 0.012, head, segs=24)
    for k in range(3):
        a = math.radians(90 + 120 * k)
        K.capsule('ftleg', (0.38 + math.cos(a) * 0.14, 0.08 + math.sin(a) * 0.14, 0.2), (0.38 + math.cos(a) * 0.17, 0.08 + math.sin(a) * 0.17, 0.0), 0.008, material=chrome())
    K.cyl('snare', (-0.3, -0.02, 0.42), 0.11, 0.09, K.mat('snare_shell', '#c8d0dc', rough=0.25), segs=24)
    K.cyl('snarehead', (-0.3, -0.02, 0.468), 0.105, 0.01, head, segs=24)
    K.capsule('snarestand', (-0.3, -0.02, 0.37), (-0.3, -0.02, 0.0), 0.01, material=chrome())
    # cymbals: hi-hat left, crash and ride high
    for x, z, r, y in ((-0.48, 0.62, 0.15, 0.0), (-0.32, 0.92, 0.19, 0.12), (0.42, 0.86, 0.2, 0.12)):
        K.cyl('cym', (x, y, z), r, 0.016, gold, r2=r * 0.3, rot=(-28, 0, 0), segs=28)
        K.ball('bell', (x, y, z + 0.012), (0.03, 0.03, 0.015), gold)
        K.capsule('cymstand', (x, y, z - 0.01), (x, y, 0.0), 0.009, material=chrome())
        for k in range(3):
            a = math.radians(90 + 120 * k)
            K.capsule('cleg', (x, y, 0.14), (x + math.cos(a) * 0.1, y + math.sin(a) * 0.1, 0.0), 0.007, material=chrome())
    K.cyl('hat2', (-0.48, 0.0, 0.645), 0.15, 0.016, gold, r2=0.04, rot=(-28, 0, 0), segs=28)
    spec([112, 88], pitch=12, palette=28)


def mic_stand():
    K.capsule('pole', (0, 0, 0.1), (0, 0, 0.78), 0.012, material=black('stand', '#26262e'))
    K.capsule('clip', (0, 0, 0.78), (0, -0.04, 0.82), 0.012, material=black('stand', '#26262e'))
    for k in range(3):
        a = math.radians(90 + 120 * k)
        K.capsule('leg', (0, 0, 0.12), (math.cos(a) * 0.16, math.sin(a) * 0.16, 0.0), 0.01, material=black('stand', '#26262e'))
    K.capsule('mic', (0, -0.04, 0.79), (0, -0.07, 0.86), 0.026, 0.032, K.mat('mic_body', '#34343e', rough=0.3))
    K.ball('grille', (0, -0.075, 0.9), 0.05, K.mat('mic_grille', '#b0b8c4', rough=0.4, pattern='checker', color2='#6a707a', scale=120))
    K.capsule('cable', (0, -0.06, 0.82), (0.05, 0.02, 0.0), 0.006, material=black('cable', '#101014'))
    spec([32, 76], pitch=0)


# ---------------------------------------------------------------------------------------------- bar and floor
def bar_stool():
    K.cyl('seat', (0, 0, 0.42), 0.15, 0.06, K.mat('stool_red', '#d03a3a', rough=0.35), segs=24, bevel=0.02)
    K.capsule('pole', (0, 0, 0.4), (0, 0, 0.04), 0.022, material=chrome())
    K.cyl('ring', (0, 0, 0.17), 0.11, 0.015, chrome(), segs=24, cap=False)
    K.cyl('ringin', (0, 0, 0.17), 0.095, 0.015, chrome(), segs=24, cap=False)
    K.cyl('base', (0, 0, 0.015), 0.14, 0.03, black('stool_base', '#26262e'), segs=24, r2=0.12)
    spec([32, 40], pitch=12)


def table():
    wood = K.mat('table_wood', '#6a4422', rough=0.35, pattern='stripes', color2='#5a381a', scale=30, coat=0.3, grime=0.35)
    K.cyl('top', (0, 0, 0.44), 0.3, 0.04, wood, segs=32, bevel=0.012)
    K.capsule('stem', (0, 0, 0.42), (0, 0, 0.03), 0.03, material=black('table_iron', '#26262e'))
    K.cyl('foot', (0, 0, 0.015), 0.18, 0.03, black('table_iron', '#26262e'), segs=24, r2=0.15)
    beer = K.mat('beer', '#f0b030', rough=0.2)
    K.cyl('glass', (-0.12, 0.0, 0.51), 0.035, 0.1, beer, segs=16)
    K.cyl('foam', (-0.12, 0.0, 0.57), 0.037, 0.025, K.mat('foam', '#fff8e8'), segs=16)
    K.cyl('bottle', (0.13, 0.04, 0.53), 0.025, 0.14, K.mat('bottle_green', '#2a9a3a', rough=0.15), segs=14)
    K.cyl('neck', (0.13, 0.04, 0.63), 0.01, 0.06, K.mat('bottle_green', '#2a9a3a'), r2=0.008, segs=10)
    K.ball('nachos_bowl', (0.0, 0.12, 0.48), (0.08, 0.08, 0.03), K.mat('nachos_chips', '#f0c040', pattern='noise', color2='#d89a20', scale=60))
    spec([56, 48], pitch=14)


def disco_ball():
    tiles = K.mat('mirror_tiles', '#d8dce8', rough=0.08, metal=1.0, pattern='checker', color2='#8a90a0', scale=60)
    ball = K.ball('ball', (0, 0, 0.2), 0.17, tiles, segs=24, rings=14)
    K.capsule('chain', (0, 0, 0.37), (0, 0, 0.5), 0.006, material=chrome())
    glint = K.emissive('glint', '#ffffff', 6.0)
    pts = [(0.06, 0.28), (-0.09, 0.16), (0.1, 0.12), (-0.03, 0.08), (0.12, 0.24), (-0.11, 0.26)]
    ball.rotation_mode = 'XYZ'
    glints = []
    for i, (x, z) in enumerate(pts):
        g = K.slab('glint%d' % i, [(0.0, 0.02), (0.005, 0.005), (0.02, 0.0), (0.005, -0.005), (0.0, -0.02), (-0.005, -0.005),
                                   (-0.02, 0.0), (-0.005, 0.005)], 0.005, glint, plane='XZ', at=(x, -0.2, z))
        glints.append(g)
    # 4 frames: the ball turns a quarter tile per frame, a different pair of glints sparkles in each
    for f in range(4):
        fr = 1 + f * 4
        ball.rotation_euler = (0, 0, math.radians(f * 360 / 40 / 4 * 4))
        ball.keyframe_insert('rotation_euler', frame=fr)
        for i, g in enumerate(glints):
            on = (i % 4 == f) or ((i + 2) % 4 == f)
            g.scale = (1, 1, 1) if on else (0.001, 0.001, 0.001)
            g.keyframe_insert('scale', frame=fr)
    spec([36, 44], {'idle': [1, 5, 9, 13]}, pitch=0)


def toilet():
    white = K.mat('porcelain', '#ece8e0', rough=0.1, coat=0.5, grime=0.35)
    K.cyl('pedestal', (0, 0.02, 0.1), 0.08, 0.2, white, r2=0.1, segs=20)
    K.ball('bowl', (0, -0.03, 0.24), (0.14, 0.17, 0.07), white)
    K.cyl('seat', (0, -0.03, 0.31), 0.14, 0.025, K.mat('seat_teal', '#2e9a8a', rough=0.3), segs=24)
    K.box('tank', (0, 0.13, 0.42), (0.3, 0.12, 0.24), white, bevel=0.03)
    K.box('lid', (0, 0.13, 0.55), (0.32, 0.14, 0.025), white, bevel=0.01)
    K.box('handle', (0.1, 0.06, 0.5), (0.05, 0.015, 0.015), chrome(), bevel=0.004)
    spec([32, 48], pitch=10)


def neon_sign():
    board = K.mat('sign_board', '#141216', rough=0.6, grime=0.2)
    K.box('board', (0, 0.02, 0.2), (0.72, 0.03, 0.42), board, bevel=0.012)
    K.box('rim', (0, 0.035, 0.2), (0.76, 0.02, 0.46), K.mat('sign_rim', '#2a2430', rough=0.3, metal=1.0), bevel=0.01)
    pink = K.emissive('neon_pink', '#ff2e88', 4.0)
    cyan = K.emissive('neon_cyan', '#20e0ff', 4.0)
    off = K.mat('neon_off', '#4a2a3c', rough=0.15, coat=1.0)
    x0 = -0.26
    rock = K.text3d('rock', 'ROCK', 0.2, (x0, -0.002, 0.19), pink, depth=0.0, bevel=0.008, align='LEFT')
    roc = K.text3d('roc', 'ROC', 0.2, (x0, -0.004, 0.19), pink, depth=0.0, bevel=0.008, align='LEFT')
    dark = K.text3d('rock_off', 'ROCK', 0.2, (x0, 0.004, 0.19), off, depth=0.0, bevel=0.007, align='LEFT')
    K.text3d('nroll', 'N ROLL', 0.11, (0, -0.002, 0.04), cyan, depth=0.0, bevel=0.005)
    # frame 2: the K flickers off (the dark tube behind shows through)
    for ob, vis in ((rock, (1, 0)), (roc, (0, 1)), (dark, (0, 1))):
        for f, v in zip((1, 5), vis):
            ob.hide_render = not v
            ob.keyframe_insert('hide_render', frame=f)
    spec(actions={'idle': [1, 5]}, pitch=0)


def speaker():
    cab = black(pattern='noise', color2='#1a1a20', scale=60)
    K.box('cab', (0, 0, 0.3), (0.4, 0.34, 0.6), cab, bevel=0.02)
    cone = K.mat('cone', '#30303a', rough=0.8)
    K.cyl('woofer_ring', (0, -0.17, 0.22), 0.15, 0.02, chrome(), axis='Y', segs=28)
    K.cyl('woofer', (0, -0.165, 0.22), 0.135, 0.02, cone, axis='Y', segs=28, r2=0.05)
    K.ball('dust', (0, -0.18, 0.22), (0.045, 0.02, 0.045), black('dustcap', '#18181e'))
    K.cyl('tweeter', (0, -0.17, 0.48), 0.05, 0.02, chrome(), axis='Y', segs=20)
    K.ball('tw', (0, -0.18, 0.48), (0.03, 0.015, 0.03), cone)
    for sx in (-1, 1):
        for z in (0.02, 0.58):
            K.box('corner', (sx * 0.185, -0.17, z), (0.04, 0.01, 0.04), chrome(), bevel=0.005)
    spec([40, 56], pitch=0)


def crate():
    # a flight case ("road case"): black panels, aluminium edges, ball corners, FRAGILE stencil
    case = black('case_black', '#2a2a32', pattern='noise', color2='#202028', scale=70)
    alu = K.mat('alu', '#aab4c0', rough=0.3)
    K.box('case', (0, 0, 0.2), (0.4, 0.4, 0.4), case, bevel=0.01)
    for z in (0.012, 0.388):
        K.box('edge', (0, -0.2, z), (0.4, 0.02, 0.025), alu, bevel=0.004)
    for sx in (-1, 1):
        K.box('vedge', (sx * 0.195, -0.2, 0.2), (0.025, 0.02, 0.4), alu, bevel=0.004)
        for z in (0.02, 0.38):
            K.ball('ballcorner', (sx * 0.19, -0.19, z), 0.03, chrome())
    K.box('latch', (0, -0.21, 0.3), (0.08, 0.02, 0.04), chrome(), bevel=0.006)
    K.box('handle', (0, -0.21, 0.24), (0.1, 0.02, 0.02), black('handle', '#101014'), bevel=0.006)
    K.text3d('fragile', 'FRAGILE', 0.05, (0, -0.206, 0.05), K.mat('stencil', '#d8d4cc', rough=0.7, grime=0.3), depth=0.0)
    spec([40, 40], pitch=0)


def trash_can():
    metal = K.mat('can_metal', '#6c7480', rough=0.4, metal=1.0, pattern='stripes', color2='#4a525e', scale=40, grime=0.5)
    K.cyl('can', (0, 0, 0.2), 0.16, 0.4, metal, r2=0.18, segs=24)
    for z in (0.08, 0.32):
        K.cyl('rib', (0, 0, z), 0.175, 0.02, K.mat('can_rib', '#9aa4b0'), segs=24)
    lid = K.cyl('lid', (0.03, 0, 0.44), 0.19, 0.03, K.mat('can_lid', '#8a94a0', rough=0.35), r2=0.17, segs=24, rot=(-14, 16, 0))
    K.ball('knob', (0.05, -0.0, 0.47), (0.03, 0.03, 0.02), K.mat('can_lid', '#8a94a0'))
    K.blobs('slime', [((-0.08, -0.12, 0.38), 0.04), ((-0.1, -0.15, 0.3), 0.025), ((-0.11, -0.16, 0.24), 0.018)], K.mat('slime_green', '#6ae04a', rough=0.1), resolution=0.008)
    K.ball('banana', (0.1, -0.08, 0.43), (0.06, 0.02, 0.02), K.mat('banana', '#f8e040'), rot=(0, 20, 0))
    spec([36, 44], pitch=12)


def coat_rack():
    wood = K.mat('rack_wood', '#5e3a1c', rough=0.5)
    K.capsule('pole', (0, 0, 0.05), (0, 0, 1.0), 0.02, material=wood)
    K.ball('top', (0, 0, 1.02), 0.03, wood)
    for k in range(4):
        a = math.radians(45 + 90 * k)
        K.capsule('leg', (0, 0, 0.12), (math.cos(a) * 0.2, math.sin(a) * 0.2, 0.0), 0.014, material=wood)
        K.capsule('hook', (0, 0, 0.94), (math.cos(a) * 0.1, math.sin(a) * 0.1, 0.99), 0.009, material=wood)
    # a denim jacket on one side, a red flannel on the other, a cap on top
    denim = K.mat('rack_denim', '#3e5e94', rough=0.9)
    plaid = K.mat('rack_flannel', '#c03028', rough=0.9, pattern='plaid', color2='#3a1010', scale=16)
    for side, m in ((-1, denim), (1, plaid)):
        K.blobs('coat', [(V((side * 0.11, -0.05, 0.84)), (0.1, 0.05, 0.08)), (V((side * 0.12, -0.05, 0.68)), (0.1, 0.05, 0.16)),
                         (V((side * 0.13, -0.06, 0.52)), (0.09, 0.05, 0.08)), (V((side * 0.2, -0.05, 0.62)), (0.035, 0.035, 0.18))], m, resolution=0.012)
    K.ball('cap', (0, -0.01, 1.04), (0.075, 0.075, 0.045), K.mat('cap_yellow', '#e0b830'))
    K.box('peak', (0, -0.08, 1.02), (0.1, 0.06, 0.012), K.mat('cap_yellow', '#e0b830'), bevel=0.005)
    spec([48, 88], pitch=0)


def mixing_desk():
    body = black('desk_body', '#2a2a34', pattern='noise', color2='#22222a', scale=60)
    K.box('desk', (0, 0.04, 0.2), (0.8, 0.4, 0.4), body, bevel=0.015)
    K.box('surface', (0, 0.02, 0.42), (0.78, 0.36, 0.04), K.mat('desk_top', '#3a3a46', rough=0.5), rot=(-10, 0, 0), bevel=0.008)
    cols = ['#e04040', '#e0b830', '#40c060', '#40a0ff']
    for i in range(14):  # channel strips: knobs and faders
        x = -0.35 + i * 0.054
        for k in range(3):
            K.cyl('knob', (x, 0.1 - k * 0.04, 0.46 + k * 0.007), 0.011, 0.02, K.mat('knob_%d' % (k % 4), cols[(i + k) % 4], rough=0.3), segs=8)
        K.box('fader', (x, -0.07, 0.445 - 0.0), (0.02, 0.03, 0.02), K.mat('fader', '#e8e4f0'), bevel=0.003)
    K.box('screen', (0, 0.18, 0.56), (0.3, 0.03, 0.14), black('screen_frame', '#18181e'), bevel=0.008)
    K.box('screen_glow', (0, 0.164, 0.56), (0.26, 0.01, 0.1), K.emissive('screen_bg', '#0a3014', 1.0))
    for i in range(6):
        h = 0.02 + 0.012 * ((i * 7) % 5)
        K.box('bar', (-0.1 + i * 0.04, 0.158, 0.515 + h / 2), (0.022, 0.01, h), K.emissive('meter', '#60ff60', 1.0))
    spec([72, 64], pitch=35, palette=28)


def van():
    paint = K.mat('van_paint', '#4a3470', rough=0.3, coat=0.5, grime=0.4)
    glass = K.mat('van_glass', '#1a2a4a', rough=0.1)
    L, W = 2.9, 1.2  # the van's long side faces the camera
    K.box('body', (0, 0, 0.95), (L, W, 1.25), paint, bevel=0.12, segments=3)
    K.box('hood', (1.45, 0, 0.62), (0.5, W * 0.98, 0.6), paint, bevel=0.12, segments=3)
    K.box('bumper', (1.7, 0, 0.38), (0.12, W, 0.14), chrome(), bevel=0.04)
    K.box('bumper2', (-1.47, 0, 0.38), (0.1, W, 0.14), chrome(), bevel=0.04)
    for i, x in enumerate((-0.95, -0.25, 0.45)):
        K.box('win', (x, -W / 2 - 0.004, 1.3), (0.56, 0.02, 0.32), glass, bevel=0.02)
    K.box('windshield', (1.2, -W / 2 - 0.004, 1.3), (0.42, 0.02, 0.32), K.mat('van_glass2', '#3a5a94', rough=0.1), bevel=0.02)
    K.box('stripe', (0, -W / 2 - 0.006, 0.66), (L - 0.1, 0.01, 0.07), K.mat('van_stripe', '#e0500c'), bevel=0.0)
    fire = K.mat('van_flames', '#ff8a1e', rough=0.4)
    for i in range(12):  # painted flames licking up from the stripe
        x = -1.3 + i * 0.22
        K.slab('flame', [(-0.07, 0.0), (0.09, 0.0), (0.12, 0.17), (0.02, 0.07)], 0.01, fire, plane='XZ', at=(x, -W / 2 - 0.009, 0.69))
    yellow = K.mat('van_text', '#ffd400', rough=0.35, grime=0.2)
    K.text3d('t1', 'SHRED DEAD', 0.22, (-0.25, -W / 2 - 0.006, 0.93), yellow, depth=0.002)
    K.text3d('t2', 'WORLD TOUR', 0.09, (-0.25, -W / 2 - 0.006, 0.8), K.mat('van_text2', '#ece8e0', rough=0.4, grime=0.2), depth=0.002)
    for x in (-1.0, 1.25):
        K.cyl('tyre', (x, -0.42, 0.3), 0.3, 0.26, black('tyre', '#16161c'), axis='Y', segs=28, bevel=0.03)
        K.cyl('hub', (x, -0.56, 0.3), 0.13, 0.02, K.mat('hubcap', '#8a94a0', rough=0.3), axis='Y', segs=20)
        K.ball('nut', (x, -0.575, 0.3), (0.04, 0.01, 0.04), black('nut', '#34343e'))
    K.box('light', (1.71, -0.4, 0.7), (0.05, 0.2, 0.1), K.emissive('headlight', '#fff070', 1.0))
    K.box('tail', (-1.48, -0.4, 0.75), (0.04, 0.16, 0.12), K.emissive('taillight', '#e83020', 1.0))
    # roof rack with a guitar case and a suitcase
    for x in (-1.2, 0.0, 1.0):
        K.box('rail', (x, 0, 1.62), (0.05, W * 0.9, 0.05), chrome())
    K.box('rackside', (-0.1, -W * 0.45, 1.66), (2.3, 0.04, 0.04), chrome())
    K.box('guitarcase', (-0.6, 0, 1.73), (0.9, 0.35, 0.12), black('case', '#22222a'), bevel=0.04)
    K.box('suitcase', (0.45, 0, 1.77), (0.5, 0.5, 0.2), K.mat('suitcase', '#8a5a2a', rough=0.6), bevel=0.04)
    spec([256, 160], pitch=0, palette=32)


BUILDERS = {'amp_stack': amp_stack, 'drum_kit': drum_kit, 'mic_stand': mic_stand, 'bar_stool': bar_stool, 'table': table,
            'disco_ball': disco_ball, 'toilet': toilet, 'neon_sign': neon_sign, 'speaker': speaker, 'van': van, 'crate': crate,
            'trash_can': trash_can, 'coat_rack': coat_rack, 'mixing_desk': mixing_desk}


def build(name):
    import bpy
    K.reset()
    BUILDERS[name]()
    sc = bpy.context.scene
    sc.frame_set(1)
    spec_ = S.get_spec(sc)
    spec_['frame'] = S.auto_frame(sc, spec_, margin=1.06)
    S.set_spec(spec_)

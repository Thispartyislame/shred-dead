# Builds the first-person view models (instrument + the player's arms) and saves art/blender/vm_<weapon>.blend.
#   python3 blender/viewmodels/build.py [old_faithful|twang_gun|low_end|all] [--force]
#   blender -b --python blender/viewmodels/build.py -- all
# A .blend that Steve changed (sha1 differs from art/.placeholders-view.json) is never overwritten; --force does.
# Then render: python3 blender/viewmodels/render.py all
#
# Scene layout (open the .blend to edit):
#   Camera      = the player's eyes (origin, facing +Y, pitched down). World units are metres.
#   Instrument  = empty at the body centre; local X runs up the neck, local Y toward the bass strings, Z out of the top.
#                 Its location/rotation is keyed per frame (idle, fire, bash, raise).
#   FretArm     = left hand + sleeve, child of Instrument (wrapped round the neck).
#   PickArm     = right hand + sleeve, child of Instrument, keyed for the strum.
#   Strings     = one object per string; their material 'strings' has an animated emission (the strum flash).
#   Timeline markers name the frames that get rendered: idle_0, fire_0.., bash_0.., raise_0..
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector, Matrix, Quaternion
import vmlib as L

WEAPONS = ['old_faithful', 'twang_gun', 'low_end']

# ------------------------------------------------------------------ camera (shared with render.py)
CAM = {
    'pitch': 34.0,       # degrees looking down
    'fov': 84.0,         # horizontal field of view of the reference screen
    'over': 48,          # extra reference pixels rendered on every side (bob/sway margin)
    'w': 1280, 'h': 720,  # reference screen (C9)
}

def setup_camera():
    sc = bpy.context.scene
    cd = bpy.data.cameras.new('Eyes')
    cd.sensor_fit = 'HORIZONTAL'
    W = CAM['w'] + 2 * CAM['over']
    H = CAM['h'] + 2 * CAM['over']
    half = math.atan(math.tan(math.radians(CAM['fov'] / 2)) * W / CAM['w'])
    cd.angle = 2 * half
    cd.clip_start = 0.02
    cam = bpy.data.objects.new('Camera', cd)
    L.link(cam)
    cam.rotation_euler = (math.radians(90 - CAM['pitch']), 0, 0)
    sc.camera = cam
    sc.render.resolution_x = W
    sc.render.resolution_y = H
    sc.render.resolution_percentage = 100
    sc['sd_over'] = CAM['over']
    return cam

def eye_dir(sx, sy, dist):
    """World point at screen pixel (sx, sy) of the 640x360 screen, `dist` metres along the view."""
    cam = bpy.context.scene.camera
    W = CAM['w'] + 2 * CAM['over']
    H = CAM['h'] + 2 * CAM['over']
    t = math.tan(cam.data.angle / 2)
    x = ((sx + CAM['over']) / W * 2 - 1) * t
    y = -((sy + CAM['over']) / H * 2 - 1) * t * H / W
    d = Vector((x, y, -1)).normalized()
    return cam.matrix_world.to_3x3() @ d * dist

# ------------------------------------------------------------------ shared palette
L.KINDS.update({
    'leather': 'leather', 'leather_seam': 'leather', 'glove': 'glove', 'skin': 'skin', 'nail': 'plastic',
    'chrome': 'metal', 'stud': 'metal', 'fret': 'metal', 'strings': 'string', 'bone': 'plastic',
    'of_body': 'lacquer', 'bs_body': 'satin', 'bj_resonator': 'wood', 'bj_head': 'head', 'bj_bridge': 'wood',
    'of_wear': 'wood', 'bs_wear': 'wood',
    'of_neck': 'wood', 'bj_neck': 'wood', 'bs_neck': 'wood', 'of_headstock': 'wood', 'bj_headstock': 'wood',
    'bs_headstock': 'wood', 'of_board': 'rosewood', 'bj_board': 'rosewood', 'bs_board': 'rosewood',
})

def mats():
    return {
        'leather': L.mat('leather', '#141318', 0.42),
        'leather_hi': L.mat('leather_seam', '#22202a', 0.5),
        'glove': L.mat('glove', '#121115', 0.62),
        'skin': L.mat('skin', '#c48a6a', 0.5),
        'nail': L.mat('nail', '#d9b2a0', 0.35),
        'chrome': L.mat('chrome', '#c9ccd2', 0.18, 1.0),
        'stud': L.mat('stud', '#d2d5db', 0.22, 1.0),
        'strings': L.mat('strings', '#b8b4aa', 0.28, 1.0, emit='#20e0ff', emit_strength=0.0),
        'fret': L.mat('fret', '#c0c0bc', 0.25, 1.0),
        'pick': L.mat('pick', '#e8a018', 0.35),
        'bone': L.mat('bone', '#e6dcc0', 0.45),
        'black': L.mat('black_plastic', '#151418', 0.35),
        'cream': L.mat('cream_plastic', '#d8cba4', 0.35),
        'dot': L.mat('inlay', '#e8e2d2', 0.3),
    }

# ------------------------------------------------------------------ neck, strings
def string_y(i, n, x, xb, xn, spread_b, spread_n):
    t = (x - xb) / (xn - xb)
    half = spread_b * (1 - t) + spread_n * t
    return half - 2 * half * i / (n - 1)

def build_neck(P, M, inst):
    """P: dict with xj (neck heel), xn (nut), xb (bridge line), wb, wn (widths), zt (board top), board colour, etc."""
    xj, xn, zt = P['xj'], P['xn'], P['zt']
    wb, wn = P['wb'], P['wn']
    wood = L.mat(P['name'] + '_neck', P['neck_col'], 0.6)
    board = L.mat(P['name'] + '_board', P['board_col'], 0.7)
    out = [(xj, -wb / 2), (xn + 0.004, -wn / 2), (xn + 0.004, wn / 2), (xj, wb / 2)]
    L.slab('neck', out, 0.022, 0.009, wood, inst, z0=zt - 0.006 - 0.021)
    bo = [(xj + 0.01, -wb / 2 + 0.001), (xn, -wn / 2 + 0.001), (xn, wn / 2 - 0.001), (xj + 0.01, wb / 2 - 0.001)]
    L.slab('fretboard', bo, 0.0062, 0.0012, board, inst, z0=zt - 0.006)
    scale = xn - P['xb']
    w_at = lambda x: wb + (wn - wb) * (x - xj) / (xn - xj)
    fx = [xn - scale * (1 - 2 ** (-k / 12)) for k in range(0, P['frets'] + 1)]
    for k, x in enumerate(fx[1:], 1):
        if x < xj + 0.012:
            break
        L.box('fret_%d' % k, (0.0026, w_at(x) - 0.002, 0.0026), M['fret'], inst, loc=(x, 0, zt + 0.0003), r=0.0012)
    for k in (3, 5, 7, 9, 12, 15):
        if k >= len(fx) or fx[k] < xj + 0.02:
            continue
        xm = (fx[k] + fx[k - 1]) / 2
        ys = (-0.011, 0.011) if k == 12 else (0,)
        for y in ys:
            L.slab('dot_%d_%d' % (k, len(ys)), L.circle(0.0042, 12), 0.0008, 0.0, M['dot'], inst, loc=(xm, y, zt + 0.0002), z0=0)
    L.box('nut', (0.006, wn, 0.006), M['bone'], inst, loc=(xn + 0.002, 0, zt), r=0.0015)
    # headstock (usually off the left edge of the screen; kept so bash poses look right)
    hl = P.get('head_len', 0.19)
    hs = L.mat(P['name'] + '_headstock', P.get('head_col', P['neck_col']), 0.5)
    ho = L.chaikin([(xn, -wn / 2), (xn + hl * 0.5, -wn / 2 - 0.006), (xn + hl, -wn / 2 + 0.004), (xn + hl + 0.01, wn / 2 + 0.012),
                    (xn + hl * 0.4, wn / 2 + 0.03), (xn + 0.02, wn / 2 + 0.01), (xn, wn / 2)], 2)
    L.slab('headstock', ho, 0.016, 0.005, hs, inst, z0=zt - 0.024)
    tz = zt - 0.008
    n = P['strings']
    posts = []
    for i in range(n):
        x = xn + 0.03 + (hl - 0.05) * (i / max(1, n - 1))
        posts.append((x, wn / 2 + 0.0 - 0.0))
        L.tube('tuner_post_%d' % i, [(x, wn / 2 - 0.006, tz), (x, wn / 2 - 0.006, tz + 0.016)], 0.0035, M['chrome'], inst)
        L.box('tuner_key_%d' % i, (0.012, 0.016, 0.004), M['chrome'], inst, loc=(x, wn / 2 + 0.020, zt - 0.019), r=0.0019)
        L.tube('tuner_shaft_%d' % i, [(x, wn / 2 - 0.004, zt - 0.019), (x, wn / 2 + 0.013, zt - 0.019)], 0.0022, M['chrome'], inst)
    return fx, w_at, posts

def straight_string(name, p0, p1, r, material, parent):
    """String from p0 to p1 as an object whose local X runs along it, so scale (1, s, s) thickens it (strum blur)."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    o = L.tube(name, [(0, 0, 0), (d.length, 0, 0)], r, material, parent, sides=8, caps=False, up=(0, 1, 0))
    o.location = p0
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Vector((1, 0, 0)).rotation_difference(d.normalized())
    return o

def build_strings(P, M, inst, fx, posts):
    """Vibrating part (bridge to nut) is one object per string; tail and headstock parts are static."""
    n, xb, xn = P['strings'], P['xb'], P['xn']
    zs = P['zt'] + 0.0045
    zb = P.get('z_bridge', zs)
    objs = []
    for i in range(n):
        if P.get('fifth') and i == 0:
            continue  # banjo short string built separately
        yb = string_y(i, n, xb, xb, xn, P['spread_b'], P['spread_n'])
        yn = string_y(i, n, xn, xb, xn, P['spread_b'], P['spread_n'])
        r = P['string_r'][i]
        objs.append(straight_string('string_%d' % i, (xb, yb, zb), (xn, yn, zs + 0.0005), r, M['strings'], inst))
        L.tube('string_head_%d' % i, [(xn, yn, zs + 0.0005), (posts[i][0], P['wn'] / 2 - 0.006, P['zt'] + 0.006)], r, M['fret'], inst,
               sides=6, caps=False)
        if 'x_tail' in P:
            L.tube('string_tail_%d' % i, [(P['x_tail'], yb * 0.6, P['z_tail']), (xb, yb, zb)], r, M['fret'], inst, sides=6, caps=False)
    return objs

# ------------------------------------------------------------------ hands and sleeves
def finger(name, pts, r, M, parent, glove_upto=1):
    """Finger along pts (local coords); the segment up to pts[glove_upto] is gloved, the rest bare skin + nail."""
    pts = [Vector(p) for p in pts]
    if glove_upto > 0:
        L.tube(name + '_glove', pts[:glove_upto + 1], [r * 1.12] * (glove_upto + 1), M['glove'], parent, sides=14)
    L.tube(name, pts[glove_upto:], [r * (1 - 0.15 * k / max(1, len(pts) - glove_upto - 1)) for k in range(len(pts) - glove_upto)],
           M['skin'], parent, sides=14)

def sleeve(name, wrist, elbow, beyond, M, parent, r=0.034, studs=False):
    w, e, b = Vector(wrist), Vector(elbow), Vector(beyond)
    d = (e - w).normalized()
    cuff0 = w - d * 0.004
    L.tube(name + '_cuff', [cuff0, w + d * 0.022], [r * 1.12, r * 1.15], M['leather_hi'], parent, sides=24)
    L.tube(name, [w + d * 0.018, w + (e - w) * 0.5, e, b], [r * 1.05, r * 1.25, r * 1.45, r * 1.6], M['leather'], parent, sides=24, caps=False)
    if studs:
        side = d.cross(Vector((0, 0, 1)))
        if side.length < 0.1:
            side = d.cross(Vector((0, 1, 0)))
        side.normalize()
        up = side.cross(d).normalized()
        for k in range(4):
            t = 0.09 + 0.06 * k
            p = w + (e - w) * t / (e - w).length + up * r * 1.2
            L.sphere(name + '_stud_%d' % k, 0.0065, M['stud'], parent, loc=p, seg=8)

def fret_arm(inst, M, xh, P, chord):
    """Left hand wrapped round the neck at x = xh (guitar local). chord: list of (finger x offset, string index)."""
    arm = L.empty('FretArm', inst)
    wn = P['wb'] + (P['wn'] - P['wb']) * (xh - P['xj']) / (P['xn'] - P['xj'])
    zt = P['zt']
    half = wn / 2
    # palm behind the neck, slightly toward the treble side
    L.sphere('fret_palm', 0.032, M['glove'], arm, loc=(xh - 0.012, -half * 0.55, zt - 0.040), scale=(1.45, 1.25, 0.8), seg=32)
    L.sphere('fret_heel', 0.026, M['glove'], arm, loc=(xh - 0.040, -half * 0.2, zt - 0.050), scale=(1.2, 1.3, 0.9), seg=24)
    n = P['strings']
    for k, (dx, si) in enumerate(chord):
        x = xh + dx
        sy = string_y(si, n, x, P['xb'], P['xn'], P['spread_b'], P['spread_n'])
        r = 0.0078 - 0.0005 * k
        pts = [(x - 0.004, -half - 0.006, zt - 0.030), (x - 0.002, -half - 0.013, zt - 0.010), (x - 0.001, -half - 0.011, zt + 0.006),
               (x, -half - 0.004, zt + 0.016), (x + 0.001, (sy - half) / 2, zt + 0.019), (x + 0.002, sy - 0.003, zt + 0.013),
               (x + 0.002, sy, zt + 0.009)]
        finger('fret_finger_%d' % k, pts, r, M, arm, glove_upto=2)
    # thumb hooks over the bass edge (the edge nearest your face)
    L.tube('fret_thumb_glove', [(xh - 0.030, -half * 0.1, zt - 0.044), (xh - 0.020, half * 0.9, zt - 0.026)], 0.0115, M['glove'], arm)
    finger('fret_thumb', [(xh - 0.020, half * 0.9, zt - 0.026), (xh - 0.013, half + 0.010, zt - 0.006), (xh - 0.008, half + 0.008, zt + 0.012)],
           0.0105, M, arm, glove_upto=0)
    wrist = Vector((xh - 0.060, -half * 0.4, zt - 0.060))
    sleeve('fret_sleeve', wrist, wrist + Vector((-0.10, -0.06, -0.22)), wrist + Vector((-0.30, -0.02, -0.95)), M, arm)
    L.sphere('fret_wrist', 0.03, M['glove'], arm, loc=wrist + Vector((0.012, 0, 0.008)), scale=(1.3, 1.0, 0.9), seg=24)
    return arm

def pick_arm(inst, M, xp, zs, P):
    """Right hand over the strings at x = xp, holding a pick; the forearm lies over the bass-side edge of the body."""
    pivot = Vector((xp, 0.0, zs))
    arm = L.empty('PickArm', inst, loc=pivot)
    o = lambda x, y, z: Vector((x, y, z))  # coordinates relative to the pivot
    L.sphere('pick_fist', 0.030, M['glove'], arm, loc=o(-0.032, 0.026, 0.050), scale=(1.35, 1.25, 0.9), seg=32)
    # curled fingers (knuckles toward +X/-Y, tips tucked under toward the strings)
    for k in range(4):
        y = 0.046 - 0.017 * k
        pts = [o(-0.004, y - 0.004, 0.064), o(0.020, y - 0.008, 0.060), o(0.034, y - 0.012, 0.044), o(0.030, y - 0.014, 0.026),
               o(0.018, y - 0.014, 0.022)]
        finger('pick_finger_%d' % k, pts, 0.0085, M, arm, glove_upto=1)
    L.tube('pick_knuckle_strap', [o(-0.006, 0.058, 0.070), o(-0.008, -0.012, 0.070)], 0.006, M['leather_hi'], arm)
    # thumb pinching the pick
    finger('pick_thumb', [o(-0.030, -0.012, 0.040), o(-0.010, -0.022, 0.030), o(0.006, -0.016, 0.022)], 0.0105, M, arm, glove_upto=1)
    pick = L.slab('pick', [(0.0, 0.0), (0.012, 0.010), (0.0, 0.022), (-0.010, 0.010)], 0.002, 0.0005, M['pick'], arm,
                  loc=o(0.008, -0.030, 0.012), rot=(math.radians(70), 0, math.radians(-10)))
    wrist = o(-0.070, 0.050, 0.058)
    elbow = Vector(P['elbow']) - pivot
    sleeve('pick_sleeve', wrist, elbow, elbow + (elbow - wrist).normalized() * 1.5, M, arm, r=0.031, studs=True)
    L.sphere('pick_wrist', 0.031, M['glove'], arm, loc=wrist + o(0.016, -0.004, 0.0), scale=(1.3, 1.1, 0.9), seg=24)
    return arm

# ------------------------------------------------------------------ instruments
def body_guitar_outline():
    pts = [(-0.24, 0), (-0.228, 0.095), (-0.175, 0.155), (-0.085, 0.162), (-0.005, 0.132), (0.05, 0.140), (0.12, 0.152),
           (0.19, 0.135), (0.207, 0.108), (0.185, 0.082), (0.135, 0.062), (0.122, 0.030), (0.122, -0.030), (0.132, -0.062),
           (0.152, -0.092), (0.155, -0.118), (0.118, -0.142), (0.05, -0.150), (-0.005, -0.142), (-0.085, -0.168),
           (-0.178, -0.160), (-0.228, -0.100)]
    return L.chaikin(pts, 3)

def build_old_faithful(M):
    inst = L.empty('Instrument')
    P = dict(name='of', xj=0.075, xn=0.56, xb=-0.105, wb=0.056, wn=0.043, zt=0.031, frets=21, strings=6,
             spread_b=0.026, spread_n=0.018, neck_col='#a8692e', board_col='#2a1710', head_col='#a8692e',
             string_r=[0.0013, 0.0012, 0.0011, 0.0010, 0.0009, 0.0009], elbow=(-0.22, 0.21, -0.03))
    red = L.mat('of_body', '#9e1219', 0.10)
    L.slab('body', body_guitar_outline(), 0.044, 0.011, red, inst)
    guard = L.mat('of_guard', '#d4c49a', 0.3)
    gp = L.chaikin([(-0.115, 0.055), (-0.06, 0.062), (0.02, 0.055), (0.085, 0.060), (0.11, 0.040), (0.10, -0.045), (0.07, -0.062),
                    (-0.02, -0.070), (-0.10, -0.068), (-0.125, -0.040), (-0.13, 0.02)], 3)
    L.slab('pickguard', gp, 0.0028, 0.0008, guard, inst, z0=0.022)
    # battered: bare wood worn through on the top edge where the arm rubs, chips on the horns, stickers
    wood = L.mat('of_wear', '#b98a55', 0.7)
    L.slab('wear_arm', L.chaikin([(-0.205, 0.07), (-0.16, 0.135), (-0.09, 0.15), (-0.06, 0.13), (-0.12, 0.118), (-0.18, 0.09)], 2),
           0.0008, 0.0, wood, inst, z0=0.0222)
    L.slab('wear_horn', L.chaikin([(0.16, 0.13), (0.195, 0.122), (0.19, 0.10), (0.17, 0.112)], 2), 0.0008, 0.0, wood, inst, z0=0.0222)
    L.slab('wear_edge', L.chaikin([(-0.23, -0.05), (-0.235, 0.02), (-0.22, 0.04), (-0.215, -0.02)], 2), 0.0008, 0.0, wood, inst, z0=0.0222)
    star = []
    for k in range(10):
        a = math.pi / 2 + k * math.pi / 5
        rr = 0.022 if k % 2 == 0 else 0.010
        star.append((0.135 + rr * math.cos(a), -0.105 + rr * math.sin(a)))
    L.slab('sticker_star', star, 0.0008, 0.0, L.mat('sticker_yellow', '#e8bf10', 0.4), inst, z0=0.0222)
    L.slab('sticker_smile', L.circle(0.014, 20, -0.150, -0.105), 0.0008, 0.0, L.mat('sticker_green', '#5fe06a', 0.5), inst, z0=0.0222)
    for i, (x, sl) in enumerate(((0.045, 0.0), (-0.012, 0.0), (-0.072, 0.12))):
        pu = L.slab('pickup_%d' % i, L.rrect(0.018, 0.070, 0.008, 3), 0.008, 0.0025, M['black'], inst, loc=(x, 0, 0.0245),
                    rot=(0, 0, sl), z0=0)
        for j in range(6):
            y = 0.026 - 0.0104 * j
            L.slab('pole_%d_%d' % (i, j), L.circle(0.0022, 8, x - math.sin(sl) * y * 0 + y * math.sin(-sl) * 0, y), 0.0006, 0.0,
                   M['chrome'], inst, loc=(0, 0, 0.0325), z0=0)
    L.box('bridge', (0.036, 0.074, 0.006), M['chrome'], inst, loc=(-0.112, 0, 0.0252), r=0.002)
    for j in range(6):
        y = string_y(j, 6, -0.105, -0.105, 0.56, 0.026, 0.018)
        L.box('saddle_%d' % j, (0.012, 0.009, 0.007), M['chrome'], inst, loc=(-0.105 + 0.002 * (j % 2), y, 0.031), r=0.0015)
    for i, (x, y) in enumerate(((-0.095, -0.098), (-0.135, -0.090), (-0.165, -0.065))):
        L.slab('knob_%d' % i, L.circle(0.0105, 16, x, y), 0.012, 0.003, M['cream'], inst, z0=0.0245)
    L.tube('switch', [(-0.04, -0.11, 0.025), (-0.034, -0.118, 0.045)], 0.003, M['chrome'], inst)
    L.sphere('switch_tip', 0.0055, M['cream'], inst, loc=(-0.034, -0.118, 0.046), seg=10)
    L.sphere('strap_button', 0.007, M['chrome'], inst, loc=(0.205, 0.11, 0.0), seg=10)
    fx, w_at, posts = build_neck(P, M, inst)
    strings = build_strings(P, M, inst, fx, posts)
    fret = fret_arm(inst, M, fx[3] + 0.006, P, [(0.0, 4), (0.024, 2), (0.046, 3), (0.066, 1)])
    pick = pick_arm(inst, M, -0.070, P['zt'] + 0.0045, P)
    return inst, P, strings, pick, fret

def build_twang_gun(M):
    inst = L.empty('Instrument')
    P = dict(name='bj', xj=0.115, xn=0.62, xb=-0.045, wb=0.050, wn=0.036, zt=0.040, frets=22, strings=5,
             spread_b=0.020, spread_n=0.015, neck_col='#7a4220', board_col='#2a1610', head_col='#7a4220',
             string_r=[0.0009, 0.0012, 0.0011, 0.0010, 0.0009], elbow=(-0.22, 0.21, -0.03),
             fifth=True, x_tail=-0.125, z_tail=0.036, z_bridge=0.050)
    R = 0.150
    res = L.mat('bj_resonator', '#8a4518', 0.45)
    L.slab('resonator', L.circle(R + 0.010, 64), 0.050, 0.016, res, inst, z0=-0.040)
    L.slab('resonator_inlay', L.circle(R + 0.006, 64), 0.003, 0.001, L.mat('bj_inlay', '#e9c46a', 0.4), inst, z0=-0.002)
    L.slab('flange', L.circle(R + 0.004, 64), 0.014, 0.005, M['chrome'], inst, z0=0.010)
    head = L.mat('bj_head', '#ddd3bb', 0.6)
    hoop = [((R - 0.006) * math.cos(math.radians(a)), (R - 0.006) * math.sin(math.radians(a)), 0.0352) for a in range(0, 368, 8)]
    L.tube('tension_hoop', hoop, 0.0048, M['chrome'], inst, sides=8)
    L.slab('drum_head', L.circle(R - 0.010, 64), 0.006, 0.0015, head, inst, z0=0.030)
    # goofy head logo: a yellow lightning bolt in a red ring
    ring_o = L.circle(0.046, 40, 0.060, 0.0)
    L.slab('head_ring', ring_o, 0.0004, 0.0, L.mat('bj_logo', '#d23c3c', 0.6), inst, z0=0.0360)
    L.slab('head_ring_in', L.circle(0.037, 40, 0.060, 0.0), 0.0004, 0.0, head, inst, z0=0.0364)
    bolt = [(0.088, 0.012), (0.062, 0.006), (0.070, 0.024), (0.032, -0.010), (0.058, -0.004), (0.050, -0.026)]
    bolt = [(0.088, -0.010), (0.060, -0.004), (0.074, -0.028), (0.032, 0.012), (0.058, 0.006), (0.046, 0.028)]
    L.slab('head_bolt', bolt, 0.0004, 0.0, L.mat('bj_bolt', '#ffd23a', 0.5), inst, z0=0.0368)
    for k in range(24):
        a = 2 * math.pi * (k + 0.5) / 24
        c, s = math.cos(a), math.sin(a)
        L.tube('hook_%d' % k, [((R - 0.007) * c, (R - 0.007) * s, 0.037), ((R + 0.003) * c, (R + 0.003) * s, 0.032),
                               ((R + 0.005) * c, (R + 0.005) * s, 0.018)], 0.0024, M['chrome'], inst, sides=6)
        L.box('hook_nut_%d' % k, (0.008, 0.008, 0.006), M['chrome'], inst, loc=((R + 0.006) * c, (R + 0.006) * s, 0.016),
              rot=(0, 0, a), r=0.0015)
    # armrest along the bass-side lower rim, where the right forearm rests
    arc = [((R + 0.004) * math.cos(math.radians(a)), (R + 0.004) * math.sin(math.radians(a)), 0.044) for a in range(95, 205, 10)]
    L.tube('armrest', arc, 0.006, M['chrome'], inst, sides=8)
    # bridge and tailpiece
    L.box('bj_bridge', (0.008, 0.060, 0.012), L.mat('bj_bridge', '#d9b07a', 0.6), inst, loc=(-0.045, 0, 0.036), r=0.002)
    L.slab('tailpiece', [(-0.155, -0.012), (-0.100, -0.024), (-0.100, 0.024), (-0.155, 0.012)], 0.004, 0.0015, M['chrome'], inst,
           z0=0.034)
    fx, w_at, posts = build_neck(P, M, inst)
    strings = build_strings(P, M, inst, fx, posts)
    # 5th string: short drone string from the tailpiece to a peg at the 5th fret on the bass side of the neck
    x5 = fx[5]
    y5 = w_at(x5) / 2
    yb = string_y(0, 5, P['xb'], P['xb'], P['xn'], P['spread_b'], P['spread_n'])
    s5 = straight_string('string_5th', (P['xb'], yb, 0.050), (x5, y5 - 0.003, P['zt'] + 0.0045), P['string_r'][0], M['strings'], inst)
    L.tube('string_tail_5th', [(P['x_tail'], yb * 0.6, P['z_tail']), (P['xb'], yb, 0.050)], P['string_r'][0], M['fret'], inst, sides=6,
           caps=False)
    strings.insert(0, s5)
    L.tube('fifth_peg_post', [(x5, y5 - 0.002, P['zt'] + 0.003), (x5, y5 + 0.010, P['zt'] - 0.004)], 0.003, M['chrome'], inst)
    L.box('fifth_peg_key', (0.010, 0.020, 0.006), M['bone'], inst, loc=(x5, y5 + 0.020, P['zt'] - 0.010), r=0.002)
    fret = fret_arm(inst, M, fx[2] + 0.004, P, [(0.0, 3), (0.022, 1), (0.044, 2)])
    pick = pick_arm(inst, M, -0.090, P['zt'] + 0.0045, P)
    return inst, P, strings, pick, fret

def build_low_end(M):
    inst = L.empty('Instrument')
    P = dict(name='bs', xj=0.105, xn=0.80, xb=-0.135, wb=0.064, wn=0.046, zt=0.033, frets=20, strings=4,
             spread_b=0.029, spread_n=0.019, neck_col='#a8642a', board_col='#2a1610', head_col='#a8642a',
             string_r=[0.0024, 0.0021, 0.0018, 0.0016], elbow=(-0.24, 0.22, -0.03), head_len=0.21)
    body = L.mat('bs_body', '#3d2470', 0.38)
    pts = [(-0.27, 0), (-0.258, 0.105), (-0.20, 0.172), (-0.10, 0.178), (-0.02, 0.146), (0.04, 0.152), (0.13, 0.170), (0.215, 0.150),
           (0.232, 0.118), (0.205, 0.090), (0.150, 0.070), (0.150, 0.034), (0.150, -0.034), (0.158, -0.070), (0.180, -0.100),
           (0.178, -0.130), (0.130, -0.156), (0.05, -0.160), (-0.02, -0.150), (-0.10, -0.180), (-0.205, -0.175), (-0.258, -0.110)]
    L.slab('body', L.chaikin(pts, 3), 0.046, 0.012, body, inst)
    guard = L.mat('bs_guard', '#1c1a22', 0.35)
    gp = L.chaikin([(-0.06, 0.12), (0.03, 0.105), (0.11, 0.12), (0.15, 0.09), (0.148, 0.036), (0.10, 0.036), (0.10, -0.04), (0.13, -0.075),
                    (0.11, -0.115), (0.02, -0.125), (-0.06, -0.14), (-0.075, -0.06), (-0.05, -0.0), (-0.075, 0.06)], 3)
    L.slab('pickguard', gp, 0.0028, 0.0008, guard, inst, z0=0.023)
    # split pickup and thumb rest
    L.slab('pickup_a', L.rrect(0.022, 0.036, 0.006, 3), 0.009, 0.003, M['black'], inst, loc=(0.000, 0.019, 0.0255), z0=0)
    L.slab('pickup_b', L.rrect(0.022, 0.036, 0.006, 3), 0.009, 0.003, M['black'], inst, loc=(-0.018, -0.019, 0.0255), z0=0)
    L.box('thumb_rest', (0.016, 0.075, 0.010), M['black'], inst, loc=(0.045, -0.055, 0.0255), r=0.004)
    L.box('bridge', (0.050, 0.082, 0.008), M['chrome'], inst, loc=(-0.15, 0, 0.0252), r=0.002)
    for j in range(4):
        y = string_y(j, 4, -0.135, -0.135, 0.80, 0.029, 0.019)
        L.box('saddle_%d' % j, (0.016, 0.014, 0.008), M['chrome'], inst, loc=(-0.140, y, 0.031), r=0.002)
    for i, (x, y) in enumerate(((-0.13, -0.110), (-0.175, -0.095))):
        L.slab('knob_%d' % i, L.circle(0.012, 16, x, y), 0.014, 0.003, M['black'], inst, z0=0.0245)
        L.slab('knob_top_%d' % i, L.circle(0.006, 12, x, y), 0.001, 0.0, M['chrome'], inst, z0=0.0385)
    L.slab('sticker_skull', L.circle(0.018, 20, 0.105, -0.118), 0.0008, 0.0, L.mat('sticker_white', '#f7f7f0', 0.5), inst, z0=0.0262)
    for (dx, dy) in ((-0.006, 0.004), (0.006, 0.004)):
        L.slab('skull_eye_%d' % (dx > 0), L.circle(0.0045, 10, 0.105 + dx, -0.118 + dy), 0.0006, 0.0, M['black'], inst, z0=0.0271)
    L.slab('wear_arm', L.chaikin([(-0.235, 0.07), (-0.19, 0.150), (-0.12, 0.165), (-0.09, 0.15), (-0.15, 0.135), (-0.21, 0.10)], 2),
           0.0008, 0.0, L.mat('bs_wear', '#d8c0a0', 0.8), inst, z0=0.0232)
    fx, w_at, posts = build_neck(P, M, inst)
    strings = build_strings(P, M, inst, fx, posts)
    fret = fret_arm(inst, M, fx[3] + 0.008, P, [(0.0, 1), (0.030, 2), (0.058, 3)])
    pick = pick_arm(inst, M, -0.035, P['zt'] + 0.0045, P)
    return inst, P, strings, pick, fret

BUILDERS = {'old_faithful': build_old_faithful, 'twang_gun': build_twang_gun, 'low_end': build_low_end}

# ------------------------------------------------------------------ poses
# A pose places the instrument body centre at a world point with the neck along `neck` and the top facing `top`.
# Rest pose: hanging on the strap at the waist, right of centre, neck pointing left and slightly down (it stays below
# y ~540 of 720 so close enemies stay visible); top tilted up toward your eyes.
POSES = {
    'old_faithful': dict(c=(0.30, 0.36, -0.46), neck=(-1.0, 0.12, -0.08), top=(-0.15, -0.5, 1.0)),
    'twang_gun':    dict(c=(0.30, 0.36, -0.46), neck=(-1.0, 0.12, -0.08), top=(-0.15, -0.5, 1.0)),
    'low_end':      dict(c=(0.32, 0.38, -0.48), neck=(-1.0, 0.12, -0.08), top=(-0.15, -0.5, 1.0)),
}

def pose_matrix(c, neck, top):
    return L.basis(neck, top, c)

def rotate_about(m, axis, deg, pivot):
    R = Matrix.Rotation(math.radians(deg), 4, Vector(axis))
    T = Matrix.Translation(Vector(pivot))
    return T @ R @ T.inverted() @ m

# Every pose is pushed this many times further from the eyes along its own line of sight: same place on screen,
# 1/DIST the size (raise it to make the instruments smaller, lower it to make them bigger).
DIST = 1.65

def key_matrix(obj, frame, m):
    obj.rotation_mode = 'QUATERNION'
    m = m.copy()
    m.translation = m.translation * DIST
    obj.matrix_world = m
    obj.keyframe_insert('location', frame=frame)
    obj.keyframe_insert('rotation_quaternion', frame=frame)

def animate(weapon, inst, P, strings, pick, fret, M):
    """Key poses on the timeline; the rendered frames are the timeline markers, several of them between keys so the
    motion is smooth (Blender interpolates). Edit poses in Blender and re-render; markers can be moved or added
    (names <state>_<n>, numbered from 0)."""
    sc = bpy.context.scene
    ps = POSES[weapon]
    rest = pose_matrix(Vector(ps['c']), Vector(ps['neck']), Vector(ps['top']))
    chest = Vector((0.0, 0.08, -0.40))
    pick_parts = [pick] + list(pick.children_recursive)
    pick['rest'] = list(pick.location)

    def key(fr, m, pick_off=(0, 0, 0), pick_rot=0.0, glow=0.0, thick=1.0, hide_pick=False):
        key_matrix(inst, fr, m)
        pick.rotation_mode = 'XYZ'
        L.key(pick, fr, loc=Vector(pick['rest']) + Vector(pick_off), rot=(pick_rot, 0, 0))
        L.key_emit(M['strings'], fr, glow)
        for st in strings:
            L.key(st, fr, scale=(1, thick, thick))
        for o in pick_parts:  # the picking arm lets go during the big swing
            o.hide_render = hide_pick
            o.keyframe_insert('hide_render', frame=fr)

    def marks(state, frames):
        for i, fr in enumerate(frames):
            sc.timeline_markers.new('%s_%d' % (state, i), frame=fr)

    t = lambda m, d: Matrix.Translation(Vector(d)) @ m
    breathe = rotate_about(t(rest, (0, 0, -0.006)), (0, 1, 0), 0.6, chest)
    # idle: breathing loop (1 -> 5 is a full cycle)
    key(1, rest); key(3, breathe); key(5, rest)
    marks('idle', [1])  # the HUD adds the breathing bob
    # fire: strum. The pick sweeps from the bass strings across to the treble side, the strings flash and blur,
    # small recoil, back to rest
    key(10, rest)
    key(11, rotate_about(t(rest, (0, -0.004, 0.004)), (0, 1, 0), -0.8, chest), pick_off=(0.004, 0.030, 0.012),
        pick_rot=math.radians(8), glow=3.0, thick=1.6)
    key(13, rotate_about(t(rest, (0.004, -0.022, -0.012)), (0, 1, 0), 1.5, chest), pick_off=(0.0, -0.008, -0.004),
        pick_rot=math.radians(-6), glow=9.0, thick=2.4)
    key(15, rotate_about(t(rest, (0.003, -0.014, -0.008)), (0, 1, 0), 1.0, chest), pick_off=(-0.004, -0.045, 0.004),
        pick_rot=math.radians(-14), glow=5.0, thick=1.9)
    key(17, t(rest, (0.0, -0.005, -0.003)), pick_off=(0.0, -0.022, 0.012), pick_rot=math.radians(-6), glow=1.5, thick=1.3)
    key(19, rest)
    marks('fire', [11, 12, 13, 17])
    # bash: pull back, swing the body up and forward at the screen like a club, then return
    wind = rotate_about(rotate_about(t(rest, (0.06, -0.05, -0.05)), (0, 1, 0), 12, chest), (1, 0, 0), -8, chest)
    up = pose_matrix(Vector((0.10, 0.34, -0.22)), Vector((-0.55, -0.55, -0.62)), Vector((0.1, -0.75, 0.6)))
    hit = pose_matrix(Vector((0.02, 0.42, -0.10)), Vector((-0.35, -0.62, -0.70)), Vector((0.05, -0.8, 0.55)))
    back = pose_matrix(Vector((0.08, 0.36, -0.26)), Vector((-0.7, -0.2, -0.3)), Vector((0.05, 0.2, 0.95)))
    key(21, rest); key(23, wind); key(25, up, hide_pick=True); key(27, hit, hide_pick=True); key(29, back, hide_pick=True)
    key(31, rotate_about(t(rest, (0.02, 0.0, -0.03)), (0, 1, 0), 5, chest)); key(33, rest)
    marks('bash', [23, 25, 27, 29, 31])
    # raise: comes up from below (raise_0 lowest; the last raise frame is the idle pose)
    key(41, rotate_about(t(rest, (0.04, -0.02, -0.10)), (0, 1, 0), 14, chest))
    key(43, rotate_about(t(rest, (0.02, -0.01, -0.045)), (0, 1, 0), 6, chest))
    key(45, rest)
    marks('raise', [41, 43, 45])
    sc.frame_start = 1
    sc.frame_end = 45

def build(weapon, force=False):
    prot = L.load_protect()
    path = os.path.join(L.ART, 'blender', 'vm_%s.blend' % weapon)
    if not force and not L.may_write(path, prot):
        print('keep %s (changed by hand; --force to rebuild)' % L.rel(path))
        return False
    L.reset()
    sc = bpy.context.scene
    sc.name = weapon
    setup_camera()
    M = mats()
    inst, P, strings, pick, fret = BUILDERS[weapon](M)
    animate(weapon, inst, P, strings, pick, fret, M)
    sc.frame_set(1)
    sc['sd_weapon'] = weapon
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0  # no .blend1 backups
    bpy.ops.wm.save_as_mainfile(filepath=path, compress=True)
    L.record(path, prot)
    L.save_protect(prot)
    print('wrote %s' % L.rel(path))
    return True

def main(argv):
    force = '--force' in argv
    names = [a for a in argv if not a.startswith('-')] or ['all']
    todo = WEAPONS if 'all' in names else names
    for w in todo:
        build(w, force)

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    main(argv)

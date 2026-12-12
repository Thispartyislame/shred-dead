# Wall/floor/ceiling textures for The Sticky Floor, 256x256 per unit (art/textures/<name>.png), rendered from small
# Blender scenes: procedural PBR materials, real geometry and real text, seen straight from above by an orthographic
# camera. Output is albedo x ambient occlusion (+ emission for neon), like the sprites. Tiling textures are made
# seamless by rendering a margin and cross-fading it into the opposite edge.
#   python3 blender/textures.py [name ...]        (all when no name)
#   blender -b --python blender/textures.py -- [name ...]
# Never overwrites a texture Steve changed (art/.placeholders.json). The _n/_r maps come from tools/texture-normals.js.
# Art bible: grimy, desaturated club; saturated colour only in neon, stage and signage.
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
import numpy as np  # noqa: E402

from lib import cli, imgio, kit as K, post, protect, scene as S  # noqa: E402

SIZE = 256
MARGIN = 0.125  # extra border rendered around tiling textures for the seam cross-fade


def mat(*a, **k):
    return K.mat(*a, **k)


def plane(name, x0, y0, x1, y1, material, z=0.0):
    """Rectangle in the texture plane (x right, y up; the texture is [0,1] x [0,1])."""
    return K.box(name, ((x0 + x1) / 2, (y0 + y1) / 2, z - 0.005), (x1 - x0, y1 - y0, 0.01), material)


def ground(material, tile=True):
    m = MARGIN + 0.1 if tile else 0.2
    return plane('ground', -m, -m, 1 + m, 1 + m, material, z=0)


def text(t, size, x, y, material, align='CENTER', z=0.004, rot=0.0, bevel=0.0):
    return K.text3d('t_' + t[:6], t, size, (x, y, z), material, depth=0.0, bevel=bevel, align=align, rot=(0, 0, rot))


def brick_mat(name, c1, c2, mortar, rows=8, cols=4, grime=0.4, rough=0.85):
    """Brick wall material: `rows` courses per unit, `cols` bricks per course (both integers: tiles exactly)."""
    m = mat(name, c1, rough=rough, grime=grime)
    nt = m.node_tree
    b = nt.nodes.new('ShaderNodeTexBrick')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    nt.links.new(tc.outputs['Object'], b.inputs['Vector'])
    b.inputs['Scale'].default_value = 1.0
    b.inputs['Brick Width'].default_value = 1.0 / cols
    b.inputs['Row Height'].default_value = 1.0 / rows
    b.inputs['Mortar Size'].default_value = 0.008
    b.inputs['Color1'].default_value = K.hexrgb(c1)
    b.inputs['Color2'].default_value = K.hexrgb(c2)
    b.inputs['Mortar'].default_value = K.hexrgb(mortar)
    b.offset = 0.5
    bsdf = nt.nodes.get('Principled BSDF')
    nz = nt.nodes.new('ShaderNodeTexNoise')
    nz.inputs['Scale'].default_value = 30
    nz.inputs['Detail'].default_value = 8
    nt.links.new(tc.outputs['Object'], nz.inputs['Vector'])
    mix = nt.nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    mix.blend_type = 'MULTIPLY'
    mix.inputs['Factor'].default_value = 0.5
    nt.links.new(b.outputs['Color'], mix.inputs['A'])
    nt.links.new(nz.outputs['Color'], mix.inputs['B'])
    # keep any grime multiply already wired: put the brick colour in front of it
    if bsdf.inputs['Base Color'].is_linked:
        gm = bsdf.inputs['Base Color'].links[0].from_node
        nt.links.new(mix.outputs['Result'], gm.inputs['A'])
    else:
        nt.links.new(mix.outputs['Result'], bsdf.inputs['Base Color'])
    return m


# ------------------------------------------------------------------------------------------------ the textures
def t_brick_black():
    ground(brick_mat('bb', '#2a2628', '#1e1b1d', '#121012', rows=8, cols=4, grime=0.45))


def t_alley_brick():
    ground(brick_mat('ab', '#5a3428', '#4a2a22', '#3a3632', rows=8, cols=4, grime=0.55))


def t_cinder_block():
    ground(brick_mat('cb', '#5c5a56', '#52504c', '#3e3c3a', rows=4, cols=2, grime=0.45))


def t_concrete():
    ground(mat('conc', '#5a5854', rough=0.9, pattern='noise', color2='#4a4844', scale=6, grime=0.5))


def t_asphalt():
    ground(mat('asph', '#2e2d2c', rough=0.95, pattern='dots', color2='#4a4846', scale=60, grime=0.4))


def t_ceiling_black():
    ground(mat('cblack', '#141315', rough=0.95, pattern='noise', color2='#1c1a1d', scale=12, grime=0.3))


def t_ceiling_tiles():
    ground(mat('cgrid', '#2a2a2c', rough=0.5, metal=1.0))
    tile = mat('ctile', '#8a8780', rough=0.95, pattern='dots', color2='#6e6a62', scale=90, grime=0.55)
    for i in range(2):
        for j in range(2):
            plane('ct', i * 0.5 + 0.012, j * 0.5 + 0.012, i * 0.5 + 0.488, j * 0.5 + 0.488, tile, z=0.003)
    K.ball('stain', (0.3, 0.68, 0.006), (0.09, 0.07, 0.001), mat('stain', '#5a4a30', rough=0.9))


def t_checker_floor():
    ground(mat('chk', '#d0ccc4', rough=0.25, pattern='checker', color2='#141314', scale=4.0, grime=0.3, coat=0.3))


def t_carpet_sticky():
    ground(mat('carp', '#26182e', rough=1.0, pattern='noise', color2='#1c1222', scale=40, bump=0.3, bump_scale=600, grime=0.5))
    rng = np.random.default_rng(4)
    cols = ['#7a2a5a', '#2a6a7a', '#8a7a2a']
    for k in range(14):
        x, y = rng.uniform(0.05, 0.95, 2)
        c = cols[k % 3]
        if k % 2:
            K.slab('tri', [(0, 0.035), (-0.03, -0.02), (0.03, -0.02)], 0.002, mat('cp%d' % (k % 3), c, rough=1.0, grime=0.4), plane='XY', at=(x, y, 0.002), rot=(0, 0, rng.uniform(0, 360)))
        else:
            K.capsule('sq', (x - 0.03, y, 0.002), (x + 0.03, y + 0.01, 0.002), 0.006, material=mat('cp%d' % (k % 3), c))


def t_bar_wood():
    wood = mat('bwood', '#4a2e1a', rough=0.45, pattern='stripes', color2='#3a2414', scale=40, coat=0.3, grime=0.45)
    ground(wood, tile=False)
    for i in range(4):
        plane('gap', i * 0.25 - 0.004, -0.1, i * 0.25 + 0.004, 1.1, mat('gap', '#140c08'), z=0.003)


def t_bar_top():
    ground(mat('btop', '#3a2214', rough=0.2, pattern='stripes', color2='#2a180e', scale=24, coat=1.0, grime=0.35))
    ring = mat('ring', '#1e120a', rough=0.3)
    for x, y, r in ((0.3, 0.6, 0.07), (0.72, 0.3, 0.05), (0.62, 0.78, 0.06)):
        K.cyl('ring', (x, y, 0.002), r, 0.002, ring, cap=True)
        K.cyl('ringin', (x, y, 0.003), r * 0.85, 0.002, mat('btop2', '#3a2214', rough=0.2, coat=1.0))


def t_bar_mirror():
    ground(mat('mirr', '#1a2028', rough=0.05, metal=1.0, grime=0.25), tile=False)
    shelf = mat('shelf', '#3a2a1a', rough=0.5, grime=0.3)
    cols = ['#3a6a3a', '#6a3020', '#8a7a40', '#2a3a6a', '#d8d0c0', '#5a2a4a']
    rng = np.random.default_rng(9)
    for row, y in enumerate((0.05, 0.55)):
        plane('shelf', -0.1, y - 0.03, 1.1, y, shelf, z=0.004)
        x = 0.02
        while x < 0.98:
            w = rng.uniform(0.035, 0.06)
            hgt = rng.uniform(0.2, 0.34)
            c = cols[rng.integers(len(cols))]
            bm = mat('bot_' + c, c, rough=0.08, coat=1.0)
            plane('b', x, y, x + w, y + hgt * 0.7, bm, z=0.006)
            plane('bn', x + w * 0.35, y + hgt * 0.7, x + w * 0.65, y + hgt, bm, z=0.006)
            x += w + rng.uniform(0.008, 0.02)
    for k in range(3):  # streaks on the glass
        K.capsule('streak', (0.1 + k * 0.3, 0.9, 0.01), (0.3 + k * 0.3, 0.1, 0.01), 0.004, material=mat('streak', '#5a6470', rough=0.3))


def t_poster_wall():
    ground(brick_mat('pwb', '#242022', '#1c191b', '#121012', grime=0.5), tile=False)
    rng = np.random.default_rng(2)
    posters = [('SHRED', '#a01e50', '#e8d8c8'), ('LIVE', '#1e4a6a', '#ffd400'), ('DOOM', '#2a5a2a', '#e86080'),
               ('ROCK', '#c89a20', '#1a1414'), ('FUZZ', '#5a2a7a', '#e8e0d0'), ('NO', '#e0d8c8', '#a01e1e')]
    spots = [(0.02, 0.52, 0.44, 0.44), (0.5, 0.56, 0.42, 0.4), (0.06, 0.04, 0.4, 0.44), (0.52, 0.06, 0.44, 0.46)]
    for k, (x, y, w, h) in enumerate(spots):
        word, bg, fg = posters[k]
        plane('poster', x, y, x + w, y + h, mat('pos%d' % k, bg, rough=0.7, grime=0.45, bump=0.1), z=0.003 + k * 0.001)
        text(word, w * 0.3, x + w / 2, y + h * 0.58, mat('pt%d' % k, fg, rough=0.6, grime=0.3), z=0.01)
        text('TONITE', w * 0.12, x + w / 2, y + h * 0.15, mat('pt%d' % k, fg), z=0.01)
        K.ball('tape', (x + 0.02, y + h - 0.02, 0.012), (0.03, 0.012, 0.001), mat('tape', '#8a8478', rough=0.8), rot=(0, 0, 40))


def t_neon_beer():
    ground(brick_mat('nbb', '#242022', '#1c191b', '#121012', grime=0.45), tile=False)
    plane('back', 0.1, 0.18, 0.9, 0.86, mat('nback', '#0e0c0e', rough=0.6), z=0.002)
    pink = K.emissive('nb_pink', '#ff2e88', 4.0)
    gold = K.emissive('nb_gold', '#ffb000', 4.0)
    text('BEER', 0.2, 0.5, 0.58, pink, z=0.01, bevel=0.008)
    for x0, y0, x1, y1 in ((0.38, 0.24, 0.38, 0.5), (0.58, 0.24, 0.58, 0.5), (0.38, 0.24, 0.58, 0.24), (0.58, 0.44, 0.68, 0.44),
                           (0.68, 0.44, 0.68, 0.3), (0.68, 0.3, 0.58, 0.3)):
        K.capsule('mug', (x0, y0, 0.01), (x1, y1, 0.01), 0.009, material=gold)


def t_neon_guitar():
    ground(brick_mat('ngb', '#242022', '#1c191b', '#121012', grime=0.45), tile=False)
    cyan = K.emissive('ng_cyan', '#20e0ff', 4.0)
    pts = []
    for i in range(29):
        a = 2 * math.pi * i / 28
        r = 0.16 + 0.04 * math.cos(2 * a)
        pts.append((0.34 + r * math.cos(a) * 0.9, 0.3 + r * math.sin(a)))
    for p, q in zip(pts, pts[1:]):
        K.capsule('g', (p[0], p[1], 0.01), (q[0], q[1], 0.01), 0.008, material=cyan)
    K.capsule('neck1', (0.43, 0.38, 0.01), (0.82, 0.86, 0.01), 0.008, material=cyan)
    K.capsule('neck2', (0.47, 0.35, 0.01), (0.86, 0.83, 0.01), 0.008, material=cyan)
    K.cyl('hole', (0.32, 0.3, 0.01), 0.05, 0.004, cyan)
    K.cyl('holein', (0.32, 0.3, 0.012), 0.04, 0.004, mat('nbk', '#0e0c0e'))


def t_curtain_red():
    m = mat('curt', '#5a0e12', rough=0.9, bump=0.2, bump_scale=800)
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    wv = nt.nodes.new('ShaderNodeTexWave')
    wv.wave_type = 'BANDS'
    wv.bands_direction = 'X'
    wv.inputs['Scale'].default_value = 1.0 / (2 * math.pi) * 6 * 2 * math.pi / 6.2832  # 6 folds per unit
    wv.inputs['Distortion'].default_value = 0.6
    nt.links.new(tc.outputs['Object'], wv.inputs['Vector'])
    cr = nt.nodes.new('ShaderNodeValToRGB')
    cr.color_ramp.elements[0].color = K.hexrgb('#2a0608')
    cr.color_ramp.elements[1].color = K.hexrgb('#7a161c')
    nt.links.new(wv.outputs['Fac'], cr.inputs['Fac'])
    nt.links.new(cr.outputs['Color'], bsdf.inputs['Base Color'])
    ground(m)


def t_stage_skirt():
    ground(mat('skirt', '#121014', rough=0.95, pattern='stripes', color2='#1c1a1e', scale=16, bump=0.3, bump_scale=600, grime=0.2))


def t_stage_boards():
    ground(mat('boards', '#2a1e16', rough=0.6, pattern='stripes', color2='#22180f', scale=48, grime=0.5))
    for i in range(5):
        plane('seam', -0.1, i * 0.2 - 0.003, 1.1, i * 0.2 + 0.003, mat('seam', '#0e0a08'), z=0.002)
    tape = mat('gaffer', '#d8d0b8', rough=0.8, grime=0.4)
    K.box('x1', (0.3, 0.6, 0.004), (0.18, 0.03, 0.002), tape, rot=(0, 0, 45))
    K.box('x2', (0.3, 0.6, 0.005), (0.18, 0.03, 0.002), tape, rot=(0, 0, -45))
    K.box('spike', (0.72, 0.22, 0.004), (0.12, 0.025, 0.002), K.mat('spike', '#20b8d0', rough=0.6, grime=0.3), rot=(0, 0, 10))


def t_acoustic_foam():
    m = mat('foam', '#262428', rough=1.0, pattern='checker', color2='#1a181c', scale=8, bump=0.4, bump_scale=300, grime=0.2)
    ground(m)


def t_amp_grille():
    ground(mat('tolex', '#161416', rough=0.6, bump=0.4, bump_scale=500, grime=0.3), tile=False)
    plane('cloth', 0.05, 0.05, 0.95, 0.82, mat('cloth', '#3e3226', rough=0.95, pattern='checker', color2='#2a2018', scale=300, grime=0.35), z=0.003)
    plane('panel', 0.05, 0.86, 0.45, 0.95, mat('panel', '#b89430', rough=0.3, metal=1.0, grime=0.2), z=0.003)
    text('AMP', 0.06, 0.25, 0.875, mat('amptxt', '#141214'), z=0.006)
    for x in (0.03, 0.97):
        for y in (0.03, 0.97):
            K.cyl('corner', (x, y, 0.006), 0.035, 0.006, mat('chrome', '#c8ccd4', rough=0.2, metal=1.0))


def t_tile_bathroom():
    ground(mat('grout', '#5a5650', rough=0.9, grime=0.6))
    rng = np.random.default_rng(5)
    for i in range(8):
        for j in range(8):
            c = '#2a7a70' if rng.random() < 0.08 else '#d8d4c8'
            plane('t', i / 8 + 0.006, j / 8 + 0.006, (i + 1) / 8 - 0.006, (j + 1) / 8 - 0.006,
                  mat('tile_' + c, c, rough=0.15, coat=0.6, grime=0.45), z=0.002)
    text('ROCK', 0.06, 0.25, 0.12, mat('graf', '#7a1a2a', rough=0.6), z=0.006, rot=0.1)


def t_floor_bathroom():
    ground(mat('fgrout', '#3a3834', rough=0.9, grime=0.6))
    for i in range(6):
        for j in range(6):
            c = '#8a8a84' if (i + j) % 2 else '#2a5a54'
            plane('ft', i / 6 + 0.006, j / 6 + 0.006, (i + 1) / 6 - 0.006, (j + 1) / 6 - 0.006, mat('ft_' + c, c, rough=0.3, grime=0.55), z=0.002)


def t_stall_metal():
    ground(mat('stall', '#3a5a58', rough=0.35, metal=0.3, grime=0.3, bump=0.1), tile=False)
    for x in (0.02, 0.98):
        plane('edge', x - 0.02, -0.1, x + 0.02, 1.1, mat('stalledge', '#6a7070', rough=0.3, metal=1.0), z=0.003)
    text('SHRED 4 EVA', 0.08, 0.45, 0.62, mat('graf2', '#c8c0b0', rough=0.6), z=0.006, rot=0.15)
    text('BOO', 0.06, 0.72, 0.25, mat('graf3', '#8a1a1a', rough=0.6), z=0.006, rot=-0.1)


def t_green_room_wall():
    ground(mat('gwall', '#2e4a46', rough=0.8, pattern='noise', color2='#26403c', scale=8, grime=0.5))
    text('SHRED 4 EVA', 0.1, 0.5, 0.55, mat('gr1', '#d8d0c0', rough=0.6), z=0.006, rot=0.12)


def t_hazard_stripe():
    m = mat('haz', '#c8a018', rough=0.6, pattern='diag', color2='#141214', scale=4, grime=0.55)
    ground(m)


def t_lift_plate():
    ground(mat('plate', '#6a6e72', rough=0.35, metal=1.0, pattern='dots', color2='#8a8e92', scale=40, grime=0.5), tile=False)
    haz = mat('lhaz', '#c8a018', rough=0.6, pattern='diag', color2='#141214', scale=10, grime=0.5)
    for a in ((-0.1, -0.1, 1.1, 0.06), (-0.1, 0.94, 1.1, 1.1), (-0.1, -0.1, 0.06, 1.1), (0.94, -0.1, 1.1, 1.1)):
        plane('lh', *a, haz, z=0.003)


def t_metal_door():
    ground(mat('mdoor', '#4a4e52', rough=0.4, metal=0.8, grime=0.6, bump=0.05), tile=False)
    plane('win', 0.32, 0.66, 0.68, 0.86, mat('mwin', '#1a2a3a', rough=0.05, coat=1.0), z=0.003)
    plane('kick', 0.05, 0.02, 0.95, 0.18, mat('kick', '#6a6e72', rough=0.3, metal=1.0, grime=0.5), z=0.003)
    K.box('bar', (0.5, 0.45, 0.006), (0.7, 0.03, 0.006), mat('chrome', '#c8ccd4', rough=0.2, metal=1.0))
    plane('sign', 0.38, 0.56, 0.62, 0.62, mat('signr', '#a01818', rough=0.5), z=0.004)
    text('STAFF', 0.035, 0.5, 0.572, mat('signt', '#e8e0d0'), z=0.006)


def t_wood_door():
    ground(mat('wdoor', '#4a2e1c', rough=0.5, pattern='stripes', color2='#3e2616', scale=30, coat=0.2, grime=0.45), tile=False)
    for y0, y1 in ((0.08, 0.44), (0.52, 0.92)):
        plane('pan', 0.12, y0, 0.88, y1, mat('wpanel', '#3e2616', rough=0.5, pattern='stripes', color2='#341f12', scale=30, grime=0.45), z=0.003)
    star = [(0.5 + 0.08 * math.cos(math.pi / 2 + k * math.pi / 5) * (1 if k % 2 == 0 else 0.42),
             0.74 + 0.08 * math.sin(math.pi / 2 + k * math.pi / 5) * (1 if k % 2 == 0 else 0.42)) for k in range(10)]
    K.slab('star', star, 0.004, mat('gold_star', '#c8a030', rough=0.3, metal=1.0), plane='XY', at=(0, 0, 0.006))
    K.cyl('knob', (0.82, 0.48, 0.006), 0.025, 0.01, mat('brass', '#a08040', rough=0.3, metal=1.0))


def t_front_doors():
    ground(mat('fdframe', '#2a2c30', rough=0.4, metal=1.0, grime=0.4), tile=False)
    glass = mat('fdglass', '#141c28', rough=0.05, coat=1.0, grime=0.2)
    for x in (0.04, 0.52):
        plane('glass', x, 0.12, x + 0.44, 0.94, glass, z=0.003)
        plane('push', x + 0.1, 0.04, x + 0.34, 0.1, mat('pushp', '#8a8e92', rough=0.3, metal=1.0), z=0.004)
        text('PUSH', 0.04, x + 0.22, 0.05, mat('pusht', '#1a1a1e'), z=0.006)
    plane('poster', 0.6, 0.5, 0.88, 0.86, mat('tonite', '#c89a20', rough=0.7, grime=0.4), z=0.005)
    text('TONITE', 0.05, 0.74, 0.66, mat('tont', '#1a1414'), z=0.007)


def t_dock_door():
    ground(mat('dock', '#5a5e62', rough=0.5, metal=0.7, pattern='hstripes', color2='#4a4e52', scale=24, grime=0.6), tile=False)
    plane('dhaz', -0.1, -0.1, 1.1, 0.12, mat('dhaz', '#c8a018', rough=0.6, pattern='diag', color2='#141214', scale=10, grime=0.5), z=0.003)
    text('LOAD IN', 0.1, 0.5, 0.56, mat('loadt', '#d8c840', rough=0.6, grime=0.5), z=0.006)


def t_glass_window():
    ground(mat('glassw', '#5a7a8a', rough=0.05, coat=1.0), tile=False)
    for k in range(3):
        K.capsule('gstreak', (0.1 + k * 0.3, 0.95, 0.01), (0.35 + k * 0.3, 0.05, 0.01), 0.006, material=mat('gst', '#a8c0c8', rough=0.1))


def t_truss():
    ground(mat('trussbg', '#0e0d10', rough=0.9), tile=False)
    alu = mat('alu', '#9aa0a8', rough=0.3, metal=1.0, grime=0.3)
    for y in (0.15, 0.85):
        K.capsule('chord', (-0.1, y, 0.01), (1.1, y, 0.01), 0.022, material=alu)
    for i in range(4):
        x = i * 0.25
        K.capsule('diag', (x, 0.15, 0.008), (x + 0.125, 0.85, 0.008), 0.01, material=alu)
        K.capsule('diag', (x + 0.125, 0.85, 0.008), (x + 0.25, 0.15, 0.008), 0.01, material=alu)


def t_sky_night():
    ground(mat('sky', '#0a0a14', rough=1.0, pattern='noise', color2='#10101e', scale=3))
    rng = np.random.default_rng(7)
    star = K.emissive('starw', '#d8e0ff', 3.0)
    for _ in range(30):
        x, y = rng.uniform(0, 1, 2)
        K.ball('s', (x, y, 0.01), rng.uniform(0.002, 0.005), star, segs=6, rings=4)


TILES = {'brick_black', 'alley_brick', 'cinder_block', 'concrete', 'asphalt', 'ceiling_black', 'ceiling_tiles', 'checker_floor',
         'carpet_sticky', 'bar_top', 'curtain_red', 'stage_skirt', 'stage_boards', 'acoustic_foam', 'tile_bathroom',
         'floor_bathroom', 'green_room_wall', 'hazard_stripe', 'sky_night'}
BUILDERS = {k[2:]: v for k, v in globals().items() if k.startswith('t_')}
ALPHA = {'glass_window': 0.45}  # semi-transparent panes


def render(name):
    K.reset()
    BUILDERS[name]()
    sc = bpy.context.scene
    tile = name in TILES
    span = 1 + 2 * MARGIN if tile else 1.0
    spec = dict(S.DEFAULT_SPEC, frame=[int(round(SIZE * span))] * 2, ppu=SIZE, super=2, angles=1, samples=16, ao=0.7, ao_distance=0.05)
    S.setup_render(sc, spec)
    S.inject_aovs()
    cam = S.camera(sc, spec)
    cam.location = (0.5, 0.5, 5.0)
    cam.rotation_euler = (0, 0, 0)
    rot = cam.matrix_world.to_3x3()
    p = S.render_passes(sc, rot)
    px = post.reduce(p, spec)
    col = post.srgb(px['color'])
    if tile:  # cross-fade the margins into the opposite edges: seamless both ways
        m = int(round(SIZE * MARGIN))
        img = col
        core = img[m:m + SIZE, m:m + SIZE].copy()
        w = (np.arange(m) / m)[:, None]
        # left edge (columns 0..m) <- blend with what lies just past the right edge
        right = img[m:m + SIZE, m + SIZE:m + SIZE + m]
        core[:, :m] = core[:, :m] * w.T[..., None] + right * (1 - w.T[..., None])
        img2 = img.copy()
        img2[m:m + SIZE, m:m + SIZE] = core
        bottom = img2[m + SIZE:m + SIZE + m, m:m + SIZE]
        top = core[:m, :]
        core[:m, :] = top * w[..., None] + bottom * (1 - w[..., None])
        col = core
    out = np.zeros((SIZE, SIZE, 4), np.uint8)
    out[..., :3] = np.round(np.clip(col, 0, 1) * 255)
    out[..., 3] = int(255 * ALPHA.get(name, 1.0))
    # image rows: the render's top row is +y (up the wall / north)
    return out


def main():
    pos, opt = cli.split(cli.args())
    names = pos or sorted(BUILDERS)
    w = protect.Writer()
    for n in names:
        img = render(n)
        ok = w.write(os.path.join(cli.ART, 'textures', n + '.png'), imgio.png_bytes(img))
        print('  %s%s' % (n, '' if ok else ' (hand-made, kept)'))
    w.commit()
    print('next: node tools/texture-normals.js (normal + roughness maps), node tools/pack-assets.js')


if __name__ == '__main__':
    main()

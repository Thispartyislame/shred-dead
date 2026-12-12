# Projectiles and effects (1 angle, 128 px per unit, centred on their position: spec 'centered'). Glowing magic is
# emissive cores inside soft glow shells (transparent at grazing angles), so the sprites get soft, anti-aliased edges
# and stay bright under the engine's fullbright path; smoke and mist are real (lit) blobs.
# Each sprite frame sits 4 timeline frames apart; objects that change shape per frame are separate objects shown only
# on their frame (hide_render keyed), so Steve can edit any frame in Blender directly.
import math
import random

import bpy
from mathutils import Vector

from lib import kit as K, scene as S

V = Vector
PX = 1 / 128


def glow(name, colour, strength=3.0, falloff=3.5):
    """Emission that fades out toward the silhouette (Layer Weight facing): a soft halo."""
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    mix = nt.nodes.new('ShaderNodeMixShader')
    tr = nt.nodes.new('ShaderNodeBsdfTransparent')
    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = K.hexrgb(colour)
    em.inputs['Strength'].default_value = strength
    lw = nt.nodes.new('ShaderNodeLayerWeight')
    lw.inputs['Blend'].default_value = 0.5
    inv = nt.nodes.new('ShaderNodeMath')
    inv.operation = 'SUBTRACT'
    inv.inputs[0].default_value = 1.0
    nt.links.new(lw.outputs['Facing'], inv.inputs[1])
    pw = nt.nodes.new('ShaderNodeMath')
    pw.operation = 'POWER'
    pw.inputs[1].default_value = falloff
    nt.links.new(inv.outputs[0], pw.inputs[0])
    nt.links.new(pw.outputs[0], mix.inputs['Fac'])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs['Surface'])
    return m


def per_frame(groups):
    """groups: list (one per sprite frame) of object lists; each shows only on its own frame."""
    n = len(groups)
    for i, obs in enumerate(groups):
        for o in obs:
            for k in range(n):
                o.hide_render = (k != i)
                o.keyframe_insert('hide_render', frame=1 + 4 * k)
    return [1 + 4 * k for k in range(n)]


def note(name, at, size, core, halo, bent=0.0, flag=True):
    """A musical eighth note facing the camera (XZ plane), head at `at`; bent bends the stem (blues bends)."""
    x, z = at
    obs = [K.ball(name + '_head', (x, 0, z), (size * 0.55, size * 0.35, size * 0.4), core, rot=(0, -25, 0))]
    top = (x + size * 0.45 + bent * size, 0, z + size * 1.9)
    obs.append(K.capsule(name + '_stem', (x + size * 0.45, 0, z + size * 0.1), top, size * 0.09, material=core))
    if flag:
        obs.append(K.capsule(name + '_flag', top, (top[0] + size * 0.6, 0, top[2] - size * 0.7), size * 0.1, size * 0.07, core))
    obs.append(K.ball(name + '_halo', (x + size * 0.25, 0.02, z + size * 0.7), (size * 1.3, size * 0.4, size * 1.7), halo))
    return obs


def spec(frame, frames, lit=False):
    S.set_spec({'angles': 1, 'pitch': 0, 'rig': '', 'ppu': 128, 'centered': True, 'frame': list(frame),
                'actions': {'idle': frames}, 'ao': 0.0 if not lit else 0.6})


# ---------------------------------------------------------------- projectiles (loop)
def bolt_chord():
    core = K.emissive('bolt_core', '#fff0c0', 6.0)
    halo = glow('bolt_halo', '#ff8a20', 4.0)
    rnd = random.Random(2)
    groups = []
    for f in range(3):
        g = [K.ball('core%d' % f, (0, 0, 0), 0.045 + 0.006 * f, core), K.ball('halo%d' % f, (0, 0.03, 0), 0.13 + 0.01 * f, halo)]
        for k in range(5):  # crackling arcs
            a = rnd.uniform(0, 2 * math.pi)
            r = rnd.uniform(0.09, 0.15)
            g.append(K.capsule('arc%d_%d' % (f, k), (math.cos(a) * 0.04, -0.02, math.sin(a) * 0.04), (math.cos(a) * r, -0.02, math.sin(a) * r), 0.008, 0.003, core))
        groups.append(g)
    spec((48, 48), per_frame(groups))


def note_pellet():
    core = K.emissive('pellet_core', '#d8ffb0', 5.0)
    halo = glow('pellet_halo', '#6aff40', 3.0)
    groups = [note('n%d' % f, (-0.02, -0.06), 0.045, core, halo) for f in range(2)]
    groups[1][-1].scale = (1.2, 1, 1.2)
    spec((24, 28), per_frame(groups))


def bass_wave():
    core = K.emissive('wave_core', '#e8c8ff', 5.0)
    halo = glow('wave_halo', '#9a40ff', 3.5, falloff=2.5)
    groups = []
    for f in range(3):
        s = 0.8 + 0.1 * f
        g = []
        pts = [(0.3 * s * math.cos(2 * math.pi * k / 28), 0.18 * s * math.sin(2 * math.pi * k / 28)) for k in range(29)]
        for k, (p, q) in enumerate(zip(pts, pts[1:])):  # the shockwave ring: thick glowing tube, thin hot core
            g.append(K.capsule('rh%d_%d' % (f, k), (p[0], 0.01, p[1]), (q[0], 0.01, q[1]), 0.035, material=halo))
            g.append(K.capsule('rc%d_%d' % (f, k), (p[0], -0.03, p[1]), (q[0], -0.03, q[1]), 0.008, material=core))
        groups.append(g)
    spec((96, 64), per_frame(groups))


def enemy_arpeggio():
    core = K.emissive('arp_core', '#ffd0ec', 5.0)
    halo = glow('arp_halo', '#ff2e88', 3.5)
    groups = [note('a%d' % f, (-0.02, -0.06), 0.05 + 0.004 * f, core, halo) for f in range(2)]
    spec((28, 28), per_frame(groups))


def enemy_bent_note():
    core = K.emissive('bent_core', '#d0e8ff', 5.0)
    halo = glow('bent_halo', '#3a7aff', 3.5)
    groups = [note('b%d' % f, (-0.03, -0.07), 0.055, core, halo, bent=0.5 + 0.3 * f) for f in range(2)]
    spec((32, 36), per_frame(groups))


def enemy_flame():
    hot = K.emissive('flame_hot', '#fff0a0', 6.0)
    orange = glow('flame_halo', '#ff6a10', 4.0, falloff=1.5)
    rnd = random.Random(5)
    groups = []
    for f in range(3):
        blobs = [((0, 0, -0.06), 0.09), ((0, 0, 0.02), 0.07), ((rnd.uniform(-0.03, 0.03), 0, 0.09), 0.05),
                 ((rnd.uniform(-0.04, 0.04), 0, 0.15), 0.03)]
        g = [K.blobs('fl%d' % f, blobs, orange, resolution=0.008)]
        g.append(K.blobs('flc%d' % f, [((0, -0.08, -0.05), 0.05), ((0, -0.08, 0.01), 0.035)], hot, resolution=0.006))
        groups.append(g)
    spec((48, 64), per_frame(groups))


# ---------------------------------------------------------------- effects (play once)
def fx_puff():
    smoke = K.mat('puff_smoke', '#b8b4ac', rough=0.9)
    rnd = random.Random(7)
    groups = []
    for f in range(4):
        r = 0.04 + 0.025 * f
        n = 6 - f
        sph = [((rnd.uniform(-1, 1) * r, 0, rnd.uniform(-1, 1) * r), r * (0.9 - 0.15 * f)) for _ in range(n)]
        groups.append([K.blobs('puff%d' % f, sph, smoke, resolution=0.006)])
    spec((48, 48), per_frame(groups), lit=True)


def fx_spark():
    core = K.emissive('spark_core', '#fff8d0', 6.0)
    halo = glow('spark_halo', '#ffd400', 4.0)
    groups = []
    for f in range(3):
        L = [0.05, 0.1, 0.12][f]
        w = [0.008, 0.006, 0.003][f]
        g = [K.ball('sh%d' % f, (0, 0.02, 0), [0.05, 0.04, 0.02][f], halo)]
        for k in range(8):
            a = 2 * math.pi * k / 8 + 0.3
            r0 = 0.01 + 0.03 * f
            g.append(K.capsule('st%d_%d' % (f, k), (math.cos(a) * r0, 0, math.sin(a) * r0), (math.cos(a) * L, 0, math.sin(a) * L), w, w * 0.4, core))
        groups.append(g)
    spec((32, 32), per_frame(groups))


def fx_picks():
    cols = ['#ff2e88', '#ffd400', '#20e0ff', '#b44cff', '#f0ece4']
    rnd = random.Random(11)
    dirs = [(rnd.uniform(0, 2 * math.pi), rnd.uniform(0.6, 1.0), rnd.uniform(0, 360)) for _ in range(7)]
    groups = []
    for f in range(4):
        g = []
        for k, (a, sp, r0) in enumerate(dirs):
            d = (0.04 + 0.07 * f) * sp
            m = K.mat('fxpick_%d' % (k % 5), cols[k % 5], rough=0.2, coat=0.7, emit=cols[k % 5], emit_strength=0.6)
            g.append(K.slab('p%d_%d' % (f, k), [(0, 0.03), (-0.024, 0.01), (-0.016, -0.02), (0, -0.03), (0.016, -0.02), (0.024, 0.01)],
                            0.006, m, plane='XZ', at=(math.cos(a) * d, 0, math.sin(a) * d - 0.01 * f * f), rot=(rnd.uniform(-40, 40), r0 + 70 * f, 0)))
        groups.append(g)
    spec((64, 64), per_frame(groups))


def fx_glitter():
    cols = ['#ff2e88', '#ffd400', '#20e0ff', '#b44cff', '#ffffff']
    rnd = random.Random(13)
    specks = [(rnd.uniform(0, 2 * math.pi), rnd.uniform(0.2, 1.0), k % 5) for k in range(26)]
    groups = []
    for f in range(4):
        g = []
        for k, (a, sp, c) in enumerate(specks):
            if f == 3 and k % 2:
                continue
            d = (0.03 + 0.06 * f) * sp
            g.append(K.ball('g%d_%d' % (f, k), (math.cos(a) * d, 0, math.sin(a) * d - 0.008 * f * f), 0.008 - 0.001 * f,
                            K.emissive('glit_%d' % c, cols[c], 5.0), segs=6, rings=4))
        groups.append(g)
    spec((64, 64), per_frame(groups))


def fx_hairspray():
    mist = K.mat('mist', '#ff9ad0', rough=0.6, emit='#ff6ab4', emit_strength=0.3)
    rnd = random.Random(17)
    groups = []
    for f in range(4):
        r = 0.05 + 0.035 * f
        n = 8 - f
        sph = [((rnd.uniform(-1, 1) * r * 1.2, 0, rnd.uniform(-0.6, 1) * r), r * (0.7 - 0.12 * f)) for _ in range(n)]
        groups.append([K.blobs('mist%d' % f, sph, mist, resolution=0.006)])
    spec((64, 64), per_frame(groups), lit=True)


BUILDERS = {'bolt_chord': bolt_chord, 'note_pellet': note_pellet, 'bass_wave': bass_wave, 'enemy_arpeggio': enemy_arpeggio,
            'enemy_bent_note': enemy_bent_note, 'enemy_flame': enemy_flame, 'fx_puff': fx_puff, 'fx_spark': fx_spark,
            'fx_picks': fx_picks, 'fx_glitter': fx_glitter, 'fx_hairspray': fx_hairspray}


def build(name):
    K.reset()
    BUILDERS[name]()
    bpy.context.scene.frame_set(1)

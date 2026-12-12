# Registry of the sprite models built by script: name -> module in blender/models/ with build(name).
# The build makes the scene (meshes, materials, rig, actions, scene["sd_sprite"] render settings);
# blender/build.py saves it to art/blender/<name>.blend, and blender/render.py renders that .blend.
CHARACTERS = ['shredder', 'grunge', 'blues', 'windmill', 'lefty', 'drummer', 'bassist']
PROPS = ['amp_stack', 'drum_kit', 'mic_stand', 'bar_stool', 'table', 'disco_ball', 'toilet', 'neon_sign', 'speaker',
         'van', 'crate', 'trash_can', 'coat_rack', 'mixing_desk']
PICKUPS = ['nachos', 'energy_drink', 'picks', 'leather_jacket', 'key_pass', 'power_encore', 'weapon_twang_gun', 'weapon_low_end']
FX = ['bolt_chord', 'note_pellet', 'bass_wave', 'enemy_arpeggio', 'enemy_bent_note', 'enemy_flame', 'fx_puff', 'fx_spark',
      'fx_picks', 'fx_glitter', 'fx_hairspray']
MODULE = {}
for _n in CHARACTERS:
    MODULE[_n] = 'characters'
for _n in PROPS:
    MODULE[_n] = 'props'
for _n in PICKUPS:
    MODULE[_n] = 'pickups'
for _n in FX:
    MODULE[_n] = 'fx'
# Scripted but NOT used for the game: the build-1 pixel art (tools/gen-art.js) reads better for these. Steve can still
# build/render one by name (`blender/build.py disco_ball` + `blender/render.py disco_ball`); once its .blend exists in
# art/blender/, gen-art.js leaves that sprite to Blender.
KEEP_BUILD1 = {}  # build 2 (HD): every character and prop comes from Blender now; pixel art no longer fits
ALL = [n for n in CHARACTERS + PROPS + PICKUPS + FX if n not in KEEP_BUILD1]


def build(name):
    import importlib
    if name not in MODULE:
        raise KeyError('unknown model "%s"; known: %s' % (name, ', '.join(sorted(MODULE))))
    mod = importlib.import_module('models.' + MODULE[name])
    return mod.build(name)

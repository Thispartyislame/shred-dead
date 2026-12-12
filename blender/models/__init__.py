# Registry of the sprite models built by script: name -> module in blender/models/ with build(name).
# The build makes the scene (meshes, materials, rig, actions, scene["sd_sprite"] render settings);
# blender/build.py saves it to art/blender/<name>.blend, and blender/render.py renders that .blend.
CHARACTERS = ['shredder', 'grunge', 'blues', 'windmill', 'lefty', 'drummer', 'bassist']
PROPS = ['amp_stack', 'drum_kit', 'mic_stand', 'bar_stool', 'table', 'disco_ball', 'toilet', 'neon_sign', 'speaker',
         'van', 'crate', 'trash_can', 'coat_rack', 'mixing_desk']
MODULE = {}
for _n in CHARACTERS:
    MODULE[_n] = 'characters'
for _n in PROPS:
    MODULE[_n] = 'props'
# Scripted but NOT used for the game: the build-1 pixel art (tools/gen-art.js) reads better for these. Steve can still
# build/render one by name (`blender/build.py disco_ball` + `blender/render.py disco_ball`); once its .blend exists in
# art/blender/, gen-art.js leaves that sprite to Blender.
KEEP_BUILD1 = {
    'disco_ball': 'the hand-placed mirror tiles and sparkle read better at 30 px than a rendered ball; it is fullbright, '
                  'so normal-map lighting would add nothing',
    'coat_rack': 'the drawn jacket and flannel shirt have readable shapes; the modelled coats come out as blobs at this size',
}
ALL = [n for n in CHARACTERS + PROPS if n not in KEEP_BUILD1]


def build(name):
    import importlib
    if name not in MODULE:
        raise KeyError('unknown model "%s"; known: %s' % (name, ', '.join(sorted(MODULE))))
    mod = importlib.import_module('models.' + MODULE[name])
    return mod.build(name)

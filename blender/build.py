# Build sprite models from the Python scripts in blender/models/ and save them as art/blender/<name>.blend.
#   python3 blender/build.py <name ...|all|characters|props>
#   blender -b --python blender/build.py -- <name ...>
# A .blend that Steve changed (its hash differs from art/.placeholders.json) is never overwritten: the .blend is the
# source of truth once it exists. Delete it to get the scripted version back. Then render: blender/render.py.
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402

from lib import cli, protect, scene as S  # noqa: E402
import models  # noqa: E402


def expand(names):
    out = []
    for n in names:
        out += {'all': models.ALL, 'characters': models.CHARACTERS,
                'props': [p for p in models.PROPS if p not in models.KEEP_BUILD1], 'pickups': models.PICKUPS, 'fx': models.FX}.get(n, [n])
    return out


def build_one(name, writer=None, force=False):
    """Build and save art/blender/<name>.blend unless Steve changed it. Returns the path."""
    path = cli.blend_path(name)
    w = writer or protect.Writer()
    if os.path.exists(path) and not w.can_write(path):
        print('  %s: art/blender/%s.blend was changed by hand; kept (delete it to rebuild from the script)' % (name, name))
        return path
    t = time.time()
    models.build(name)
    sc = bpy.context.scene
    spec = S.get_spec(sc)
    S.setup_render(sc, spec)
    cam = S.camera(sc, spec)
    S.place_camera(cam, spec, 0, S.lowest_point(sc, spec))
    os.makedirs(cli.BLEND_DIR, exist_ok=True)
    tmp = path + '.tmp.blend'
    bpy.ops.wm.save_as_mainfile(filepath=tmp, compress=True, check_existing=False, copy=True)
    with open(tmp, 'rb') as f:
        data = f.read()
    os.unlink(tmp)
    w.write(path, data)
    if writer is None:
        w.commit()
    print('  built %s (%.1f s)' % (name, time.time() - t))
    return path


def main():
    pos, opt = cli.split(cli.args())
    if not pos:
        print(__doc__ if __doc__ else 'usage: build.py <name|all>')
        print('models:', ' '.join(models.ALL))
        return
    w = protect.Writer()
    for n in expand(pos):
        build_one(n, w)
    w.commit()


if __name__ == '__main__':
    main()

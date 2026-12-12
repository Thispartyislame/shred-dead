# Render sprite models to pixel art: art/blender/<name>.blend -> art/sprites/<name>/<anim>_<angle>_<frame>.png + _n.png
#
#   python3 blender/render.py <name ...|all|characters|props> [anim ...] [options]
#   blender -b art/blender/<name>.blend --python blender/render.py -- <name> [anim ...] [options]
#
#   anim ...        only these animations (e.g. `shredder walk`); the palette saved by the last full render is reused
#   --out DIR       write PNGs to DIR/<name>/ instead of art/sprites (nothing in art/ is touched or recorded)
#   --samples N     Cycles samples per pixel (default 4; the 4x4 supersampling smooths the rest)
#   --angles 0,2    only these angles (with --out, for quick looks)
#   --frames 1      only the first N frames of each anim (with --out, for quick looks)
#   --rebuild       rebuild the .blend from its script first (never replaces a .blend Steve changed)
#
# A missing .blend is built from blender/models/ first. PNGs Steve changed are never overwritten (art/.placeholders.json);
# a hand-edited art/blender/palettes/<name>.png palette is used as is. Then run: node tools/pack-assets.js
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
import numpy as np  # noqa: E402

from lib import cli, imgio, post, protect, rig as R, scene as S  # noqa: E402
import models  # noqa: E402
import build as B  # noqa: E402


def open_blend(name, rebuild=False, writer=None):
    path = cli.blend_path(name)
    if rebuild or not os.path.exists(path):
        B.build_one(name, writer)
    cur = bpy.data.filepath
    if not cur or os.path.normcase(os.path.abspath(cur)) != os.path.normcase(os.path.abspath(path)):
        bpy.ops.wm.open_mainfile(filepath=path)
    return path


def render_model(name, anims=None, out=None, samples=4, angles=None, max_frames=None, writer=None, log=print):
    t0 = time.time()
    sc = bpy.context.scene
    spec = S.get_spec(sc)
    S.setup_render(sc, spec, samples=samples)
    cam = S.camera(sc, spec)
    rig = sc.objects.get(spec.get('rig') or '')
    acts = spec['actions']
    todo = [a for a in acts if not anims or a in anims]
    missing = [a for a in (anims or []) if a not in acts]
    if missing:
        raise SystemExit('%s has no anim %s (it has: %s)' % (name, ', '.join(missing), ', '.join(acts)))
    n_ang = 5 if spec['angles'] == 8 else 1
    angs = [a for a in range(n_ang) if angles is None or a in angles]
    frames = {}  # (anim, angle, i) -> reduced pixels
    n = 0
    for an in todo:
        if rig is not None and bpy.data.actions.get(an):
            R.use_action(rig, an)
        flist = acts[an][:max_frames] if max_frames else acts[an]
        for i, f in enumerate(flist):
            sc.frame_set(f)
            bottom = S.lowest_point(sc, spec)
            for a in angs:
                rot = S.place_camera(cam, spec, a, bottom)
                p = S.render_passes(sc, rot)
                frames[(an, a, i)] = post.prepare(post.reduce(p, spec), spec)
                n += 1
    t_render = time.time() - t0
    # palette: shared by all frames; a full render makes a new one unless Steve edited it
    pal_path = os.path.join(cli.PALETTES, name + '.png')
    full = not anims and angles is None and not max_frames
    w = writer
    if out is None and os.path.exists(pal_path) and (not full or not w.can_write(pal_path)):
        pal = imgio.read_png(pal_path)[0, :, :3]
    else:
        pal = post.palette(list(frames.values()), spec['palette'])
        if out is None:
            w.write(pal_path, imgio.png_bytes(post.palette_strip(pal)))
    base = os.path.join(out, name) if out else os.path.join(cli.SPRITES, name)
    os.makedirs(base, exist_ok=True)
    kept = 0
    for (an, a, i), px in sorted(frames.items()):
        rgba, nrm = post.finish(px, pal, spec)
        cpath = os.path.join(base, '%s_%d_%d.png' % (an, a, i))
        npath = os.path.join(base, '%s_%d_%d_n.png' % (an, a, i))
        if out:
            imgio.write_png(cpath, rgba)
            imgio.write_png(npath, nrm)
        elif w.write(cpath, imgio.png_bytes(rgba)):
            w.write(npath, imgio.png_bytes(nrm))
        else:  # Steve's colour frame: keep it and leave its normal map alone too (not stale)
            kept += 1
            w.written.add(protect.rel(npath))
    if out is None and full:
        w.remove_stale('sprites/%s/' % name)
    log('  %s: %d frames (%d anims x %d angles) in %.1f s (render %.1f s)%s' % (
        name, n, len(todo), len(angs), time.time() - t0, t_render,
        ', %d hand-drawn frames kept' % kept if kept else ''))
    return n


def main():
    pos, opt = cli.split(cli.args())
    if not pos:
        print(open(__file__).read().split('\nimport ')[0])
        print('models:', ' '.join(models.ALL))
        return
    names = B.expand([p for p in pos if p in models.MODULE or p in ('all', 'characters', 'props')])
    anims = [p for p in pos if p not in models.MODULE and p not in ('all', 'characters', 'props')] or None
    out = opt.get('out')
    angles = [int(x) for x in str(opt['angles']).split(',')] if 'angles' in opt else None
    max_frames = int(opt['frames']) if 'frames' in opt else None
    samples = int(opt.get('samples', 4))
    w = protect.Writer(record=out is None)
    t = time.time()
    total = 0
    for name in names:
        open_blend(name, rebuild='rebuild' in opt, writer=w if out is None else None)
        total += render_model(name, anims, out, samples, angles, max_frames, w)
        w.commit()
    st = w.commit()
    print('rendered %d frames of %d models in %.1f s; files: %s' % (total, len(names), time.time() - t, st))
    if out is None:
        print('next: node tools/pack-assets.js')


if __name__ == '__main__':
    main()

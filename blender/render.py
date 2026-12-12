# Render sprite models: art/blender/<name>.blend -> art/sprites/<name>/<anim>_<angle>_<frame>.png + _n.png + _r.png
#
#   python3 blender/render.py <name ...|all|characters|props> [anim ...] [options]
#   blender -b art/blender/<name>.blend --python blender/render.py -- <name> [anim ...] [options]
#
#   anim ...        only these animations (e.g. `shredder walk`)
#   --out DIR       write PNGs to DIR/<name>/ instead of art/sprites (nothing in art/ is touched or recorded)
#   --samples N     Cycles samples per pixel (default: the model's sd_sprite 'samples', 16)
#   --angles 0,2    only these angles (with --out, for quick looks)
#   --frames 1      only the first N frames of each anim (with --out, for quick looks)
#   --rebuild       rebuild the .blend from its script first (never replaces a .blend Steve changed)
#
# Any art/blender/<name>.blend renders, also one Steve made himself (e.g. an MPFB2 human with Mixamo actions): it
# needs an armature whose actions are named after the anims (idle walk attack pain death / play hide; prefixes like
# "Armature|" are ignored) and the model's origin at its feet, facing -Y. Without the scene property `sd_sprite`
# the frame size, frame counts and density are worked out (see lib/scene.py infer_spec). A missing .blend of a
# scripted model is built from blender/models/ first. PNGs Steve changed are never overwritten
# (art/.placeholders.json). Then run: node tools/pack-assets.js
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
    if (rebuild and name in models.MODULE) or not os.path.exists(path):
        B.build_one(name, writer)
    cur = bpy.data.filepath
    if not cur or os.path.normcase(os.path.abspath(cur)) != os.path.normcase(os.path.abspath(path)):
        bpy.ops.wm.open_mainfile(filepath=path)
    return path


def render_model(name, anims=None, out=None, samples=None, angles=None, max_frames=None, writer=None, log=print):
    t0 = time.time()
    sc = bpy.context.scene
    spec = S.get_spec(sc) if sc.get('sd_sprite') else S.infer_spec(sc)
    S.inject_aovs()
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
        act_name = spec.get('action_names', {}).get(an, an)
        if rig is not None and bpy.data.actions.get(act_name):
            R.use_action(rig, act_name)
        flist = acts[an][:max_frames] if max_frames else acts[an]
        for i, f in enumerate(flist):
            sc.frame_set(f)
            # centred sprites (projectiles, fx): the origin is the middle of the frame, not its bottom edge
            bottom = -spec['frame'][1] / spec['ppu'] / 2 if spec.get('centered') else S.lowest_point(sc, spec)
            for a in angs:
                rot = S.place_camera(cam, spec, a, bottom)
                p = S.render_passes(sc, rot)
                frames[(an, a, i)] = post.reduce(p, spec)
                n += 1
    t_render = time.time() - t0
    full = not anims and angles is None and not max_frames
    w = writer
    base = os.path.join(out, name) if out else os.path.join(cli.SPRITES, name)
    os.makedirs(base, exist_ok=True)
    kept = 0
    for (an, a, i), px in sorted(frames.items()):
        maps = post.finish(px, spec)
        paths = [os.path.join(base, '%s_%d_%d%s.png' % (an, a, i, suf)) for suf in ('', '_n', '_r')]
        if out:
            for pth, img in zip(paths, maps):
                imgio.write_png(pth, img)
        elif w.write(paths[0], imgio.png_bytes(maps[0])):
            for pth, img in zip(paths[1:], maps[1:]):
                w.write(pth, imgio.png_bytes(img))
        else:  # Steve's colour frame: keep it and leave its normal/roughness maps alone too (not stale)
            kept += 1
            for pth in paths[1:]:
                w.written.add(protect.rel(pth))
    if out is None and full:
        w.remove_stale('sprites/%s/' % name)
    log('  %s: %d frames (%d anims x %d angles) in %.1f s (render %.1f s)%s' % (
        name, n, len(todo), len(angs), time.time() - t0, t_render,
        ', %d hand-drawn frames kept' % kept if kept else ''))
    return n


def blends():
    """Every sprite .blend in art/blender (the view models vm_* have their own renderer)."""
    if not os.path.isdir(cli.BLEND_DIR):
        return []
    return sorted(f[:-6] for f in os.listdir(cli.BLEND_DIR) if f.endswith('.blend') and not f.startswith('vm_'))


def main():
    pos, opt = cli.split(cli.args())
    if not pos:
        print(open(__file__).read().split('\nimport ')[0])
        print('models:', ' '.join(models.ALL))
        return
    known = set(models.MODULE) | set(blends())
    names = []
    for p in pos:
        if p == 'all':
            names += [n for n in models.ALL] + [n for n in blends() if n not in models.MODULE]
        elif p in ('characters', 'props', 'pickups', 'fx') or p in known:
            names += B.expand([p])
    anims = [p for p in pos if p not in known and p not in ('all', 'characters', 'props', 'pickups', 'fx')] or None
    out = opt.get('out')
    angles = [int(x) for x in str(opt['angles']).split(',')] if 'angles' in opt else None
    max_frames = int(opt['frames']) if 'frames' in opt else None
    samples = int(opt['samples']) if 'samples' in opt else None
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

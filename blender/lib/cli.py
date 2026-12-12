# Command-line helpers shared by blender/*.py scripts: they run both as
#   python3 blender/<script>.py <args>                     (pip install bpy)
#   blender -b [file.blend] --python blender/<script>.py -- <args>   (Blender desktop, e.g. on Windows)
import os
import sys

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
BLENDER_DIR = os.path.join(ROOT, 'blender')
ART = os.environ.get('SD_ART') or os.path.join(ROOT, 'art')  # SD_ART: another art folder (tests)
BLEND_DIR = os.path.join(ART, 'blender')
SPRITES = os.path.join(ART, 'sprites')
PALETTES = os.path.join(BLEND_DIR, 'palettes')


def args():
    a = sys.argv
    if '--' in a:
        return a[a.index('--') + 1:]
    # python3 script.py args  (inside Blender without '--' there are no script args)
    if os.path.basename(a[0]).lower().startswith('blender'):
        return []
    return a[1:]


def split(argv):
    """-> (positional list, {option: value or True}) for --opt / --opt=value / --opt value (value without '-')."""
    pos, opt = [], {}
    i = 0
    while i < len(argv):
        x = argv[i]
        if x.startswith('--'):
            k = x[2:]
            if '=' in k:
                k, v = k.split('=', 1)
                opt[k] = v
            elif i + 1 < len(argv) and not argv[i + 1].startswith('-') and k in ('out', 'samples', 'angles', 'frames'):
                opt[k] = argv[i + 1]
                i += 1
            else:
                opt[k] = True
        else:
            pos.append(x)
        i += 1
    return pos, opt


def blend_path(name):
    return os.path.join(BLEND_DIR, name + '.blend')

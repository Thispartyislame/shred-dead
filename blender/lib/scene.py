# Scene setup and pass rendering for sprite renders (needs bpy).
#
# Every sprite .blend carries its render settings as JSON in the scene custom property "sd_sprite" (edit it in
# Blender: Scene properties > Custom Properties), see DEFAULT_SPEC. Angles follow the game's convention: the model
# faces -Y (Blender's "front" view looks at it), angle 0 = it faces the viewer, 2 = it faces screen-left (you see its
# left side), 4 = its back. The camera orbits the model; the model never moves.
import json
import math
import os
import tempfile

import bpy
import mathutils
import numpy as np

from . import imgio

DEFAULT_SPEC = {
    'frame': [96, 112],   # sprite frame size in pixels (feet = bottom centre)
    'ppu': 80,            # pixels per game unit (1 unit = 1 grid cell); characters and props 80, pickups/fx 64
    'angles': 8,          # 8: render angles 0-4 (5-7 are mirrored by the game); 1: angle 0 only
    'pitch': 0,           # camera looks down this many degrees (0 = eye level, horizontal)
    'palette': 32,        # colours per sprite (shared by all its frames)
    'super': 4,           # render at this many times the pixel size, then reduce
    'rig': 'rig',         # armature whose actions are the animations (props without one: the timeline is used)
    'actions': {'idle': [1]},  # anim name -> timeline frames to render (one sprite frame each)
    'outline': True,
    'lines': 0.06,        # draw a dark line where something sits this far (units) in front of its neighbour; 0 = off
    'light': [-0.45, 0.55, 0.7],  # baked key light direction in camera space (x right, y up, z toward the viewer)
    'shade': [0.92, 0.32],  # baked shading: ambient, key strength (the game adds its own lights on top via normals)
    'ao': 0.35,           # how much ambient occlusion darkens creases (0..1)
    'rim': 0.45,          # baked rim light: silhouette edges on the key-light side light up (readability)
    'saturation': 1.3,    # colour boost (1 = as modelled)
    'contrast': 1.15,     # value spread around mid grey (1 = as modelled)
    'normal_step': 8,     # normal map x/y snapped to 1/8 steps: crisper pixel-art shading and 2x smaller PNGs
}


def get_spec(scene=None):
    scene = scene or bpy.context.scene
    spec = dict(DEFAULT_SPEC)
    raw = scene.get('sd_sprite')
    if raw:
        spec.update(json.loads(raw))
    return spec


def set_spec(spec, scene=None):
    scene = scene or bpy.context.scene
    full = dict(DEFAULT_SPEC)
    full.update(spec)
    scene['sd_sprite'] = json.dumps(full, sort_keys=True)


def setup_render(scene, spec, samples=4):
    """Cycles CPU with only the passes post.py reads; cheap: no bounces, box filter, transparent film."""
    r = scene.render
    r.engine = 'CYCLES'
    c = scene.cycles
    c.device = 'CPU'
    c.samples = samples
    c.use_adaptive_sampling = False
    c.use_denoising = False
    c.max_bounces = 0
    c.diffuse_bounces = c.glossy_bounces = c.transmission_bounces = c.volume_bounces = 0
    c.transparent_max_bounces = 4
    c.caustics_reflective = c.caustics_refractive = False
    c.pixel_filter_type = 'BOX'
    c.seed = 0
    r.film_transparent = True
    r.resolution_percentage = 100
    w, h = spec['frame']
    r.resolution_x = int(w * spec['super'])
    r.resolution_y = int(h * spec['super'])
    r.use_persistent_data = True
    if os.environ.get('SD_THREADS'):
        r.threads_mode = 'FIXED'
        r.threads = int(os.environ['SD_THREADS'])
    vl = scene.view_layers[0]
    vl.use_pass_combined = True
    vl.use_pass_z = True
    vl.use_pass_normal = True
    vl.use_pass_diffuse_color = True
    vl.use_pass_ambient_occlusion = True
    vl.use_pass_emit = True
    im = r.image_settings
    try:
        im.media_type = 'MULTI_LAYER_IMAGE'  # Blender 5
    except (AttributeError, TypeError):
        pass
    im.file_format = 'OPEN_EXR_MULTILAYER'
    im.color_depth = '32'
    im.exr_codec = 'NONE'
    if scene.world is None:
        scene.world = bpy.data.worlds.new('World')
    scene.world.light_settings.distance = spec.get('ao_distance', 0.25)
    try:
        scene.view_settings.view_transform = 'Standard'
    except TypeError:
        pass


def camera(scene, spec):
    cam = scene.objects.get('sd_camera')
    if cam is None:
        cam = bpy.data.objects.new('sd_camera', bpy.data.cameras.new('sd_camera'))
        scene.collection.objects.link(cam)
    scene.camera = cam
    w, h = spec['frame']
    d = cam.data
    d.type = 'ORTHO'
    if w >= h:
        d.sensor_fit = 'HORIZONTAL'
        d.ortho_scale = w / spec['ppu']
    else:
        d.sensor_fit = 'VERTICAL'
        d.ortho_scale = h / spec['ppu']
    d.clip_start = 0.01
    d.clip_end = 100
    return cam


def place_camera(cam, spec, angle_index, bottom_h=0.0):
    """Orbit to the sprite angle. Screen height bottom_h (0 = the model's origin, its feet) lands on the bottom
    edge of the frame, horizontally centred on the origin. Returns the camera rotation matrix (columns x, y, z)."""
    th = math.radians(45 * angle_index)
    pitch = math.radians(spec.get('pitch', 0))
    fwd = mathutils.Vector((-math.sin(th) * math.cos(pitch), math.cos(th) * math.cos(pitch), -math.sin(pitch)))
    right = mathutils.Vector((math.cos(th), math.sin(th), 0))
    up = right.cross(fwd).normalized()
    hh = spec['frame'][1] / spec['ppu'] / 2
    cam.location = up * (bottom_h + hh) - fwd * 20
    rot = mathutils.Matrix((right, up, -fwd)).transposed()
    cam.rotation_euler = rot.to_euler()
    return rot


def lowest_point(scene, spec):
    """Screen height (relative to the origin) of the lowest visible point at angle 0, for pitched cameras: a prop
    seen from above shows its front edge below the origin; that edge goes on the bottom row."""
    if not spec.get('pitch'):
        return 0.0
    p_ = math.radians(spec['pitch'])
    up = mathutils.Vector((0, math.sin(p_), math.cos(p_)))
    low = None
    dg = bpy.context.evaluated_depsgraph_get()
    for ob in scene.objects:
        if ob.type != 'MESH' or ob.hide_render:
            continue
        ev = ob.evaluated_get(dg)
        for c in ev.bound_box:
            v = (ev.matrix_world @ mathutils.Vector(c)).dot(up)
            low = v if low is None else min(low, v)
    return min(0.0, low or 0.0)


def render_passes(scene, cam_rot, tmpdir=None):
    """Render the current frame; returns dict of float arrays (top row first): alpha, albedo (linear), normal
    (camera space, x right y up z toward viewer), ao, emit, depth (distance along the view)."""
    tmpdir = tmpdir or tempfile.gettempdir()
    path = os.path.join(tmpdir, 'sd_render_%d.exr' % os.getpid())
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    ch = imgio.read_exr(path)
    try:
        os.unlink(path)
    except OSError:
        pass

    names = {'DiffCol': ('DiffCol', 'Diffuse Color'), 'AO': ('AO', 'Ambient Occlusion'), 'Emit': ('Emit', 'Emission')}

    def get(p, c):
        for k in ch:
            parts = k.split('.')
            if len(parts) >= 2 and parts[-2] in names.get(p, (p,)) and parts[-1] == c:
                return ch[k]
        raise KeyError('%s.%s not in render (passes: %s)' % (p, c, ', '.join(sorted(ch))))

    out = {}
    out['alpha'] = get('Combined', 'A')
    out['albedo'] = np.stack([get('DiffCol', c) for c in 'RGB'], -1)
    out['emit'] = np.stack([get('Emit', c) for c in 'RGB'], -1)
    out['ao'] = get('AO', 'R')
    out['depth'] = get('Depth', 'Z')
    nw = np.stack([get('Normal', c) for c in 'XYZ'], -1)
    m = np.array(cam_rot, dtype=np.float32)  # columns = camera axes in world space
    out['normal'] = nw @ m  # world -> camera: dot with each camera axis
    return out

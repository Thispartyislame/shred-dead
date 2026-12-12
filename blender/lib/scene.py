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
    'frame': [192, 256],  # sprite frame size in pixels (feet = bottom centre)
    'ppu': 136,           # pixels per game unit (1 unit = 1 grid cell): characters 136, props 128 (= js/world/sprites.js scale)
    'angles': 8,          # 8: render angles 0-4 (5-7 are mirrored by the game); 1: angle 0 only
    'pitch': 0,           # camera looks down this many degrees (0 = eye level, horizontal)
    'super': 2,           # render at this many times the sprite size, then area-downscale (anti-aliasing)
    'samples': 8,         # Cycles samples (only ambient occlusion needs them; everything else is clean at 1)
    'rig': 'rig',         # armature whose actions are the animations (props without one: the timeline is used)
    'actions': {'idle': [1]},  # anim name -> timeline frames to render (one sprite frame each)
    'ao': 0.85,           # how much ambient occlusion darkens creases (colour = albedo x AO; no other lighting baked)
    'ao_distance': 0.25,  # AO reach in units
    'facing': 0,          # extra turn (degrees) if a model does not face -Y (Blender's front view)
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


def setup_render(scene, spec, samples=None):
    """Cycles CPU with only the passes post.py reads; cheap: no bounces, box filter, transparent film."""
    r = scene.render
    r.engine = 'CYCLES'
    c = scene.cycles
    c.device = 'CPU'
    c.samples = samples or spec.get('samples', 16)
    c.use_adaptive_sampling = False
    c.use_denoising = False
    c.max_bounces = 0
    c.diffuse_bounces = c.glossy_bounces = c.transmission_bounces = c.volume_bounces = 0
    c.transparent_max_bounces = 4
    c.caustics_reflective = c.caustics_refractive = False
    c.pixel_filter_type = 'BLACKMAN_HARRIS'
    c.filter_width = 1.5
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
    for name, typ in (('albedo', 'COLOR'), ('rough', 'VALUE')):
        if name not in vl.aovs:
            a = vl.aovs.add()
            a.name = name
            a.type = typ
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


def inject_aovs():
    """Route every material's base colour and roughness into the `albedo` / `rough` passes (render time only; the
    .blend is not saved). Works for any model built with Principled BSDF (MPFB2, Mixamo imports, our own)."""
    for m in bpy.data.materials:
        if not m.use_nodes or not m.node_tree:
            continue
        nt = m.node_tree
        if any(n.type == 'OUTPUT_AOV' for n in nt.nodes):
            continue
        bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if bsdf is None:
            continue
        for aov, inp in (('albedo', 'Base Color'), ('rough', 'Roughness')):
            out = nt.nodes.new('ShaderNodeOutputAOV')
            out.aov_name = aov
            src = bsdf.inputs[inp]
            dst = out.inputs['Color' if aov == 'albedo' else 'Value']
            if src.is_linked:
                nt.links.new(src.links[0].from_socket, dst)
            else:
                v = src.default_value
                dst.default_value = tuple(v) if aov == 'albedo' else v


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
    th = math.radians(45 * angle_index + spec.get('facing', 0))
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
    out['emit'] = np.stack([get('Emit', c) for c in 'RGB'], -1)
    out['ao'] = get('AO', 'R')
    try:
        out['albedo'] = np.stack([get('albedo', c) for c in 'RGB'], -1)
    except KeyError:  # no AOV: fall back to Cycles' diffuse colour pass
        out['albedo'] = np.stack([get('DiffCol', c) for c in 'RGB'], -1)
    try:
        out['rough'] = get('rough', 'X')
    except KeyError:
        try:
            out['rough'] = get('rough', 'V')
        except KeyError:
            out['rough'] = np.full(out['alpha'].shape, 0.8, np.float32)
    nw = np.stack([get('Normal', c) for c in 'XYZ'], -1)
    m = np.array(cam_rot, dtype=np.float32)  # columns = camera axes in world space
    out['normal'] = nw @ m  # world -> camera: dot with each camera axis
    return out


# ---- models without an sd_sprite property (Steve's own: MPFB2 + Mixamo, or anything rigged) ----
ANIMS = {  # sprite anim -> (frames to sample, loops)  -- art bible frame budget
    'idle': (6, True), 'walk': (8, True), 'attack': (6, False), 'pain': (3, False), 'death': (10, False),
    'play': (8, True), 'hide': (4, True),
}


def anim_name(action_name):
    """'Armature|Walk', 'mixamo.com|walking', 'Idle.001' -> 'walk', 'idle'... or None."""
    n = action_name.lower().split('|')[-1].split('.')[0].strip()
    for a in ANIMS:
        if n == a or n.startswith(a) or (a == 'walk' and 'walk' in n) or (a == 'death' and ('dying' in n or 'die' in n)):
            return a
    return None


def sample_frames(start, end, n, loop):
    """n timeline frames spread over [start, end] (a loop leaves out `end`, which repeats `start`)."""
    start, end = int(round(start)), int(round(end))
    if n <= 1 or end <= start:
        return [start]
    span = (end - start) / (n if loop else n - 1)
    return [int(round(start + i * span)) for i in range(n)]


def infer_spec(scene):
    """Spec for a .blend without `sd_sprite`: the first armature, its actions named after the anims, frame size from
    the model's extent over every rendered frame."""
    spec = dict(DEFAULT_SPEC)
    rig = next((o for o in scene.objects if o.type == 'ARMATURE'), None)
    acts, names = {}, {}
    if rig is not None:
        for act in bpy.data.actions:
            an = anim_name(act.name)
            if not an or an in acts:
                continue
            n, loop = ANIMS[an]
            s0, s1 = act.frame_range
            acts[an] = sample_frames(s0, s1, n, loop)
            names[an] = act.name
    spec['rig'] = rig.name if rig else ''
    spec['angles'] = 8 if rig is not None else 1
    spec['ppu'] = 136 if rig is not None else 128  # must match the scale in js/world/sprites.js
    spec['actions'] = acts or {'idle': [scene.frame_current]}
    spec['action_names'] = names
    spec['frame'] = auto_frame(scene, spec)
    return spec


def auto_frame(scene, spec, margin=1.04):
    """Frame size that holds the model at every angle and sprite frame (screen-space bounds of the meshes and
    curves around the feet point, which stays at the bottom centre). Even sizes, capped at 1024."""
    from . import rig as R
    rig = scene.objects.get(spec.get('rig') or '')
    names = spec.get('action_names', {})
    n_ang = 5 if spec['angles'] == 8 else 1
    half, top = 0.1, 0.2
    dg = bpy.context.evaluated_depsgraph_get()
    for an, frs in spec['actions'].items():
        act_name = names.get(an, an)
        if rig is not None and bpy.data.actions.get(act_name):
            R.use_action(rig, act_name)
        for f in frs:
            scene.frame_set(f)
            pts = []
            for ob in scene.objects:
                if ob.type not in ('MESH', 'CURVES', 'CURVE', 'FONT') or ob.hide_render:
                    continue
                ev = ob.evaluated_get(dg)
                if max(ev.matrix_world.to_scale()) < 1e-3:
                    continue
                pts += [ev.matrix_world @ mathutils.Vector(c) for c in ev.bound_box]
            if not pts:
                continue
            bottom = lowest_point(scene, spec)
            for a in range(n_ang):
                th = math.radians(45 * a + spec.get('facing', 0))
                pitch = math.radians(spec.get('pitch', 0))
                fwd = mathutils.Vector((-math.sin(th) * math.cos(pitch), math.cos(th) * math.cos(pitch), -math.sin(pitch)))
                right = mathutils.Vector((math.cos(th), math.sin(th), 0))
                up = right.cross(fwd).normalized()
                for p in pts:
                    half = max(half, abs(p.dot(right)))
                    top = max(top, p.dot(up) - bottom)
    ppu = spec['ppu']
    w = int(math.ceil(half * margin * ppu / 2)) * 4
    h = int(math.ceil(top * margin * ppu / 2)) * 2
    return [min(w, 1024), min(h, 1024)]

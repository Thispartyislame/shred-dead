# Simple rigs and keyframed actions for the sprite models (needs bpy).
#
# A rig is one armature object named "rig". Body parts are separate meshes parented rigidly to bones (chunky,
# toy-like joints; easy to re-shape in Blender without weight painting). Each sprite animation is one Blender action
# on the rig named like the anim ("idle", "walk", ...); spec['actions'] lists the timeline frames to render.
#
# Pose dictionaries: {bone: {'r': (x, y, z) degrees (bone-local XYZ euler), 'l': (x, y, z) bone-local offset,
#                            's': scale number or (x, y, z)}}. Bones not mentioned go back to rest.
# Bone axes for the humanoid rig (Blender default roll): for bones hanging down (arms, legs) +X rotation swings the
# limb backward, -X forward; +Z rotation swings it toward -X (the model's right). For bones pointing up (spine, chest,
# head) +X leans forward, local Y rotation twists, +Z bends toward +X... see HUMAN_HELP in models/human.py.
import math

import bpy
from mathutils import Matrix, Vector


def armature(bones, name='rig'):
    """bones: list of (name, head, tail, parent or None, connect?). Returns the rig object (in object mode)."""
    arm = bpy.data.armatures.new(name)
    rig = bpy.data.objects.new(name, arm)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for b in bones:
        n, h, t, par = b[:4]
        eb = arm.edit_bones.new(n)
        eb.head = h
        eb.tail = t
        eb.roll = 0
        # pin the roll of (nearly) vertical bones: Blender's default roll flips near straight down, which would
        # make the same rotation swing an arm forward on one character and backward on another
        d = (Vector(t) - Vector(h)).normalized()
        if d.z < -0.7:
            eb.align_roll(Vector((0, 1, 0)))
        elif d.z > 0.7:
            eb.align_roll(Vector((0, -1, 0)))
        if par:
            eb.parent = arm.edit_bones[par]
            eb.use_connect = bool(b[4]) if len(b) > 4 else False
    bpy.ops.object.mode_set(mode='OBJECT')
    arm.display_type = 'STICK'
    rig.show_in_front = True
    for pb in rig.pose.bones:
        pb.rotation_mode = 'XYZ'
    return rig


def attach(ob, rig, bone):
    """Parent ob rigidly to a bone, keeping it where it is relative to the REST pose (constraints such as IK would
    otherwise already bend the bone and the part would be compensated for it)."""
    pp = rig.data.pose_position
    rig.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    mw = ob.matrix_world.copy()
    ob.parent = rig
    ob.parent_type = 'BONE'
    ob.parent_bone = bone
    bpy.context.view_layer.update()
    ob.matrix_world = mw
    bpy.context.view_layer.update()
    rig.data.pose_position = pp
    return ob


def ik(rig, bone, target, pole=None, chain=2, name='IK', pole_angle=-90):
    c = rig.pose.bones[bone].constraints.new('IK')
    c.name = name
    c.target = rig
    c.subtarget = target
    if pole:
        c.pole_target = rig
        c.pole_subtarget = pole
        c.pole_angle = math.radians(pole_angle)
    c.chain_count = chain
    return c


def new_action(rig, name, frames):
    """Create (or replace) action `name` on the rig and make it current. frames: the timeline frames to render."""
    old = bpy.data.actions.get(name)
    if old:
        bpy.data.actions.remove(old)
    act = bpy.data.actions.new(name)
    act.use_fake_user = True  # keep it in the .blend even while another action is assigned
    act['sd_frames'] = list(frames)
    if rig.animation_data is None:
        rig.animation_data_create()
    rig.animation_data.action = act
    return act


def key(rig, frame, pose, influence=None, interp='LINEAR'):
    """Set every bone to `pose` (rest for unmentioned bones) and keyframe it at `frame`.
    influence: {'<bone>/<constraint>': 0..1} keyed too (e.g. let go of the guitar: {'forearm.L/IK': 0})."""
    for pb in rig.pose.bones:
        p = pose.get(pb.name, {})
        r = p.get('r', (0, 0, 0))
        pb.rotation_euler = [math.radians(a) for a in r]
        pb.location = p.get('l', (0, 0, 0))
        s = p.get('s', 1)
        pb.scale = (s, s, s) if isinstance(s, (int, float)) else s
        pb.keyframe_insert('rotation_euler', frame=frame)
        pb.keyframe_insert('location', frame=frame)
        pb.keyframe_insert('scale', frame=frame)
    for pb in rig.pose.bones:
        for c in pb.constraints:
            k = pb.name + '/' + c.name
            c.influence = (influence or {}).get(k, 1.0)
            c.keyframe_insert('influence', frame=frame)
    return frame


def set_interpolation(action, mode='LINEAR'):
    try:
        curves = action.fcurves
    except AttributeError:  # Blender 4.4+: slotted actions keep curves in layers/strips/channelbags
        curves = []
        for layer in action.layers:
            for strip in layer.strips:
                for cb in strip.channelbags:
                    curves.extend(cb.fcurves)
    for fc in curves:
        for kp in fc.keyframe_points:
            kp.interpolation = mode


def actions_for(rig):
    return [a for a in bpy.data.actions if 'sd_frames' in a]


def use_action(rig, name):
    act = bpy.data.actions.get(name)
    if act is None:
        raise KeyError('no action "%s" in this .blend (actions: %s)' % (name, ', '.join(a.name for a in bpy.data.actions)))
    if rig.animation_data is None:
        rig.animation_data_create()
    rig.animation_data.action = act
    try:  # Blender 4.4+: pick the action's slot for this object
        if act.slots and rig.animation_data.action_slot is None:
            rig.animation_data.action_slot = act.slots[0]
    except AttributeError:
        pass
    return act

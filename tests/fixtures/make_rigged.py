# Builds a minimal "Steve-style" rigged model with NO sd_sprite property: an armature with a skinned body and two
# actions named the way a Mixamo import looks after renaming ("Idle", "Armature|Walking"). Used by
# tests/world-blender.js to check that blender/render.py works out frame size, frame counts and feet on its own.
#   python3 tests/fixtures/make_rigged.py <out.blend>
import math
import sys

import bpy

out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else sys.argv[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
arm = bpy.data.armatures.new('Armature')
rig = bpy.data.objects.new('Armature', arm)
sc.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
b = arm.edit_bones.new('Hips')
b.head, b.tail = (0, 0, 0.0), (0, 0, 0.45)
c = arm.edit_bones.new('Spine')
c.head, c.tail, c.parent = (0, 0, 0.45), (0, 0, 0.9), b
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.mesh.primitive_cylinder_add(radius=0.12, depth=0.9, location=(0, 0, 0.45))
body = bpy.context.object
mat = bpy.data.materials.new('skin')
mat.use_nodes = True
mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.6, 0.4, 0.3, 1)
body.data.materials.append(mat)
body.parent = rig
for name in ('Hips', 'Spine'):
    body.vertex_groups.new(name=name)
for v in body.data.vertices:
    body.vertex_groups['Spine' if v.co.z > 0 else 'Hips'].add([v.index], 1.0, 'REPLACE')
md = body.modifiers.new('Armature', 'ARMATURE')
md.object = rig
rig.animation_data_create()
for an, amp in (('Idle', 5), ('Armature|Walking', 25)):
    act = bpy.data.actions.new(an)
    act.use_fake_user = True
    rig.animation_data.action = act
    pb = rig.pose.bones['Spine']
    pb.rotation_mode = 'XYZ'
    for f, a in ((1, 0), (12, amp), (24, 0)):
        pb.rotation_euler = (math.radians(a), 0, 0)
        pb.keyframe_insert('rotation_euler', frame=f)
bpy.ops.wm.save_as_mainfile(filepath=out)

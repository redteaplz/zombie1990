"""
Blender 4.0 headless script to generate rigged, animated Low-Poly 3D characters (.blend + .glb)
in stylized PS1 / Signalis / Project Zomboid proportions:
  - survivor.glb (with backpack, crowbar, flashlight, and Idle/Walk/Run/Attack/Shove NLA actions)
  - zombie.glb (hunched silhouette, bloodstains, and Idle/Walk/Attack/Die NLA actions)

Characters face -Y in Blender so glTF export (+Y up) makes them face +Z in Three.js.
"""
import os
import sys
import math
import bpy
import bmesh
from mathutils import Vector, Euler


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_palette_mat(name, rows_of_colors):
    """
    rows_of_colors: list of rows, each row is list of (r, g, b) tuples of equal length.
    Each cell is 4x4 pixels with Nearest/Closest filtering.
    """
    num_rows = len(rows_of_colors)
    num_cols = len(rows_of_colors[0])
    img_w = num_cols * 4
    img_h = num_rows * 4
    img = bpy.data.images.new(name + "_Tex", width=img_w, height=img_h, alpha=False)

    pixels = []
    for r_idx in range(num_rows):
        row = rows_of_colors[r_idx]
        for _py in range(4):
            for col in row:
                for _px in range(4):
                    pixels.extend([col[0], col[1], col[2], 1.0])
    img.pixels = pixels
    tmp_path = f"/tmp/{name}_palette.png"
    img.filepath_raw = tmp_path
    img.file_format = 'PNG'
    img.save()
    img.pack()

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = 0.82
    bsdf.inputs["Metallic"].default_value = 0.08

    tex_node = nodes.new("ShaderNodeTexImage")
    tex_node.image = img
    tex_node.interpolation = 'Closest'
    links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def assign_bm_uv(bm, col_idx, num_cols, row_v=0.5):
    uv_layer = bm.loops.layers.uv.verify()
    u = (col_idx + 0.5) / num_cols
    for f in bm.faces:
        for loop in f.loops:
            loop[uv_layer].uv = (u, row_v)


def make_tapered_limb(name, r_top, r_bot, length, col_idx, num_cols, row_v, segs=7, bevel=0.012):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=segs,
        radius1=r_bot, radius2=r_top, depth=length,
    )
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector((0, 0, -length / 2)))
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect='EDGES', clamp_overlap=True)
    assign_bm_uv(bm, col_idx, num_cols, row_v)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def make_shaped_box(name, size, offset, col_idx, num_cols, row_v, bevel=0.02, taper_top=1.0, taper_bot=1.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    for v in bm.verts:
        if v.co.z > 0:
            v.co.x *= taper_top
            v.co.y *= taper_top
        else:
            v.co.x *= taper_bot
            v.co.y *= taper_bot
    bmesh.ops.translate(bm, verts=bm.verts, vec=Vector(offset))
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect='EDGES', clamp_overlap=True)
    assign_bm_uv(bm, col_idx, num_cols, row_v)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def tag_bone_group(obj, bone_name, part_list):
    vg = obj.vertex_groups.new(name=bone_name)
    vg.add(range(len(obj.data.vertices)), 1.0, 'REPLACE')
    part_list.append(obj)


def create_armature():
    arm_data = bpy.data.armatures.new("CharArmature")
    arm_obj = bpy.data.objects.new("CharArmature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='EDIT')

    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent=None):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if parent:
            b.parent = eb[parent]
        return b

    add_bone("root",       (0, 0, 0.0),   (0, 0, 0.20))
    add_bone("pelvis",     (0, 0, 0.90),  (0, 0, 1.04), "root")
    add_bone("spine",      (0, 0, 1.04),  (0, 0, 1.42), "pelvis")
    add_bone("head",       (0, 0, 1.44),  (0, 0, 1.72), "spine")

    add_bone("upper_arm_L", ( 0.25, 0, 1.38), ( 0.27, 0, 1.10), "spine")
    add_bone("forearm_L",   ( 0.27, 0, 1.10), ( 0.27, 0, 0.82), "upper_arm_L")

    add_bone("upper_arm_R", (-0.25, 0, 1.38), (-0.27, 0, 1.10), "spine")
    add_bone("forearm_R",   (-0.27, 0, 1.10), (-0.27, 0, 0.82), "upper_arm_R")

    add_bone("thigh_L", ( 0.11, 0, 0.90), ( 0.11, 0, 0.48), "pelvis")
    add_bone("shin_L",  ( 0.11, 0, 0.48), ( 0.11, 0, 0.08), "thigh_L")

    add_bone("thigh_R", (-0.11, 0, 0.90), (-0.11, 0, 0.48), "pelvis")
    add_bone("shin_R",  (-0.11, 0, 0.48), (-0.11, 0, 0.08), "thigh_R")

    bpy.ops.object.mode_set(mode='OBJECT')
    return arm_obj


def build_character_meshes(arm_obj, is_zombie: bool):
    # Slot indices:
    # 0: skin, 1: jacket, 2: shirt, 3: pants, 4: boots, 5: hair, 6: eye, 7: blood/pack, 8: metal, 9: crowbar_tip, 10: flash_body, 11: flash_lens
    if is_zombie:
        # 4 rows of zombie clothing variants in 1 texture!
        rows = [
            # Row 0: Red flannel + dark jeans
            [(0.48, 0.56, 0.44), (0.42, 0.17, 0.16), (0.30, 0.28, 0.25), (0.15, 0.19, 0.24), (0.09, 0.08, 0.07), (0.12, 0.11, 0.10), (0.82, 0.92, 0.58), (0.42, 0.05, 0.05)],
            # Row 1: Faded blue denim + khaki pants
            [(0.50, 0.57, 0.46), (0.20, 0.28, 0.38), (0.42, 0.39, 0.34), (0.28, 0.25, 0.19), (0.10, 0.09, 0.08), (0.20, 0.16, 0.12), (0.82, 0.92, 0.58), (0.42, 0.05, 0.05)],
            # Row 2: Mustard/olive work shirt + charcoal pants
            [(0.45, 0.53, 0.42), (0.38, 0.35, 0.23), (0.26, 0.24, 0.22), (0.14, 0.15, 0.16), (0.08, 0.08, 0.08), (0.09, 0.09, 0.10), (0.82, 0.92, 0.58), (0.42, 0.05, 0.05)],
            # Row 3: Medical/utility teal + grey slacks
            [(0.51, 0.58, 0.48), (0.18, 0.31, 0.28), (0.35, 0.35, 0.35), (0.22, 0.23, 0.25), (0.10, 0.09, 0.09), (0.16, 0.13, 0.11), (0.82, 0.92, 0.58), (0.42, 0.05, 0.05)],
        ]
        # Note: in glTF (flipY=false), UV v=0 samples top of PNG or bottom depending on orientation;
        # Blender's UV v=0.125 maps cleanly to Row 0, and shifting offset.y by 0.25 steps through all 4 rows!
        mat = make_palette_mat("ZombiePaletteMat", rows)
        ncol = 8
        row_v = 0.125
    else:
        rows = [[
            (0.78, 0.61, 0.49),  # 0: skin
            (0.25, 0.33, 0.23),  # 1: jacket (1990s olive)
            (0.52, 0.46, 0.38),  # 2: shirt / bedroll
            (0.17, 0.23, 0.32),  # 3: jeans
            (0.14, 0.10, 0.07),  # 4: boots
            (0.15, 0.11, 0.08),  # 5: hair
            (0.08, 0.09, 0.10),  # 6: eye
            (0.32, 0.23, 0.16),  # 7: backpack
            (0.46, 0.49, 0.54),  # 8: crowbar steel
            (0.65, 0.16, 0.14),  # 9: crowbar red tip
            (0.12, 0.13, 0.15),  # 10: flashlight body
            (1.00, 0.95, 0.78),  # 11: flashlight lens
        ]]
        mat = make_palette_mat("SurvivorPaletteMat", rows)
        ncol = 12
        row_v = 0.5

    parts = []

    def apply_loc_rot(obj):
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Pelvis
    pelvis = make_shaped_box("Pelvis", (0.34, 0.21, 0.17), (0, 0, 0.94), 3, ncol, row_v, bevel=0.025, taper_top=1.02, taper_bot=0.95)
    tag_bone_group(pelvis, "pelvis", parts)

    # Torso
    torso = make_shaped_box("Torso", (0.40, 0.24, 0.42), (0, 0, 1.22), 1, ncol, row_v, bevel=0.03, taper_top=1.08, taper_bot=0.88)
    tag_bone_group(torso, "spine", parts)

    # Inner Shirt
    shirt = make_shaped_box("ShirtFront", (0.14, 0.04, 0.36), (0, -0.115, 1.22), 2, ncol, row_v, bevel=0.008)
    tag_bone_group(shirt, "spine", parts)

    # Collar
    collar = make_shaped_box("Collar", (0.24, 0.20, 0.07), (0, 0.01, 1.43), 1, ncol, row_v, bevel=0.015)
    tag_bone_group(collar, "spine", parts)

    if is_zombie:
        blood = make_shaped_box("ChestBlood", (0.16, 0.03, 0.18), (0.03, -0.125, 1.18), 7, ncol, row_v, bevel=0.006)
        tag_bone_group(blood, "spine", parts)
    else:
        pack = make_shaped_box("Backpack", (0.30, 0.17, 0.36), (0, 0.18, 1.22), 7, ncol, row_v, bevel=0.03, taper_top=0.92)
        tag_bone_group(pack, "spine", parts)
        bedroll = make_tapered_limb("Bedroll", 0.06, 0.06, 0.32, 2, ncol, row_v, segs=7, bevel=0.01)
        bedroll.location = (0.16, 0.18, 1.43)
        bedroll.rotation_euler = (0, math.pi / 2, 0)
        apply_loc_rot(bedroll)
        tag_bone_group(bedroll, "spine", parts)

    # Head, Hair, Eyes
    head = make_shaped_box("Head", (0.21, 0.22, 0.24), (0, -0.01, 1.58), 0, ncol, row_v, bevel=0.04, taper_top=1.04, taper_bot=0.84)
    tag_bone_group(head, "head", parts)

    hair = make_shaped_box("Hair", (0.23, 0.24, 0.11), (0, 0.01, 1.66), 5, ncol, row_v, bevel=0.03, taper_top=0.92)
    tag_bone_group(hair, "head", parts)

    for sx in (-0.048, 0.048):
        eye = make_shaped_box(f"Eye_{sx}", (0.032, 0.025, 0.024), (sx, -0.112, 1.59), 6, ncol, row_v, bevel=0.004)
        tag_bone_group(eye, "head", parts)

    # Arms
    def add_arm(side_label, x_pos, upper_bone, lower_bone):
        ua = make_tapered_limb(f"UpperArm_{side_label}", 0.072, 0.058, 0.30, 1, ncol, row_v, segs=7, bevel=0.012)
        ua.location = (x_pos, 0, 1.40)
        apply_loc_rot(ua)
        tag_bone_group(ua, upper_bone, parts)

        fa_col = 0 if is_zombie else 1
        fa = make_tapered_limb(f"Forearm_{side_label}", 0.056, 0.046, 0.27, fa_col, ncol, row_v, segs=7, bevel=0.01)
        fa.location = (x_pos * 1.05, 0, 1.11)
        apply_loc_rot(fa)
        tag_bone_group(fa, lower_bone, parts)

        hand = make_shaped_box(f"Hand_{side_label}", (0.07, 0.08, 0.09), (x_pos * 1.05, -0.01, 0.82), 0, ncol, row_v, bevel=0.014)
        tag_bone_group(hand, lower_bone, parts)

    add_arm("L",  0.255, "upper_arm_L", "forearm_L")
    add_arm("R", -0.255, "upper_arm_R", "forearm_R")

    if not is_zombie:
        cb_shaft = make_shaped_box("CrowbarShaft", (0.032, 0.62, 0.032), (-0.27, -0.26, 0.81), 8, ncol, row_v, bevel=0.005)
        tag_bone_group(cb_shaft, "forearm_R", parts)
        cb_hook = make_shaped_box("CrowbarHook", (0.038, 0.12, 0.10), (-0.27, -0.58, 0.84), 9, ncol, row_v, bevel=0.008)
        tag_bone_group(cb_hook, "forearm_R", parts)

        fl_body = make_shaped_box("Flashlight", (0.055, 0.22, 0.055), (0.27, -0.10, 0.82), 10, ncol, row_v, bevel=0.01)
        tag_bone_group(fl_body, "forearm_L", parts)
        fl_lens = make_shaped_box("FlashlightLens", (0.05, 0.02, 0.05), (0.27, -0.21, 0.82), 11, ncol, row_v, bevel=0.004)
        tag_bone_group(fl_lens, "forearm_L", parts)

    # Legs
    def add_leg(side_label, x_pos, thigh_bone, shin_bone):
        th = make_tapered_limb(f"Thigh_{side_label}", 0.088, 0.070, 0.44, 3, ncol, row_v, segs=7, bevel=0.014)
        th.location = (x_pos, 0, 0.92)
        apply_loc_rot(th)
        tag_bone_group(th, thigh_bone, parts)

        sh = make_tapered_limb(f"Shin_{side_label}", 0.068, 0.055, 0.41, 3, ncol, row_v, segs=7, bevel=0.012)
        sh.location = (x_pos, 0, 0.49)
        apply_loc_rot(sh)
        tag_bone_group(sh, shin_bone, parts)

        boot = make_shaped_box(f"Boot_{side_label}", (0.11, 0.21, 0.11), (x_pos, -0.04, 0.055), 4, ncol, row_v, bevel=0.018)
        tag_bone_group(boot, shin_bone, parts)

    add_leg("L",  0.11, "thigh_L", "shin_L")
    add_leg("R", -0.11, "thigh_R", "shin_R")

    # JOIN ALL PARTS INTO 1 SINGLE SKINNED MESH (1 DRAW CALL!)
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()

    merged = bpy.context.view_layer.objects.active
    merged.name = "ZombieMesh" if is_zombie else "SurvivorMesh"
    merged.data.name = merged.name
    merged.data.materials.clear()
    merged.data.materials.append(mat)

    mod = merged.modifiers.new(name="Armature", type='ARMATURE')
    mod.object = arm_obj
    merged.parent = arm_obj


def add_action(arm_obj, action_name, fps, frame_poses):
    """
    Creates an Action and pushes it onto an NLA track so glTF exports every clip cleanly.
    frame_poses: dict[frame_int, dict[bone_name, (rot_deg_tuple, optional_loc_tuple)]]
    """
    action = bpy.data.actions.new(name=action_name)
    arm_obj.animation_data_create()
    arm_obj.animation_data.action = action

    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='POSE')

    for pb in arm_obj.pose.bones:
        pb.rotation_mode = 'XYZ'
        pb.rotation_euler = (0, 0, 0)
        pb.location = (0, 0, 0)

    for frame, bone_map in sorted(frame_poses.items()):
        bpy.context.scene.frame_set(frame)
        for pb in arm_obj.pose.bones:
            pb.rotation_euler = (0, 0, 0)
            pb.location = (0, 0, 0)
        for bname, vals in bone_map.items():
            pb = arm_obj.pose.bones[bname]
            rot_deg = vals[0]
            pb.rotation_euler = tuple(math.radians(a) for a in rot_deg)
            pb.keyframe_insert(data_path="rotation_euler", frame=frame)
            if len(vals) > 1 and vals[1] is not None:
                pb.location = vals[1]
                pb.keyframe_insert(data_path="location", frame=frame)
        # Ensure pelvis/spine stay keyed cleanly even if zeroed
        for pb in arm_obj.pose.bones:
            if pb.name not in bone_map:
                pb.keyframe_insert(data_path="rotation_euler", frame=frame)

    bpy.ops.object.mode_set(mode='OBJECT')
    track = arm_obj.animation_data.nla_tracks.new()
    track.name = action_name
    strip = track.strips.new(action_name, int(min(frame_poses.keys())), action)
    strip.name = action_name
    arm_obj.animation_data.action = None


def build_survivor_animations(arm_obj):
    # Note: In Blender edit-bone local space for downward-pointing limb bones (Z along bone? Actually Y is along bone):
    # X rotation pitches limbs forward/backward! Positive X swings downward bone forward (-Y) or backward (+Y).
    # Let's keep rotations clean and expressive around local X (pitch), Y (twist), Z (swing).

    # 1. Idle (24 fps, 48 frames = 2.0s loop)
    add_action(arm_obj, "Idle", 24, {
        1:  {"spine": ((4, 0, 0),), "upper_arm_L": ((-32, 0, -8),), "forearm_L": ((-38, 0, 0),), "upper_arm_R": ((-18, 0, 8),), "forearm_R": ((-28, 0, 0),), "pelvis": ((0, 0, 0), (0, 0, 0))},
        24: {"spine": ((7, 0, 0),), "upper_arm_L": ((-36, 0, -8),), "forearm_L": ((-40, 0, 0),), "upper_arm_R": ((-22, 0, 8),), "forearm_R": ((-30, 0, 0),), "pelvis": ((0, 0, 0), (0, 0, -0.02))},
        48: {"spine": ((4, 0, 0),), "upper_arm_L": ((-32, 0, -8),), "forearm_L": ((-38, 0, 0),), "upper_arm_R": ((-18, 0, 8),), "forearm_R": ((-28, 0, 0),), "pelvis": ((0, 0, 0), (0, 0, 0))},
    })

    # 2. Walk (24 fps, 24 frames = 1.0s cycle)
    add_action(arm_obj, "Walk", 24, {
        1:  {
            "pelvis": ((0, 0, 4), (0, 0, 0.0)),
            "spine": ((8, 0, -6),),
            "thigh_L": ((-28, 0, 0),), "shin_L": ((12, 0, 0),),
            "thigh_R": ((26, 0, 0),),  "shin_R": ((24, 0, 0),),
            "upper_arm_L": ((-38, 0, -6),), "forearm_L": ((-35, 0, 0),),
            "upper_arm_R": ((-28, 0, 8),),  "forearm_R": ((-24, 0, 0),),
        },
        7:  {
            "pelvis": ((0, 0, 0), (0, 0, 0.045)),
            "spine": ((6, 0, 0),),
            "thigh_L": ((0, 0, 0),),  "shin_L": ((6, 0, 0),),
            "thigh_R": ((-8, 0, 0),), "shin_R": ((42, 0, 0),),
            "upper_arm_L": ((-34, 0, -6),), "forearm_L": ((-36, 0, 0),),
            "upper_arm_R": ((-14, 0, 8),),  "forearm_R": ((-28, 0, 0),),
        },
        13: {
            "pelvis": ((0, 0, -4), (0, 0, 0.0)),
            "spine": ((8, 0, 6),),
            "thigh_L": ((26, 0, 0),),  "shin_L": ((24, 0, 0),),
            "thigh_R": ((-28, 0, 0),), "shin_R": ((12, 0, 0),),
            "upper_arm_L": ((-30, 0, -6),), "forearm_L": ((-38, 0, 0),),
            "upper_arm_R": ((12, 0, 8),),   "forearm_R": ((-18, 0, 0),),
        },
        19: {
            "pelvis": ((0, 0, 0), (0, 0, 0.045)),
            "spine": ((6, 0, 0),),
            "thigh_L": ((-8, 0, 0),), "shin_L": ((42, 0, 0),),
            "thigh_R": ((0, 0, 0),),  "shin_R": ((6, 0, 0),),
            "upper_arm_L": ((-35, 0, -6),), "forearm_L": ((-36, 0, 0),),
            "upper_arm_R": ((-14, 0, 8),),  "forearm_R": ((-26, 0, 0),),
        },
        25: {
            "pelvis": ((0, 0, 4), (0, 0, 0.0)),
            "spine": ((8, 0, -6),),
            "thigh_L": ((-28, 0, 0),), "shin_L": ((12, 0, 0),),
            "thigh_R": ((26, 0, 0),),  "shin_R": ((24, 0, 0),),
            "upper_arm_L": ((-38, 0, -6),), "forearm_L": ((-35, 0, 0),),
            "upper_arm_R": ((-28, 0, 8),),  "forearm_R": ((-24, 0, 0),),
        },
    })

    # 3. Run (24 fps, 16 frames = 0.66s sprint cycle)
    add_action(arm_obj, "Run", 24, {
        1:  {
            "pelvis": ((8, 0, 8), (0, 0, -0.02)),
            "spine": ((18, 0, -10),),
            "thigh_L": ((-48, 0, 0),), "shin_L": ((20, 0, 0),),
            "thigh_R": ((42, 0, 0),),  "shin_R": ((52, 0, 0),),
            "upper_arm_L": ((-42, 0, -8),), "forearm_L": ((-45, 0, 0),),
            "upper_arm_R": ((-44, 0, 10),), "forearm_R": ((-40, 0, 0),),
        },
        5:  {
            "pelvis": ((6, 0, 0), (0, 0, 0.07)),
            "spine": ((15, 0, 0),),
            "thigh_L": ((-10, 0, 0),), "shin_L": ((12, 0, 0),),
            "thigh_R": ((-18, 0, 0),), "shin_R": ((68, 0, 0),),
            "upper_arm_L": ((-32, 0, -8),), "forearm_L": ((-48, 0, 0),),
            "upper_arm_R": ((-8, 0, 10),),  "forearm_R": ((-42, 0, 0),),
        },
        9:  {
            "pelvis": ((8, 0, -8), (0, 0, -0.02)),
            "spine": ((18, 0, 10),),
            "thigh_L": ((42, 0, 0),),  "shin_L": ((52, 0, 0),),
            "thigh_R": ((-48, 0, 0),), "shin_R": ((20, 0, 0),),
            "upper_arm_L": ((-26, 0, -8),), "forearm_L": ((-45, 0, 0),),
            "upper_arm_R": ((30, 0, 10),),  "forearm_R": ((-30, 0, 0),),
        },
        13: {
            "pelvis": ((6, 0, 0), (0, 0, 0.07)),
            "spine": ((15, 0, 0),),
            "thigh_L": ((-18, 0, 0),), "shin_L": ((68, 0, 0),),
            "thigh_R": ((-10, 0, 0),), "shin_R": ((12, 0, 0),),
            "upper_arm_L": ((-36, 0, -8),), "forearm_L": ((-48, 0, 0),),
            "upper_arm_R": ((-12, 0, 10),), "forearm_R": ((-42, 0, 0),),
        },
        17: {
            "pelvis": ((8, 0, 8), (0, 0, -0.02)),
            "spine": ((18, 0, -10),),
            "thigh_L": ((-48, 0, 0),), "shin_L": ((20, 0, 0),),
            "thigh_R": ((42, 0, 0),),  "shin_R": ((52, 0, 0),),
            "upper_arm_L": ((-42, 0, -8),), "forearm_L": ((-45, 0, 0),),
            "upper_arm_R": ((-44, 0, 10),), "forearm_R": ((-40, 0, 0),),
        },
    })

    # 4. Attack (24 fps, 12 frames = 0.5s punchy crowbar swing!)
    add_action(arm_obj, "Attack", 24, {
        1:  {
            "spine": ((6, 0, 0),),
            "upper_arm_R": ((-18, 0, 8),), "forearm_R": ((-28, 0, 0),),
            "upper_arm_L": ((-32, 0, -8),), "forearm_L": ((-38, 0, 0),),
        },
        4:  {  # Wind-up back & right
            "pelvis": ((0, 0, -12), (0, 0, -0.03)),
            "spine": ((4, 0, -28),),
            "upper_arm_R": ((-128, 0, 32),), "forearm_R": ((-42, 0, 0),),
            "upper_arm_L": ((-25, 0, -18),), "forearm_L": ((-40, 0, 0),),
        },
        7:  {  # Impact strike diagonal across front
            "pelvis": ((6, 0, 16), (0, 0, -0.05)),
            "spine": ((22, 0, 34),),
            "upper_arm_R": ((-42, 0, -42),), "forearm_R": ((-12, 0, 0),),
            "upper_arm_L": ((18, 0, -24),),  "forearm_L": ((-30, 0, 0),),
        },
        10: {  # Follow-through
            "pelvis": ((4, 0, 10), (0, 0, -0.02)),
            "spine": ((14, 0, 22),),
            "upper_arm_R": ((-26, 0, -32),), "forearm_R": ((-18, 0, 0),),
            "upper_arm_L": ((-18, 0, -12),), "forearm_L": ((-34, 0, 0),),
        },
        13: {  # Recover
            "spine": ((4, 0, 0),),
            "upper_arm_R": ((-18, 0, 8),), "forearm_R": ((-28, 0, 0),),
            "upper_arm_L": ((-32, 0, -8),), "forearm_L": ((-38, 0, 0),),
        },
    })

    # 5. Shove (24 fps, 12 frames = 0.5s two-handed push)
    add_action(arm_obj, "Shove", 24, {
        1:  {"spine": ((4, 0, 0),), "upper_arm_L": ((-30, 0, -8),), "upper_arm_R": ((-24, 0, 8),)},
        4:  {
            "spine": ((24, 0, 0),),
            "upper_arm_L": ((-92, 0, 10),), "forearm_L": ((-8, 0, 0),),
            "upper_arm_R": ((-92, 0, -10),), "forearm_R": ((-8, 0, 0),),
        },
        8:  {
            "spine": ((16, 0, 0),),
            "upper_arm_L": ((-78, 0, 6),), "forearm_L": ((-18, 0, 0),),
            "upper_arm_R": ((-78, 0, -6),), "forearm_R": ((-18, 0, 0),),
        },
        13: {"spine": ((4, 0, 0),), "upper_arm_L": ((-30, 0, -8),), "upper_arm_R": ((-24, 0, 8),)},
    })


def build_zombie_animations(arm_obj):
    # 1. Idle (eerie hunched sway)
    add_action(arm_obj, "Idle", 24, {
        1:  {
            "spine": ((18, 6, -4),), "head": ((-10, -12, 8),),
            "upper_arm_L": ((-68, 0, -10),), "forearm_L": ((-28, 0, 0),),
            "upper_arm_R": ((-58, 0, 12),),  "forearm_R": ((-36, 0, 0),),
        },
        24: {
            "spine": ((22, -6, 5),), "head": ((-6, 10, -6),),
            "upper_arm_L": ((-62, 0, -6),),  "forearm_L": ((-34, 0, 0),),
            "upper_arm_R": ((-70, 0, 8),),   "forearm_R": ((-22, 0, 0),),
        },
        48: {
            "spine": ((18, 6, -4),), "head": ((-10, -12, 8),),
            "upper_arm_L": ((-68, 0, -10),), "forearm_L": ((-28, 0, 0),),
            "upper_arm_R": ((-58, 0, 12),),  "forearm_R": ((-36, 0, 0),),
        },
    })

    # 2. Walk (asymmetric shambling lurch with outstretched reaching arms)
    add_action(arm_obj, "Walk", 24, {
        1:  {
            "pelvis": ((4, 5, 8), (0, 0, 0.0)),
            "spine": ((24, 8, -10),), "head": ((-14, -10, 6),),
            "thigh_L": ((-26, 0, 0),), "shin_L": ((14, 0, 0),),
            "thigh_R": ((18, 0, 0),),  "shin_R": ((12, 0, 0),),
            "upper_arm_L": ((-86, 0, -8),), "forearm_L": ((-16, 0, 0),),
            "upper_arm_R": ((-72, 0, 10),), "forearm_R": ((-24, 0, 0),),
        },
        9:  {
            "pelvis": ((2, -2, 0), (0, 0, 0.05)),
            "spine": ((20, -4, 2),), "head": ((-12, 4, -4),),
            "thigh_L": ((0, 0, 0),),   "shin_L": ((8, 0, 0),),
            "thigh_R": ((-6, 0, 0),),  "shin_R": ((32, 0, 0),),
            "upper_arm_L": ((-78, 0, -6),), "forearm_L": ((-22, 0, 0),),
            "upper_arm_R": ((-84, 0, 8),),  "forearm_R": ((-18, 0, 0),),
        },
        17: {
            "pelvis": ((4, -6, -8), (0, 0, -0.02)),
            "spine": ((26, -10, 10),), "head": ((-16, 12, -8),),
            "thigh_L": ((22, 0, 0),),  "shin_L": ((20, 0, 0),),
            "thigh_R": ((-22, 0, 0),), "shin_R": ((10, 0, 0),),
            "upper_arm_L": ((-72, 0, -10),), "forearm_L": ((-26, 0, 0),),
            "upper_arm_R": ((-88, 0, 8),),   "forearm_R": ((-14, 0, 0),),
        },
        25: {
            "pelvis": ((2, 2, 0), (0, 0, 0.04)),
            "spine": ((20, 4, -2),), "head": ((-12, -4, 4),),
            "thigh_L": ((-8, 0, 0),), "shin_L": ((34, 0, 0),),
            "thigh_R": ((0, 0, 0),),  "shin_R": ((8, 0, 0),),
            "upper_arm_L": ((-82, 0, -8),), "forearm_L": ((-18, 0, 0),),
            "upper_arm_R": ((-76, 0, 10),), "forearm_R": ((-22, 0, 0),),
        },
        33: {
            "pelvis": ((4, 5, 8), (0, 0, 0.0)),
            "spine": ((24, 8, -10),), "head": ((-14, -10, 6),),
            "thigh_L": ((-26, 0, 0),), "shin_L": ((14, 0, 0),),
            "thigh_R": ((18, 0, 0),),  "shin_R": ((12, 0, 0),),
            "upper_arm_L": ((-86, 0, -8),), "forearm_L": ((-16, 0, 0),),
            "upper_arm_R": ((-72, 0, 10),), "forearm_R": ((-24, 0, 0),),
        },
    })

    # 3. Attack (lunging double-arm swipe)
    add_action(arm_obj, "Attack", 24, {
        1:  {
            "spine": ((20, 0, 0),),
            "upper_arm_L": ((-80, 0, -8),), "upper_arm_R": ((-80, 0, 8),),
        },
        6:  {
            "spine": ((8, 0, 0),),
            "upper_arm_L": ((-132, 0, -18),), "forearm_L": ((-26, 0, 0),),
            "upper_arm_R": ((-132, 0, 18),),  "forearm_R": ((-26, 0, 0),),
        },
        11: {
            "spine": ((36, 0, 0),), "head": ((-18, 0, 0),),
            "upper_arm_L": ((-45, 0, 12),), "forearm_L": ((-18, 0, 0),),
            "upper_arm_R": ((-45, 0, -12),), "forearm_R": ((-18, 0, 0),),
        },
        18: {
            "spine": ((20, 0, 0),),
            "upper_arm_L": ((-80, 0, -8),), "upper_arm_R": ((-80, 0, 8),),
        },
    })

    # 4. Die (collapse backward onto the ground)
    add_action(arm_obj, "Die", 24, {
        1:  {
            "pelvis": ((0, 0, 0), (0, 0, 0)),
            "spine": ((18, 0, 0),),
            "upper_arm_L": ((-75, 0, -10),), "upper_arm_R": ((-75, 0, 10),),
        },
        7:  {
            "pelvis": ((-38, 8, 0), (0, 0.2, -0.35)),
            "spine": ((-18, 0, 10),), "head": ((-20, 0, 0),),
            "thigh_L": ((-18, 0, -8),), "shin_L": ((38, 0, 0),),
            "thigh_R": ((-10, 0, 8),),  "shin_R": ((26, 0, 0),),
            "upper_arm_L": ((-115, 0, -35),), "upper_arm_R": ((-105, 0, 40),),
        },
        14: {
            "pelvis": ((-88, 6, 4), (0, 0.55, -0.80)),
            "spine": ((4, 0, 6),), "head": ((10, 0, -12),),
            "thigh_L": ((6, 0, -14),), "shin_L": ((12, 0, 0),),
            "thigh_R": ((4, 0, 16),),  "shin_R": ((8, 0, 0),),
            "upper_arm_L": ((-24, 0, -58),), "forearm_L": ((-12, 0, 0),),
            "upper_arm_R": ((-18, 0, 62),),  "forearm_R": ((-16, 0, 0),),
        },
    })


def build_role(role: str):
    is_zombie = role == "zombie"
    out_glb = os.path.abspath(f"public/models/{role}.glb")
    out_blend = os.path.abspath(f"assets/blend/{role}.blend")
    os.makedirs(os.path.dirname(out_glb), exist_ok=True)
    os.makedirs(os.path.dirname(out_blend), exist_ok=True)

    clear_scene()
    bpy.context.scene.render.fps = 24

    arm_obj = create_armature()
    build_character_meshes(arm_obj, is_zombie)
    if is_zombie:
        build_zombie_animations(arm_obj)
    else:
        build_survivor_animations(arm_obj)

    bpy.ops.wm.save_as_mainfile(filepath=out_blend)
    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format='GLB',
        export_yup=True,
        export_animations=True,
        export_nla_strips=True,
        export_force_sampling=True,
    )
    print(f"Exported {out_glb} and {out_blend}")


if __name__ == "__main__":
    role = "survivor"
    if "--" in sys.argv:
        idx = sys.argv.index("--")
        if idx + 1 < len(sys.argv):
            role = sys.argv[idx + 1]
    build_role(role)

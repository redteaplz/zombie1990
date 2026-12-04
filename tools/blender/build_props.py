"""
Blender 4.0 headless script to generate optimized single-mesh street props (.blend + .glb).
Each prop (StreetLamp, Dumpster, BurnBarrel) is merged into 1 single Mesh using a shared palette texture (1 Draw Call each).
"""
import os
import math
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

OUT_GLB = os.path.abspath("public/models/street_props.glb")
OUT_BLEND = os.path.abspath("assets/blend/street_props.blend")
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
os.makedirs(os.path.dirname(OUT_BLEND), exist_ok=True)

PALETTE = [
    (0.14, 0.16, 0.18),  # 0: Dark iron
    (1.00, 0.80, 0.40),  # 1: Sodium warm lens
    (0.14, 0.25, 0.18),  # 2: Dumpster green
    (0.08, 0.08, 0.09),  # 3: Dumpster black plastic lid
    (0.28, 0.16, 0.12),  # 4: Rusty burn barrel
]


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_palette_mat(name, colors):
    n = len(colors)
    img = bpy.data.images.new(name + "_Tex", width=n * 4, height=4, alpha=False)
    pixels = []
    for _y in range(4):
        for col in colors:
            for _x in range(4):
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
    bsdf.inputs["Roughness"].default_value = 0.72
    bsdf.inputs["Metallic"].default_value = 0.35

    tex_node = nodes.new("ShaderNodeTexImage")
    tex_node.image = img
    tex_node.interpolation = 'Closest'
    links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def append_bm(target_bm, part_bm, matrix, color_idx, total_colors):
    bmesh.ops.transform(part_bm, matrix=matrix, verts=part_bm.verts)
    uv_layer = part_bm.loops.layers.uv.verify()
    u = (color_idx + 0.5) / total_colors
    for f in part_bm.faces:
        for loop in f.loops:
            loop[uv_layer].uv = (u, 0.5)
    mesh_tmp = bpy.data.meshes.new("_tmp")
    part_bm.to_mesh(mesh_tmp)
    part_bm.free()
    target_bm.from_mesh(mesh_tmp)
    bpy.data.meshes.remove(mesh_tmp)


def finalize_prop(name, bm, mat, loc=(0, 0, 0)):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    obj.location = loc
    bpy.context.collection.objects.link(obj)
    return obj


def build_props():
    clear_scene()
    mat = make_palette_mat("PropsPaletteMat", PALETTE)
    ncol = len(PALETTE)

    # 1. StreetLamp (1 merged mesh!)
    lamp_bm = bmesh.new()

    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=0.22, radius2=0.13, depth=0.65)
    append_bm(lamp_bm, bm, Matrix.Translation((0, 0, 0.325)), 0, ncol)

    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=0.11, radius2=0.07, depth=4.6)
    append_bm(lamp_bm, bm, Matrix.Translation((0, 0, 2.85)), 0, ncol)

    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.055, radius2=0.045, depth=1.35)
    append_bm(lamp_bm, bm, Matrix.Translation((0.58, 0, 5.25)) @ Euler((0, math.radians(78), 0)).to_matrix().to_4x4(), 0, ncol)

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector((0.62, 0.30, 0.14)), verts=bm.verts)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.03, segments=1, affect='EDGES', clamp_overlap=True)
    append_bm(lamp_bm, bm, Matrix.Translation((1.28, 0, 5.36)), 0, ncol)

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector((0.46, 0.20, 0.06)), verts=bm.verts)
    append_bm(lamp_bm, bm, Matrix.Translation((1.28, 0, 5.28)), 1, ncol)

    finalize_prop("StreetLamp", lamp_bm, mat, (0, 0, 0))

    # 2. Dumpster (1 merged mesh!)
    dump_bm = bmesh.new()
    bm = bmesh.new()
    v = [
        bm.verts.new((-1.05, -0.62, 0.08)),
        bm.verts.new(( 1.05, -0.62, 0.08)),
        bm.verts.new(( 1.05,  0.62, 0.08)),
        bm.verts.new((-1.05,  0.62, 0.08)),
        bm.verts.new((-1.10, -0.68, 1.32)),
        bm.verts.new(( 1.10, -0.68, 1.32)),
        bm.verts.new(( 1.10,  0.68, 1.04)),
        bm.verts.new((-1.10,  0.68, 1.04)),
    ]
    bm.faces.new((v[0], v[3], v[2], v[1]))
    bm.faces.new((v[4], v[5], v[6], v[7]))
    bm.faces.new((v[0], v[1], v[5], v[4]))
    bm.faces.new((v[1], v[2], v[6], v[5]))
    bm.faces.new((v[2], v[3], v[7], v[6]))
    bm.faces.new((v[3], v[0], v[4], v[7]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.03, segments=1, affect='EDGES', clamp_overlap=True)
    append_bm(dump_bm, bm, Matrix.Identity(4), 2, ncol)

    for sx in (-0.52, 0.52):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=Vector((0.98, 1.34, 0.08)), verts=bm.verts)
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.015, segments=1, affect='EDGES', clamp_overlap=True)
        xf = Matrix.Translation((sx, 0, 1.21)) @ Euler((math.radians(11.5), 0, 0)).to_matrix().to_4x4()
        append_bm(dump_bm, bm, xf, 3, ncol)

    finalize_prop("Dumpster", dump_bm, mat, (4, 0, 0))

    # 3. BurnBarrel (1 merged mesh!)
    barrel_bm = bmesh.new()
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=0.40, radius2=0.40, depth=1.02)
    append_bm(barrel_bm, bm, Matrix.Translation((0, 0, 0.51)), 4, ncol)
    for rz in (0.04, 0.36, 0.68, 0.99):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=0.43, radius2=0.43, depth=0.05)
        append_bm(barrel_bm, bm, Matrix.Translation((0, 0, rz)), 0, ncol)

    finalize_prop("BurnBarrel", barrel_bm, mat, (8, 0, 0))

    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format='GLB', export_yup=True)
    print(f"Exported optimized single-mesh props {OUT_GLB}")


if __name__ == "__main__":
    build_props()

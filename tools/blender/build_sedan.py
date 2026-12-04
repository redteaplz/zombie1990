"""
Blender 4.0 headless script to generate an optimized Low-Poly 1990s Sedan (.blend + .glb).
Optimized into just 2 merged meshes (2 Draw Calls total instead of 22):
  1. CarPaintBody (tintable body & cabin panels)
  2. CarDetails (palette-textured glass, bumpers, grille, lights, tires, rims)
"""
import os
import math
import bpy
import bmesh
from mathutils import Vector, Matrix

OUT_GLB = os.path.abspath("public/models/sedan1990.glb")
OUT_BLEND = os.path.abspath("assets/blend/sedan1990.blend")
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
os.makedirs(os.path.dirname(OUT_BLEND), exist_ok=True)

# Palette colors (sRGB linear approximations in Blender)
PALETTE = [
    (0.09, 0.10, 0.11),  # 0: Dark trim / bumper
    (0.10, 0.15, 0.20),  # 1: Tinted window glass
    (0.05, 0.05, 0.06),  # 2: Rubber tire
    (0.62, 0.65, 0.68),  # 3: Alloy rim / chrome
    (0.98, 0.92, 0.72),  # 4: Headlight lens
    (0.75, 0.12, 0.10),  # 5: Taillight lens
]


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_paint_mat():
    mat = bpy.data.materials.new(name="CarPaint")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.28, 0.36, 0.43, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.42
    bsdf.inputs["Metallic"].default_value = 0.32
    return mat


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
    bsdf.inputs["Roughness"].default_value = 0.55
    bsdf.inputs["Metallic"].default_value = 0.2

    tex_node = nodes.new("ShaderNodeTexImage")
    tex_node.image = img
    tex_node.interpolation = 'Closest'
    links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def assign_uv(bm, color_idx, total_colors):
    uv_layer = bm.loops.layers.uv.verify()
    u = (color_idx + 0.5) / total_colors
    for f in bm.faces:
        for loop in f.loops:
            loop[uv_layer].uv = (u, 0.5)


def append_bm(target_bm, part_bm, matrix=Matrix.Identity(4), color_idx=None, total_colors=1):
    bmesh.ops.transform(part_bm, matrix=matrix, verts=part_bm.verts)
    if color_idx is not None:
        assign_uv(part_bm, color_idx, total_colors)
    mesh_tmp = bpy.data.meshes.new("_tmp")
    part_bm.to_mesh(mesh_tmp)
    part_bm.free()
    target_bm.from_mesh(mesh_tmp)
    bpy.data.meshes.remove(mesh_tmp)


def build_sedan():
    clear_scene()

    mat_paint = make_paint_mat()
    mat_details = make_palette_mat("CarDetailsMat", PALETTE)
    ncol = len(PALETTE)

    paint_bm = bmesh.new()
    detail_bm = bmesh.new()

    # 1. Sculpted Lower Body -> paint_bm
    body_bm = bmesh.new()
    lower_slices = [
        (-2.22, 0.80, 0.82, 0.36, 0.84),
        (-2.05, 0.88, 0.89, 0.30, 0.92),
        (-1.40, 0.92, 0.90, 0.28, 0.94),
        (-0.80, 0.92, 0.90, 0.28, 0.95),
        (0.75,  0.92, 0.90, 0.28, 0.95),
        (1.45,  0.90, 0.88, 0.29, 0.90),
        (2.05,  0.86, 0.83, 0.32, 0.82),
        (2.22,  0.78, 0.76, 0.38, 0.74),
    ]
    rings = []
    for y, wb, wt, zb, zt in lower_slices:
        rings.append([
            body_bm.verts.new((-wb, y, zb)),
            body_bm.verts.new((wb, y, zb)),
            body_bm.verts.new((wt, y, zt)),
            body_bm.verts.new((-wt, y, zt)),
        ])
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for k in range(4):
            kn = (k + 1) % 4
            body_bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
    body_bm.faces.new(list(reversed(rings[0])))
    body_bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(body_bm, faces=body_bm.faces)
    bmesh.ops.bevel(body_bm, geom=list(body_bm.edges), offset=0.04, segments=1, affect='EDGES', clamp_overlap=True)
    append_bm(paint_bm, body_bm)

    # 2. Cabin -> paint_bm
    cabin_bm = bmesh.new()
    cabin_slices = [
        (-1.42, 0.82, 0.72, 0.92, 1.44),
        (-0.85, 0.84, 0.74, 0.93, 1.50),
        (0.32,  0.84, 0.74, 0.93, 1.50),
        (0.95,  0.83, 0.75, 0.92, 1.02),
    ]
    c_rings = []
    for y, wb, wt, zb, zt in cabin_slices:
        c_rings.append([
            cabin_bm.verts.new((-wb, y, zb)),
            cabin_bm.verts.new((wb, y, zb)),
            cabin_bm.verts.new((wt, y, zt)),
            cabin_bm.verts.new((-wt, y, zt)),
        ])
    for i in range(len(c_rings) - 1):
        r0, r1 = c_rings[i], c_rings[i + 1]
        for k in range(4):
            kn = (k + 1) % 4
            cabin_bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
    cabin_bm.faces.new(list(reversed(c_rings[0])))
    cabin_bm.faces.new(c_rings[-1])
    bmesh.ops.recalc_face_normals(cabin_bm, faces=cabin_bm.faces)
    bmesh.ops.bevel(cabin_bm, geom=list(cabin_bm.edges), offset=0.035, segments=1, affect='EDGES', clamp_overlap=True)
    append_bm(paint_bm, cabin_bm)

    # 3. Windows -> detail_bm (color 1)
    glass_bm = bmesh.new()
    glass_bm.faces.new([
        glass_bm.verts.new((-0.73, 0.88, 0.98)),
        glass_bm.verts.new((0.73, 0.88, 0.98)),
        glass_bm.verts.new((0.68, 0.35, 1.46)),
        glass_bm.verts.new((-0.68, 0.35, 1.46)),
    ])
    glass_bm.faces.new([
        glass_bm.verts.new((0.72, -1.36, 0.98)),
        glass_bm.verts.new((-0.72, -1.36, 0.98)),
        glass_bm.verts.new((-0.67, -0.88, 1.46)),
        glass_bm.verts.new((0.67, -0.88, 1.46)),
    ])
    for side in (-1, 1):
        xb = side * 0.845
        xt = side * 0.755
        verts = [
            glass_bm.verts.new((xb, -1.10, 0.98)),
            glass_bm.verts.new((xb, 0.65, 0.98)),
            glass_bm.verts.new((xt, 0.28, 1.44)),
            glass_bm.verts.new((xt, -0.82, 1.44)),
        ]
        if side < 0:
            verts.reverse()
        glass_bm.faces.new(verts)
    bmesh.ops.solidify(glass_bm, geom=list(glass_bm.faces), thickness=0.02)
    bmesh.ops.recalc_face_normals(glass_bm, faces=glass_bm.faces)
    append_bm(detail_bm, glass_bm, color_idx=1, total_colors=ncol)

    def add_detail_box(size, loc, color_idx, bevel=0.02):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
        if bevel > 0:
            bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect='EDGES', clamp_overlap=True)
        append_bm(detail_bm, bm, Matrix.Translation(loc), color_idx, ncol)

    # Bumpers, Grille, Mirrors, Lights
    add_detail_box((1.78, 0.24, 0.20), (0, 2.22, 0.42), 0, 0.03)
    add_detail_box((1.80, 0.22, 0.22), (0, -2.23, 0.43), 0, 0.03)
    add_detail_box((0.86, 0.08, 0.18), (0, 2.21, 0.64), 0, 0.01)
    add_detail_box((0.88, 0.05, 0.04), (0, 2.24, 0.64), 3, 0.005)
    add_detail_box((0.05, 2.55, 0.07), (-0.92, 0.0, 0.56), 0, 0.01)
    add_detail_box((0.05, 2.55, 0.07), (0.92, 0.0, 0.56), 0, 0.01)
    add_detail_box((0.18, 0.12, 0.10), (-0.94, 0.62, 1.02), 0, 0.02)
    add_detail_box((0.18, 0.12, 0.10), (0.94, 0.62, 1.02), 0, 0.02)

    for side in (-1, 1):
        add_detail_box((0.34, 0.08, 0.17), (side * 0.61, 2.20, 0.65), 4, 0.015)
        add_detail_box((0.42, 0.08, 0.16), (side * 0.59, -2.21, 0.72), 5, 0.015)

    # Four Wheels -> detail_bm
    rot_wheel = Matrix.Rotation(math.pi / 2, 4, 'Y')
    for wx, wy, wz in [(-0.86, 1.32, 0.34), (0.86, 1.32, 0.34), (-0.86, -1.26, 0.34), (0.86, -1.26, 0.34)]:
        xf = Matrix.Translation((wx, wy, wz)) @ rot_wheel
        t_bm = bmesh.new()
        bmesh.ops.create_cone(t_bm, cap_ends=True, cap_tris=False, segments=12, radius1=0.34, radius2=0.34, depth=0.26)
        bmesh.ops.bevel(t_bm, geom=list(t_bm.edges), offset=0.025, segments=1, affect='EDGES', clamp_overlap=True)
        append_bm(detail_bm, t_bm, xf, 2, ncol)

        r_bm = bmesh.new()
        bmesh.ops.create_cone(r_bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.20, radius2=0.20, depth=0.28)
        append_bm(detail_bm, r_bm, xf, 3, ncol)

    root = bpy.data.objects.new("Sedan1990Root", None)
    bpy.context.collection.objects.link(root)

    m_paint = bpy.data.meshes.new("CarPaintBody")
    paint_bm.to_mesh(m_paint)
    paint_bm.free()
    o_paint = bpy.data.objects.new("CarPaintBody", m_paint)
    o_paint.data.materials.append(mat_paint)
    bpy.context.collection.objects.link(o_paint)
    o_paint.parent = root

    m_det = bpy.data.meshes.new("CarDetails")
    detail_bm.to_mesh(m_det)
    detail_bm.free()
    o_det = bpy.data.objects.new("CarDetails", m_det)
    o_det.data.materials.append(mat_details)
    bpy.context.collection.objects.link(o_det)
    o_det.parent = root

    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format='GLB', export_yup=True, export_apply=True)
    print(f"Exported optimized 2-mesh {OUT_GLB}")


if __name__ == "__main__":
    build_sedan()

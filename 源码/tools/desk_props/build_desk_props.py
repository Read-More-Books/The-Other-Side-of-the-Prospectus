"""Build the hand-made desk props for Flipside and bake their AO maps.

Run headless through tools/desk_props/build.cjs (recommended), or directly:

  D:\\blender\\blender.exe -b -P tools/desk_props/build_desk_props.py -- --only notebook,lamp

The script imports tools/desk_props/base/desk_warm_3d.base.glb, replaces the
selected props, bakes AO (and optionally the notebook indirect light), and
exports a GLB without occlusion textures. build.cjs then embeds the AO PNGs.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Euler, Matrix, Quaternion, Vector

ROOT = Path(__file__).resolve().parent
BASE_GLB = ROOT / 'base' / 'desk_warm_3d.base.glb'
PRE_AO_GLB = ROOT / 'build' / 'desk_warm_3d.pre-ao.glb'
BAKE_DIR = ROOT / 'bake'
MANIFEST = ROOT / 'build' / 'manifest.generated.json'

PROP_ORDER = ['books', 'lamp', 'notebook', 'noodles', 'cork', 'headphones', 'alarm', 'calendar']
PROP_KEYS = {
    'books': 'Book stack group',
    'lamp': 'Lamp_assembly',
    'notebook': 'Notebook_assembly',
    'noodles': 'Noodle cup group',
    'cork': 'Cork board face',
    'headphones': 'Headphones group',
    'alarm': 'Alarm_clock_assembly',
    'calendar': 'Calendar group',
}
# Props whose meshes are joined into one AO target. Alarm/calendar are AO-only.
BUILT = {}
SELECTED = set()
# Large props carry most of the screen area and keep 1024 AO. Small props use
# 512 to keep texture bandwidth and package size inside the frame budget.
AO_SIZE_OVERRIDES = {
    'books': 1024,
    'lamp': 1024,
    'noodles': 1024,
    'notebook': 512,
    'notebook_closed': 512,
    'cork': 512,
    'headphones': 512,
    'alarm': 512,
    'calendar': 512,
}


def log(*args):
    print('[desk_props]', *args, flush=True)


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument('--only', default='')
    p.add_argument('--no-bake', action='store_true')
    p.add_argument('--light', action='store_true', help='pilot only: bake the notebook indirect light map')
    p.add_argument('--base', default=str(BASE_GLB))
    p.add_argument('--out', default=str(PRE_AO_GLB))
    p.add_argument('--samples', type=int, default=48)
    p.add_argument('--ao-size', type=int, default=1024)
    return p.parse_args(argv)


def deselect():
    for o in bpy.context.selected_objects:
        o.select_set(False)


def remove_object(obj):
    if obj and obj.name in bpy.data.objects:
        bpy.data.objects.remove(obj, do_unlink=True)


def remove_tree(obj):
    for child in list(obj.children):
        remove_tree(child)
    remove_object(obj)


def remove_prefix(prefix, keep=()):
    for o in list(bpy.data.objects):
        if o.name.startswith(prefix) and o.name not in keep:
            remove_object(o)


def remove_group_children(group_name):
    group = bpy.data.objects.get(group_name)
    if not group:
        return
    for child in list(group.children):
        remove_tree(child)


def get_mat(name, color=None, rough=0.7, metal=0.0):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    if bsdf:
        if color is not None:
            bsdf.inputs['Base Color'].default_value = (*color, 1.0)
        bsdf.inputs['Roughness'].default_value = rough
        bsdf.inputs['Metallic'].default_value = metal
    return mat


def set_mats(obj, *mats):
    obj.data.materials.clear()
    for m in mats:
        obj.data.materials.append(m)


def apply_mod(obj, mod):
    bpy.context.view_layer.objects.active = obj
    deselect()
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=mod.name)


def bevel(obj, width=0.002, segments=2, angle=0.55):
    if width <= 0:
        return obj
    mod = obj.modifiers.new('soft_edges', 'BEVEL')
    mod.width = width
    mod.segments = segments
    mod.limit_method = 'ANGLE'
    mod.angle_limit = angle
    mod.harden_normals = False
    apply_mod(obj, mod)
    return obj


def smooth(obj, angle=0.9):
    for poly in obj.data.polygons:
        poly.use_smooth = True
    # Blender 5.x has shade_smooth_by_angle; keep it non-fatal for older builds.
    try:
        bpy.context.view_layer.objects.active = obj
        deselect()
        obj.select_set(True)
        bpy.ops.object.shade_smooth_by_angle(angle=angle)
    except Exception:
        pass
    return obj


def cube(name, size, loc, rot=(0, 0, 0), mat=None, bevel_w=0.0015, segs=2):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    obj = bpy.context.object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.rotation_mode = 'XYZ'
    obj.rotation_euler = rot
    if mat:
        set_mats(obj, mat)
    bevel(obj, bevel_w, segs)
    return obj


def cylinder(name, radius, depth, loc, rot=(0, 0, 0), mat=None, verts=24, bevel_w=0.0, segs=2, smooth_shade=True):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.object
    obj.name = name
    if mat:
        set_mats(obj, mat)
    if bevel_w:
        bevel(obj, bevel_w, segs)
    if smooth_shade:
        smooth(obj)
    return obj


def cone(name, r1, r2, depth, loc, rot=(0, 0, 0), mat=None, verts=32, fill='NOTHING'):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, end_fill_type=fill, location=loc, rotation=rot)
    obj = bpy.context.object
    obj.name = name
    if mat:
        set_mats(obj, mat)
    return obj


def uv_sphere(name, radius, loc, mat=None, segs=20, rings=12):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=radius, location=loc)
    obj = bpy.context.object
    obj.name = name
    if mat:
        set_mats(obj, mat)
    smooth(obj)
    return obj


def torus(name, major, minor, loc, rot=(0, 0, 0), mat=None, maj_seg=32, min_seg=8):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=maj_seg, minor_segments=min_seg, location=loc, rotation=rot)
    obj = bpy.context.object
    obj.name = name
    if mat:
        set_mats(obj, mat)
    smooth(obj)
    return obj


def cylinder_between(name, p1, p2, radius, mat=None, verts=20, bevel_w=0.0):
    p1 = Vector(p1); p2 = Vector(p2)
    d = p2 - p1
    length = d.length
    if length <= 1e-6:
        return None
    mid = (p1 + p2) * 0.5
    obj = cylinder(name, radius, length, mid, mat=mat, verts=verts, bevel_w=bevel_w, smooth_shade=True)
    obj.rotation_mode = 'QUATERNION'
    obj.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    bpy.context.view_layer.objects.active = obj
    deselect(); obj.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    return obj


def curve_tube(name, points, radius, mat=None, resolution=12, bevel_res=2):
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.resolution_u = resolution
    cu.bevel_depth = radius
    cu.bevel_resolution = bevel_res
    spl = cu.splines.new('BEZIER')
    spl.bezier_points.add(len(points) - 1)
    for i, p in enumerate(points):
        bp = spl.bezier_points[i]
        bp.co = Vector(p)
        bp.handle_left_type = 'AUTO'
        bp.handle_right_type = 'AUTO'
    obj = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    deselect(); obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target='MESH')
    return bpy.context.object


def parent_keep(obj, parent):
    if parent is None:
        return obj
    world = obj.matrix_world.copy()
    obj.parent = parent
    obj.matrix_parent_inverse = parent.matrix_world.inverted()
    obj.matrix_world = world
    return obj


def join_objects(objects, name, parent=None):
    objects = [o for o in objects if o and o.name in bpy.data.objects]
    if not objects:
        raise RuntimeError(f'no objects to join for {name}')
    deselect()
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    obj = bpy.context.object
    obj.name = name
    if parent is not None:
        parent_keep(obj, parent)
    return obj


def tri_count(obj):
    return sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons)


def clear_uv(obj):
    mesh = obj.data
    while mesh.uv_layers:
        mesh.uv_layers.remove(mesh.uv_layers[0])


def smart_uv(obj, margin=0.012):
    clear_uv(obj)
    obj.data.uv_layers.new(name='UVMap')
    deselect(); obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    try:
        bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=margin, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    except TypeError:
        bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=margin)
    bpy.ops.object.mode_set(mode='OBJECT')


# ---------------------------------------------------------------------------
# Notebook (the large open notebook in the foreground)
# ---------------------------------------------------------------------------

def build_notebook():
    parent = None
    # Remove the old open notebook and any previous build. "Closed notebook"
    # is a separate decor prop and does not match this prefix.
    remove_prefix('Notebook ')

    cloth = get_mat('Charcoal book cloth')
    pages = get_mat('Page edges')
    paper = get_mat('Bright paper')
    ribbon = get_mat('Terracotta tile')
    ink = get_mat('Ink blue book cloth')
    dark = get_mat('Blackened steel')
    chrome = get_mat('Chrome')

    left_x, right_x = -0.415, -0.145
    y = 0.74
    z_cover = 0.8015
    z_pages = 0.8075
    tilt = math.radians(2.5)
    parts = []

    # Two cover boards, slightly folded like a real open notebook.
    for side, x, sign in (('L', left_x, 1), ('R', right_x, -1)):
        cover = cube(f'Notebook {side} cover board', (0.27, 0.35, 0.008), (x, y, z_cover), rot=(0, sign * tilt, 0), mat=cloth, bevel_w=0.0022, segs=3)
        parts.append(cover)
        # A thin board core edge, visible as the cover lip.
        lip = cube(f'Notebook {side} cover lip', (0.272, 0.352, 0.004), (x, y, z_cover - 0.004), rot=(0, sign * tilt, 0), mat=ink, bevel_w=0.0012, segs=2)
        parts.append(lip)
        # Page block with individually readable sheets near the fore-edge.
        block = cube(f'Notebook {side} page block', (0.252, 0.329, 0.014), (x, y, z_pages), rot=(0, sign * tilt, 0), mat=pages, bevel_w=0.0012, segs=2)
        parts.append(block)
        for layer in range(4):
            off = (layer - 1.5) * 0.0016
            sheet = cube(f'Notebook {side} sheet {layer}', (0.252 + 0.001 * (layer % 2), 0.329, 0.0011), (x + 0.001 * (layer % 2), y, z_pages + 0.0075 + off), rot=(0, sign * tilt, 0), mat=paper if layer % 2 else pages, bevel_w=0.0004, segs=1)
            parts.append(sheet)
        # A few ruled lines are readable at 1280.
        for line in range(2):
            ly = y - 0.075 + line * 0.055
            ln = cube(f'Notebook {side} rule {line}', (0.205, 0.0012, 0.0004), (x, ly, z_pages + 0.0092), rot=(0, sign * tilt, 0), mat=ink, bevel_w=0.0)
            parts.append(ln)

    # Rounded spine tube between the covers.
    spine = cylinder('Notebook spine tube', 0.011, 0.35, (-0.28, y, z_cover + 0.001), rot=(math.radians(90), 0, 0), mat=cloth, verts=20, smooth_shade=True)
    parts.append(spine)

    # Ribbon bookmark falling off the page edge.
    rib = cube('Notebook ribbon', (0.012, 0.19, 0.0012), (-0.18, 0.79, 0.816), rot=(0, math.radians(8), math.radians(-3)), mat=ribbon, bevel_w=0.0004, segs=1)
    parts.append(rib)

    # Two pens lying in the gutter, matching the old notebook line objects.
    for i, py in enumerate((0.66, 0.725)):
        body = cylinder_between(f'Notebook pen body {i}', (-0.355, py, 0.817), (-0.17, py + 0.008, 0.817), 0.0032, mat=dark, verts=12)
        parts.append(body)
        cap = cylinder_between(f'Notebook pen cap {i}', (-0.19, py + 0.008, 0.817), (-0.165, py + 0.0085, 0.817), 0.0042, mat=chrome, verts=12)
        parts.append(cap)
        tip = cylinder_between(f'Notebook pen tip {i}', (-0.36, py, 0.817), (-0.368, py - 0.001, 0.817), 0.0012, mat=chrome, verts=8)
        parts.append(tip)

    obj = join_objects(parts, 'Notebook_assembly', parent)
    BUILT['notebook'] = obj
    log('notebook tris', tri_count(obj))


# ---------------------------------------------------------------------------
# Closed notebook (the small notebook visible near the bottom-center)
# ---------------------------------------------------------------------------

def build_closed_notebook():
    remove_prefix('Closed notebook')
    remove_object(bpy.data.objects.get('Notebook elastic band'))

    cloth = get_mat('Wine book cloth')
    pages = get_mat('Page edges')
    paper = get_mat('Bright paper')
    dark = get_mat('Blackened steel')
    ribbon = get_mat('Terracotta tile')

    cx, cy = 0.36, 0.66
    rz = math.radians(-8)
    parts = []
    # Two cover boards and a page block with a visible fore-edge.
    for label, z in (('bottom', 0.7995), ('top', 0.8135)):
        parts.append(cube(f'Closed notebook {label} cover', (0.198, 0.130, 0.004), (cx, cy, z), rot=(0, 0, rz), mat=cloth, bevel_w=0.0022, segs=3))
    parts.append(cube('Closed notebook page block', (0.184, 0.118, 0.010), (cx, cy, 0.8065), rot=(0, 0, rz), mat=pages, bevel_w=0.0012, segs=2))
    for i in range(3):
        parts.append(cube(f'Closed notebook sheet {i}', (0.184, 0.118, 0.001), (cx, cy, 0.8015 + i * 0.0022), rot=(0, 0, rz), mat=paper if i == 1 else pages, bevel_w=0.0003, segs=1))
    # Elastic closure wrapping the short edge.
    parts.append(cube('Closed notebook elastic', (0.007, 0.136, 0.019), (0.445, cy, 0.8065), rot=(0, 0, rz), mat=dark, bevel_w=0.0008, segs=2))
    parts.append(cube('Closed notebook elastic clasp', (0.012, 0.012, 0.004), (0.445, 0.60, 0.813), rot=(0, 0, rz), mat=dark, bevel_w=0.001))
    # A short ribbon marker.
    parts.append(cube('Closed notebook ribbon', (0.010, 0.055, 0.001), (0.44, 0.70, 0.800), rot=(0, 0, rz + math.radians(12)), mat=ribbon, bevel_w=0.0003, segs=1))
    obj = join_objects(parts, 'Closed_notebook_assembly', None)
    BUILT['notebook_closed'] = obj
    log('closed notebook tris', tri_count(obj))


# ---------------------------------------------------------------------------
# Book stack (nine books with page blocks, cover overhang and worn edges)
# ---------------------------------------------------------------------------

BOOK_LAYERS = [
    (-0.9674, 0.9211, 0.8003, 0.7104, 0.5050, 0.0730, (0.2, -0.3, -1.2)),
    (-0.9297, 0.9113, 0.8773, 0.6757, 0.4813, 0.0660, (-0.3, -0.5, 0.5)),
    (-0.9750, 0.8786, 0.9473, 0.6454, 0.4639, 0.0590, (-0.6, -0.3, -0.2)),
    (-1.0019, 0.8853, 1.0103, 0.6982, 0.5072, 0.0800, (-0.2, -0.2, 1.4)),
    (-0.9489, 0.9185, 1.0943, 0.6322, 0.4510, 0.0550, (0.4, 0.4, -0.3)),
    (-0.9426, 0.9186, 1.1531, 0.6658, 0.4868, 0.0690, (0.7, -0.2, 0.9)),
    (-0.9968, 0.9051, 1.2259, 0.6277, 0.4506, 0.0520, (0.5, 0.5, -1.6)),
    (-0.9941, 0.8683, 1.2819, 0.6499, 0.4702, 0.0630, (0.7, -0.2, 0.7)),
    (-0.9374, 0.8924, 1.3491, 0.6055, 0.4389, 0.0580, (0.8, -0.5, -0.5)),
]
BOOK_CLOTHS = [
    'Ochre book cloth', 'Ink blue book cloth', 'Wine book cloth', 'Olive book cloth',
    'Slate book cloth', 'Rust book cloth', 'Deep teal book cloth', 'Charcoal book cloth',
    'Ochre book cloth',
]


def build_books():
    group = bpy.data.objects.get('Book stack group')
    remove_group_children('Book stack group')
    pages_mat = get_mat('Page edges')
    paper = get_mat('Bright paper')
    brass = get_mat('Aged brass')
    ribbon = get_mat('Terracotta tile')
    parts = []
    for i, (x, y, z, w, d, t, rot_deg) in enumerate(BOOK_LAYERS):
        e = tuple(math.radians(v) for v in rot_deg)
        R = Euler(e).to_matrix()
        center = Vector((x, y, z + t * 0.5))
        cloth = get_mat(BOOK_CLOTHS[i % len(BOOK_CLOTHS)])

        def place(name, local, size, mat, bevel_w=0.0015, segs=2):
            world = center + R @ Vector(local)
            obj = cube(name, size, world, rot=e, mat=mat, bevel_w=bevel_w, segs=segs)
            parts.append(obj)
            return obj

        # Covers with a visible overhang around the page block.
        place(f'Book {i:02d} bottom cover', (0, 0, -t * 0.5 + 0.003), (w, d, 0.006), cloth, 0.0022, 2)
        place(f'Book {i:02d} top cover', (0, 0, t * 0.5 - 0.003), (w, d, 0.006), cloth, 0.0022, 2)
        # Page block, inset from all three open sides.
        place(f'Book {i:02d} page block', (0, 0, 0), (w - 0.014, d - 0.014, t - 0.014), pages_mat, 0.0010, 1)
        # Individual sheets at the fore-edge and top, readable as thin lines.
        for s in range(2):
            zz = (s - 0.5) * (t - 0.024) / 2
            place(f'Book {i:02d} sheet {s}', (0.002, 0.003, zz), (w - 0.020, d - 0.020, 0.0009), paper if s % 2 else pages_mat, 0.0002, 1)
        # Rounded spine and front-edge cover strip.
        place(f'Book {i:02d} spine', (-w * 0.5 + 0.010, 0, 0), (0.020, d, t - 0.006), cloth, 0.0028, 2)
        place(f'Book {i:02d} front spine', (0, d * 0.5 - 0.006, 0), (w - 0.004, 0.012, t - 0.006), cloth, 0.0018, 2)
        # Title band on a few spines.
        if i in (0, 2, 4, 7):
            place(f'Book {i:02d} spine band', (-w * 0.5 - 0.0005, 0, t * 0.18), (0.0012, 0.055, 0.010), brass, 0.0002, 1)
        # A bookmark on two books.
        if i in (1, 5):
            place(f'Book {i:02d} bookmark', (0.04, d * 0.5 + 0.030, t * 0.5 + 0.001), (0.012, 0.075, 0.001), ribbon, 0.0003, 1)
    obj = join_objects(parts, 'Book_stack_geometry', group)
    BUILT['books'] = obj
    log('books tris', tri_count(obj))


# ---------------------------------------------------------------------------
# Noodle cup (paper cup with wall thickness, broth and a few thick noodles)
# ---------------------------------------------------------------------------

def build_noodles():
    group = bpy.data.objects.get('Noodle cup group')
    remove_group_children('Noodle cup group')
    ivory = get_mat('Ivory plastic')
    orange = get_mat('Cup orange band')
    broth = get_mat('Noodle broth')
    noodle = get_mat('Noodle dough', (0.86, 0.71, 0.46), 0.62, 0.0)
    parts = []
    cx, cy = 0.93, 0.76

    # Tapered paper wall, open at the top.
    cup = cone('Noodle cup wall', 0.091, 0.123, 0.203, (cx, cy, 0.899), mat=ivory, verts=36, fill='NOTHING')
    sol = cup.modifiers.new('cup_wall', 'SOLIDIFY')
    sol.thickness = 0.0035
    sol.offset = -1
    sol.use_rim = True
    apply_mod(cup, sol)
    smooth(cup)
    parts.append(cup)
    # Rolled rim.
    parts.append(torus('Noodle cup rim', 0.124, 0.0035, (cx, cy, 1.002), mat=ivory, maj_seg=36, min_seg=6))
    # Orange band follows the taper.
    band = cone('Noodle cup orange band', 0.1055, 0.1105, 0.041, (cx, cy, 0.920), mat=orange, verts=36, fill='NOTHING')
    sol2 = band.modifiers.new('band_wall', 'SOLIDIFY')
    sol2.thickness = 0.0015
    sol2.offset = -1
    sol2.use_rim = True
    apply_mod(band, sol2)
    smooth(band)
    parts.append(band)
    # Broth surface, slightly below the rim.
    parts.append(cylinder('Noodle broth', 0.110, 0.004, (cx, cy, 1.000), mat=broth, verts=36, bevel_w=0.001, smooth_shade=True))
    # Thin noodles: more strands, much lower cost than the old 16 x 2.3k setup.
    for i in range(11):
        ang = i * 1.71
        r0 = 0.036 + (i % 4) * 0.016
        p0 = (cx + math.cos(ang) * r0, cy + math.sin(ang) * r0, 1.002)
        p1 = (cx + math.cos(ang + 0.8) * (r0 + 0.014), cy + math.sin(ang + 0.8) * (r0 + 0.014), 1.014 + (i % 3) * 0.003)
        p2 = (cx + math.cos(ang + 0.2) * (r0 + 0.008), cy + math.sin(ang + 0.2) * (r0 + 0.008), 1.026 + (i % 4) * 0.004)
        parts.append(curve_tube(f'Noodle strand {i}', [p0, p1, p2], 0.0026, mat=noodle, resolution=8, bevel_res=2))
    # Two lifted noodles hanging over the rim.
    parts.append(curve_tube('Lifted noodle 0', [(cx - 0.05, cy - 0.02, 1.005), (cx - 0.09, cy - 0.045, 1.030), (cx - 0.12, cy - 0.012, 0.998), (cx - 0.135, cy + 0.02, 0.968)], 0.0026, mat=noodle, resolution=10, bevel_res=2))
    parts.append(curve_tube('Lifted noodle 1', [(cx + 0.045, cy + 0.035, 1.005), (cx + 0.09, cy + 0.06, 1.028), (cx + 0.12, cy + 0.02, 1.002), (cx + 0.14, cy - 0.01, 0.976)], 0.0025, mat=noodle, resolution=10, bevel_res=2))
    obj = join_objects(parts, 'Noodle_cup_geometry', group)
    BUILT['noodles'] = obj
    log('noodles tris', tri_count(obj))


# ---------------------------------------------------------------------------
# Cork board (wood frame, uneven cork face, pins kept)
# ---------------------------------------------------------------------------

def build_cork():
    remove_object(bpy.data.objects.get('Cork board face'))
    remove_object(bpy.data.objects.get('Cork board back'))
    wood = get_mat('Mid oak')
    cork = get_mat('Cork')
    brass = get_mat('Aged brass')
    parts = []
    # Back panel and frame lip.
    parts.append(cube('Cork board backing', (1.14, 0.035, 0.84), (-1.16, 1.485, 1.72), mat=wood, bevel_w=0.004, segs=3))
    for name, size, loc in (
        ('Cork frame top', (1.14, 0.045, 0.055), (-1.16, 1.448, 2.112)),
        ('Cork frame bottom', (1.14, 0.045, 0.055), (-1.16, 1.448, 1.328)),
        ('Cork frame left', (0.055, 0.045, 0.84), (-1.7025, 1.448, 1.72)),
        ('Cork frame right', (0.055, 0.045, 0.84), (-0.6175, 1.448, 1.72)),
    ):
        parts.append(cube(name, size, loc, mat=wood, bevel_w=0.0035, segs=3))
    # Cork face with a slight hand-pressed unevenness.
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=14, y_subdivisions=10, size=1, location=(-1.16, 1.456, 1.72), rotation=(math.radians(90), 0, 0))
    face = bpy.context.object
    face.name = 'Cork board face'
    face.scale = (1.02, 0.72, 1.0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    for v in face.data.vertices:
        v.co.z += math.sin(v.co.x * 19.0) * math.cos(v.co.y * 17.0) * 0.0012
    sol = face.modifiers.new('cork_depth', 'SOLIDIFY')
    sol.thickness = 0.012
    apply_mod(face, sol)
    set_mats(face, cork)
    parts.append(face)
    # Recreate the pin node names with simple brass pins.
    for i, (px, pz) in enumerate(((-1.66, 2.09), (-0.66, 2.09), (-1.66, 1.35), (-0.66, 1.35))):
        remove_object(bpy.data.objects.get(f'Board pin {i}'))
        head = uv_sphere(f'Board pin {i}', 0.017, (px, 1.435, pz), mat=brass, segs=12, rings=8)
        head.scale.y = 0.55
        bpy.context.view_layer.objects.active = head
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj = join_objects(parts, 'Cork board face', None)
    # Keep a node with the old back name so the module mapping stays intact.
    back = bpy.data.objects.new('Cork board back', None)
    bpy.context.scene.collection.objects.link(back)
    back.location = (-1.16, 1.485, 1.72)
    BUILT['cork'] = obj
    log('cork tris', tri_count(obj))


# ---------------------------------------------------------------------------
# Headphones: keep the metal frame, replace the ear/band pads
# ---------------------------------------------------------------------------

def build_headphones():
    group = bpy.data.objects.get('Headphones group')
    if not group:
        return
    for name in ('Headphone cushion L', 'Headphone cushion R', 'Headphone soft pad L', 'Headphone soft pad R',
                 'Headphone pad rim L', 'Headphone pad rim R', 'Headphone pad crease L', 'Headphone pad crease R',
                 'Headphone band pad'):
        remove_object(bpy.data.objects.get(name))
    leather = get_mat('Ear pad leather', (0.095, 0.068, 0.052), 0.86, 0.0)
    dark = get_mat('Blackened steel')
    parts = []
    # Thick ear cushions with a torus ring and a soft inner disc.
    for side, cx in (('L', -0.469), ('R', -0.091)):
        inner_x = cx + (0.032 if side == 'L' else -0.032)
        ring = torus(f'Headphone cushion {side}', 0.083, 0.014, (inner_x, 1.1, 0.8955), rot=(0, math.radians(90), 0), mat=leather, maj_seg=28, min_seg=8)
        parts.append(ring)
        disc = cylinder(f'Headphone soft pad {side}', 0.055, 0.022, (inner_x, 1.1, 0.8955), rot=(0, math.radians(90), 0), mat=leather, verts=24, bevel_w=0.005, segs=3)
        parts.append(disc)
        rim = torus(f'Headphone pad rim {side}', 0.098, 0.0045, (inner_x, 1.1, 0.8955), rot=(0, math.radians(90), 0), mat=dark, maj_seg=28, min_seg=6)
        parts.append(rim)
    # Curved headband pad following the band arc, attached to its front face.
    pts = [(-0.425, 1.086, 0.940), (-0.36, 1.086, 1.035), (-0.28, 1.086, 1.095), (-0.20, 1.086, 1.035), (-0.135, 1.086, 0.940)]
    pad = curve_tube('Headphone band pad', pts, 0.018, mat=leather, resolution=12, bevel_res=2)
    pad.scale.y = 0.55
    bpy.context.view_layer.objects.active = pad
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    parts.append(pad)
    # A thin dark seam makes the pad read as a stitched cushion.
    inner = curve_tube('Headphone band pad ridge', [(-0.39, 1.073, 0.955), (-0.28, 1.073, 1.080), (-0.17, 1.073, 0.955)], 0.003, mat=dark, resolution=10, bevel_res=1)
    parts.append(inner)
    # Join everything under the group into one AO target.
    meshes = [o for o in group.children if o.type == 'MESH']
    meshes.extend(parts)
    obj = join_objects(meshes, 'Headphone_assembly', group)
    BUILT['headphones'] = obj
    log('headphones tris', tri_count(obj))


# ---------------------------------------------------------------------------
# Alarm + calendar: keep the old geometry, join it and bake AO only
# ---------------------------------------------------------------------------

def prepare_alarm():
    objs = [o for o in bpy.data.objects if o.type == 'MESH' and o.name.startswith('Alarm')]
    if not objs:
        return
    obj = join_objects(objs, 'Alarm_clock_assembly', None)
    BUILT['alarm'] = obj
    log('alarm tris', tri_count(obj))


def prepare_calendar():
    group = bpy.data.objects.get('Calendar group')
    if not group:
        return
    keep = bpy.data.objects.get('Calendar printed page')
    objs = [o for o in group.children if o.type == 'MESH' and o is not keep]
    if not objs:
        return
    obj = join_objects(objs, 'Calendar_body', group)
    BUILT['calendar'] = obj
    log('calendar tris', tri_count(obj))


# ---------------------------------------------------------------------------
# Lamp (articulated desk lamp, right side)
# ---------------------------------------------------------------------------

def build_lamp():
    remove_prefix('Lamp ')
    light = bpy.data.objects.get('Lamp key spot')
    # The old light is replaced by our runtime rig; remove it with the old meshes.
    if light:
        remove_object(light)
    remove_object(bpy.data.objects.get('Lamp bulb fill'))

    steel = get_mat('Blackened steel')
    dark = get_mat('Dark metal')
    enamel = get_mat('Lamp inner enamel')
    # The old inner shade was a warm cream; keep that readable at this size.
    if enamel.use_nodes and enamel.node_tree.nodes.get('Principled BSDF'):
        bsdf = enamel.node_tree.nodes['Principled BSDF']
        bsdf.inputs['Base Color'].default_value = (0.93, 0.86, 0.72, 1.0)
        bsdf.inputs['Roughness'].default_value = 0.34
        bsdf.inputs['Metallic'].default_value = 0.0
    cable_mat = get_mat('Lamp cable')
    bulb_mat = get_mat('Warm bulb')
    brass = get_mat('Aged brass')

    parts = []
    base = (1.38, 1.05, 0.7975)
    joint0 = Vector((1.38, 1.05, 0.866))
    elbow = Vector((1.25, 1.02, 1.28))
    wrist = Vector((0.98, 1.03, 1.49))
    shade_center = Vector((0.9, 1.01, 1.38))
    bulb_pos = Vector((0.84, 1.005, 1.292))

    # Weighted base with a soft rolled edge.
    parts.append(cylinder('Lamp base plate', 0.118, 0.028, (base[0], base[1], 0.8115), mat=steel, verts=32, bevel_w=0.004, segs=2))
    parts.append(cylinder('Lamp base inner disc', 0.096, 0.006, (base[0], base[1], 0.8275), mat=dark, verts=24, bevel_w=0.0015))
    parts.append(cylinder('Lamp base collar', 0.038, 0.026, (base[0], base[1], 0.844), mat=dark, verts=18, bevel_w=0.002))
    parts.append(uv_sphere('Lamp base ball joint', 0.028, (joint0.x, joint0.y, joint0.z), mat=steel, segs=16, rings=8))

    # Articulated lower arm, with a visible bolt at both ends.
    parts.append(cylinder_between('Lamp lower arm', joint0, elbow, 0.014, mat=steel, verts=16, bevel_w=0.001))
    parts.append(cylinder_between('Lamp lower arm twin', joint0 + Vector((0.018, 0, 0.004)), elbow + Vector((0.018, 0, 0.004)), 0.007, mat=dark, verts=10))
    parts.append(uv_sphere('Lamp elbow joint', 0.034, elbow, mat=dark, segs=16, rings=8))
    parts.append(cylinder('Lamp elbow bolt', 0.012, 0.062, elbow, rot=(math.radians(90), 0, 0), mat=brass, verts=12, bevel_w=0.001))
    parts.append(cylinder('Lamp elbow bolt cap', 0.018, 0.012, (elbow.x, elbow.y - 0.034, elbow.z), rot=(math.radians(90), 0, 0), mat=steel, verts=12, bevel_w=0.001))

    # Upper arm and wrist.
    parts.append(cylinder_between('Lamp upper arm', elbow, wrist, 0.0125, mat=steel, verts=16, bevel_w=0.001))
    parts.append(cylinder_between('Lamp upper arm twin', elbow + Vector((0.016, 0, 0.003)), wrist + Vector((0.016, 0, 0.003)), 0.006, mat=dark, verts=10))
    parts.append(uv_sphere('Lamp wrist joint', 0.026, wrist, mat=dark, segs=16, rings=8))
    parts.append(cylinder('Lamp wrist bolt', 0.010, 0.05, wrist, rot=(math.radians(90), 0, 0), mat=brass, verts=12, bevel_w=0.001))

    # Coiled spring on the lower arm: a readable "hand made" mechanical detail.
    spring_pts = []
    axis = (elbow - joint0)
    for i in range(20):
        t = 0.15 + 0.7 * i / 19
        c = joint0 + axis * t
        ang = i * 1.45
        spring_pts.append((c.x + math.cos(ang) * 0.026, c.y + math.sin(ang) * 0.026, c.z + 0.004))
    parts.append(curve_tube('Lamp arm spring', spring_pts, 0.0026, mat=dark, resolution=6, bevel_res=1))

    # Double wall shade: outer steel, inner warm enamel.
    shade_rot = Euler((math.radians(-8), math.radians(32), math.radians(-2)), 'XYZ')
    outer = cone('Lamp shade outer', 0.188, 0.062, 0.205, shade_center, rot=tuple(shade_rot), mat=steel, verts=32, fill='NOTHING')
    outer.data.materials.append(enamel)
    sol = outer.modifiers.new('shade_wall', 'SOLIDIFY')
    sol.thickness = 0.004
    sol.offset = -1
    sol.use_rim = True
    sol.material_offset = 1
    sol.material_offset_rim = 1
    apply_mod(outer, sol)
    smooth(outer)
    parts.append(outer)
    # Rolled bottom rim.
    rim_center = shade_center + shade_rot.to_matrix() @ Vector((0, 0, -0.1025))
    rim = torus('Lamp shade rim', 0.188, 0.0045, rim_center, rot=tuple(shade_rot), mat=steel, maj_seg=32, min_seg=6)
    parts.append(rim)
    # Neck connecting shade to wrist.
    neck_top = wrist
    neck_bottom = shade_center + shade_rot.to_matrix() @ Vector((0, 0, 0.105))
    parts.append(cylinder_between('Lamp shade neck', neck_bottom, neck_top, 0.014, mat=dark, verts=14, bevel_w=0.001))

    # Warm bulb inside the shade.
    parts.append(uv_sphere('Lamp bulb', 0.024, bulb_pos, mat=bulb_mat, segs=16, rings=8))
    parts.append(cylinder('Lamp bulb socket', 0.016, 0.026, (bulb_pos.x + 0.012, bulb_pos.y + 0.002, bulb_pos.z + 0.026), rot=tuple(shade_rot), mat=brass, verts=14, bevel_w=0.001))

    # Fabric cable falling from the base and curling on the desk.
    cable_pts = [
        (1.36, 1.13, 0.812),
        (1.30, 1.18, 0.807),
        (1.18, 1.20, 0.804),
        (1.06, 1.16, 0.803),
        (1.00, 1.08, 0.803),
        (1.03, 1.02, 0.803),
    ]
    parts.append(curve_tube('Lamp cable', cable_pts, 0.0032, mat=cable_mat, resolution=10, bevel_res=2))

    obj = join_objects(parts, 'Lamp_assembly', None)
    BUILT['lamp'] = obj
    log('lamp tris', tri_count(obj))


# ---------------------------------------------------------------------------
# Generic prop finalization: UV + AO + material clones + manifest
# ---------------------------------------------------------------------------

def clone_materials(obj, prop):
    cache = {}
    names = []
    for slot in obj.material_slots:
        src = slot.material
        if not src:
            continue
        if src.name in cache:
            slot.material = cache[src.name]
            continue
        clone = src.copy()
        clone.name = f'{src.name}__{prop}'
        cache[src.name] = clone
        slot.material = clone
        names.append(clone.name)
    return names


def add_bake_node(mat, image):
    mat.use_nodes = True
    nt = mat.node_tree
    node = nt.nodes.new('ShaderNodeTexImage')
    node.name = '__bake_target'
    node.image = image
    node.select = True
    nt.nodes.active = node
    return node


def bake_ao(obj, prop, size, samples):
    clear_uv(obj)
    smart_uv(obj)
    image = bpy.data.images.new(f'AO_{prop}', width=size, height=size, alpha=False)
    for slot in obj.material_slots:
        if slot.material:
            add_bake_node(slot.material, image)
    deselect(); obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.render.bake.margin = 10
    scene.render.bake.use_clear = True
    scene.render.bake.use_selected_to_active = False
    scene.render.bake.target = 'IMAGE_TEXTURES'
    log('baking AO', prop, size, samples)
    bpy.ops.object.bake(type='AO')
    out = BAKE_DIR / 'ao' / f'{prop}.png'
    out.parent.mkdir(parents=True, exist_ok=True)
    image.filepath_raw = str(out)
    image.file_format = 'PNG'
    image.save()
    for slot in obj.material_slots:
        if slot.material:
            nt = slot.material.node_tree
            n = nt.nodes.get('__bake_target')
            if n:
                nt.nodes.remove(n)
    log('AO written', out)
    return out


def add_bake_lights():
    # Cool window key, warm lamp fill: matches the runtime rig direction.
    bpy.ops.object.light_add(type='AREA', location=(0.35, 1.55, 1.75))
    win = bpy.context.object
    win.name = 'Bake window key'
    win.data.energy = 45
    win.data.shape = 'RECTANGLE'
    win.data.size = 1.4
    win.data.size_y = 0.9
    win.data.color = (0.62, 0.76, 0.95)
    direction = Vector((0.0, 0.35, 0.82)) - win.location
    win.rotation_mode = 'QUATERNION'
    win.rotation_quaternion = Vector((0, 0, -1)).rotation_difference(direction.normalized())

    bpy.ops.object.light_add(type='POINT', location=(0.84, 1.005, 1.292))
    lamp = bpy.context.object
    lamp.name = 'Bake lamp fill'
    lamp.data.energy = 9
    lamp.data.color = (1.0, 0.62, 0.34)
    lamp.data.shadow_soft_size = 0.03


def bake_light(obj, prop, size, samples):
    image = bpy.data.images.new(f'LIGHT_{prop}', width=size, height=size, alpha=False)
    for slot in obj.material_slots:
        if slot.material:
            add_bake_node(slot.material, image)
    add_bake_lights()
    deselect(); obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.render.bake.margin = 10
    scene.render.bake.use_clear = True
    scene.render.bake.target = 'IMAGE_TEXTURES'
    scene.render.bake.use_pass_direct = False
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = True
    log('baking indirect light', prop, size, samples)
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'INDIRECT'})
    out = BAKE_DIR / 'light' / f'{prop}.png'
    out.parent.mkdir(parents=True, exist_ok=True)
    image.filepath_raw = str(out)
    image.file_format = 'PNG'
    image.save()
    for slot in obj.material_slots:
        if slot.material:
            nt = slot.material.node_tree
            n = nt.nodes.get('__bake_target')
            if n:
                nt.nodes.remove(n)
    log('light written', out)
    return out


def export_glb(out):
    out.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out),
        export_format='GLB',
        export_apply=True,
        export_yup=True,
        export_cameras=True,
        export_lights=False,
        export_texcoords=True,
        export_materials='EXPORT',
        export_image_format='AUTO',
        use_selection=False,
        export_draco_mesh_compression_enable=False,
        export_animations=False,
    )
    log('exported', out, out.stat().st_size)


def main():
    global SELECTED
    args = parse_args()
    BASE_GLB = Path(args.base)
    OUT = Path(args.out)
    only = [x.strip() for x in args.only.split(',') if x.strip()]
    SELECTED = set(only) if only else set(PROP_ORDER)

    log('base', BASE_GLB)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(BASE_GLB))
    bpy.context.scene.render.engine = 'CYCLES'
    bpy.context.scene.cycles.device = 'CPU'

    manifest = {'props': {}}

    if 'notebook' in SELECTED:
        build_notebook()
    if 'notebook' in SELECTED or 'notebook_closed' in SELECTED:
        build_closed_notebook()
    if 'lamp' in SELECTED:
        build_lamp()
    if 'books' in SELECTED:
        build_books()
    if 'noodles' in SELECTED:
        build_noodles()
    if 'cork' in SELECTED:
        build_cork()
    if 'headphones' in SELECTED:
        build_headphones()
    if 'alarm' in SELECTED:
        prepare_alarm()
    if 'calendar' in SELECTED:
        prepare_calendar()

    # Finalize built props.
    for prop in ('books', 'lamp', 'notebook', 'notebook_closed', 'noodles', 'cork', 'headphones', 'alarm', 'calendar'):
        if prop not in BUILT:
            continue
        obj = BUILT[prop]
        ao_size = AO_SIZE_OVERRIDES.get(prop, args.ao_size)
        if not args.no_bake:
            bake_ao(obj, prop, ao_size, args.samples)
        mats = clone_materials(obj, prop)
        manifest['props'][prop] = {
            'node': obj.name,
            'materials': mats,
            'triangles': tri_count(obj),
            'ao': f'bake/ao/{prop}.png',
            'aoSize': ao_size,
        }
        if prop == 'notebook' and not args.no_bake and args.light:
            bake_light(obj, prop, args.ao_size, max(24, args.samples // 2))
            manifest['props'][prop]['light'] = f'bake/light/{prop}.png'

    # Existing props that only get AO in the batch phase are handled later.
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST.write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    export_glb(OUT)
    log('done', json.dumps(manifest, ensure_ascii=False))


if __name__ == '__main__':
    main()

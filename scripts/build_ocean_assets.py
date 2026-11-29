"""Generate the ocean assets with Blender 4.5 LTS in background mode."""

from math import cos, exp, pi, sin, tau
from pathlib import Path
import struct
import zlib

import bpy
import numpy as np
from mathutils import Vector


PUBLIC = Path(__file__).resolve().parents[1] / 'public'
MODELS = PUBLIC / 'models'
TEXTURES = PUBLIC / 'textures'


def write_png(name, samples):
    pixels = np.rint(np.clip(samples, 0, 1) * 255).astype(np.uint8)
    height, width, channels = pixels.shape

    def chunk(kind, data):
        return (struct.pack('>I', len(data)) + kind + data
                + struct.pack('>I', zlib.crc32(kind + data)))

    filtered = pixels.copy()
    filtered[:, 1:] -= pixels[:, :-1]
    rows = b''.join(b'\x01' + row.tobytes() for row in filtered)
    header = struct.pack('>2I5B', width, height, 8, {1: 0, 3: 2}[channels], 0, 0, 0)
    (TEXTURES / name).write_bytes(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header)
                                  + chunk(b'IDAT', zlib.compress(rows, 9)) + chunk(b'IEND', b''))


def normal_map(height, strength):
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * strength
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * strength
    normals = np.stack((-dx, dy, np.ones_like(height)), axis=-1)
    return 0.5 + 0.5 * normals / np.linalg.norm(normals, axis=-1, keepdims=True)


def make_textures():
    y, x = np.mgrid[:512, :512] / 512
    wave = np.zeros_like(x)
    for kx, ky, amplitude, phase in [(11, 5, .31, 1), (-8, 13, .24, 2), (17, -7, .14, 0),
                                     (25, 19, .07, 3), (-16, 29, .06, 4), (37, -18, .03, 5)]:
        warp = .7 * np.sin(tau * (2*x - y)) + .36 * np.cos(tau * (3*y + x))
        wave += amplitude * np.sin(tau * (kx*x + ky*y) + phase + warp)
    write_png('water-wave-normal.png', normal_map(wave, 5.6))

    rng = np.random.default_rng(4100)
    basalt = np.zeros_like(x)
    for frequency, amplitude in [(8, .5), (19, .27), (43, .15), (91, .07), (173, .028)]:
        grid = rng.random((frequency, frequency))
        px, py = x * frequency, y * frequency
        ix, iy = px.astype(int), py.astype(int)
        fx, fy = px - ix, py - iy
        fx, fy = fx*fx*(3-2*fx), fy*fy*(3-2*fy)
        nx, ny = (ix + 1) % frequency, (iy + 1) % frequency
        basalt += amplitude * ((1-fy)*((1-fx)*grid[iy, ix] + fx*grid[iy, nx])
                               + fy*((1-fx)*grid[ny, ix] + fx*grid[ny, nx]))
    basalt += .12 * np.abs(np.sin(tau*(5*x + 3*y) + basalt*10))
    write_png('basalt-normal.png', normal_map(basalt, 13))
    write_png('basalt-roughness.png', (.58 + .4*basalt)[..., None])

    tile_size = 192
    gutter = 2
    stride = tile_size + 2*gutter
    y, x = np.mgrid[:tile_size, :tile_size] / tile_size
    atlas = np.empty((4*stride, 4*stride, 1))
    seeds = rng.uniform(.19, .81, (7, 7, 2))
    phases = rng.uniform(0, tau, (7, 7, 2))
    for frame in range(16):
        time = tau * frame / 16
        px = (x + .032*np.sin(tau*(2*y + x) + time)) % 1
        py = (y + .035*np.cos(tau*(2*x - y) - time)) % 1
        nearest = np.full_like(x, np.inf)
        second = nearest.copy()
        for row in range(7):
            for col in range(7):
                ox, oy = seeds[row, col] + .135*np.sin(time + phases[row, col])
                dx = (px - (col + ox)/7 + .5) % 1 - .5
                dy = (py - (row + oy)/7 + .5) % 1 - .5
                distance = dx*dx + dy*dy
                second = np.minimum(second, np.maximum(nearest, distance))
                nearest = np.minimum(nearest, distance)
        edge = np.sqrt(second) - np.sqrt(nearest)
        light = .76*np.exp(-edge/.004) + .16*np.exp(-edge/.013)
        row, col = divmod(frame, 4)
        atlas[row*stride:(row+1)*stride, col*stride:(col+1)*stride, 0] = np.pad(
            light, gutter, mode='wrap')
    write_png('caustics-atlas.png', atlas)


def material(name, color, roughness, **inputs):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.diffuse_color = color
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = color
    shader.inputs['Roughness'].default_value = roughness
    for socket, value in inputs.items():
        shader.inputs[socket.replace('_', ' ')].default_value = value
    return mat


def use_vertex_color(mat):
    nodes = mat.node_tree.nodes
    color = nodes.new('ShaderNodeVertexColor')
    color.layer_name = 'Bioluminescence'
    mat.node_tree.links.new(color.outputs['Color'], nodes.get('Principled BSDF').inputs['Base Color'])


def basalt_material():
    mat = material('Volcanic basalt', (.055, .073, .087, 1), .82)
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    shader = nodes.get('Principled BSDF')
    for name in ['basalt-normal.png', 'basalt-roughness.png']:
        image = nodes.new('ShaderNodeTexImage')
        image.image = bpy.data.images.load(str(TEXTURES / name), check_existing=True)
        image.image.colorspace_settings.name = 'Non-Color'
        if name == 'basalt-normal.png':
            normal = nodes.new('ShaderNodeNormalMap')
            normal.inputs['Strength'].default_value = .73
            links.new(image.outputs['Color'], normal.inputs['Color'])
            links.new(normal.outputs['Normal'], shader.inputs['Normal'])
        else:
            green = nodes.new('ShaderNodeSeparateColor')
            links.new(image.outputs['Color'], green.inputs['Color'])
            links.new(green.outputs['Green'], shader.inputs['Roughness'])
    return mat


def mesh_object(name, parts, materials):
    vertices, faces, uvs, colors, styles = [], [], [], [], []
    for part_vertices, part_faces, part_uvs, part_colors, slot, smooth in parts:
        offset = len(vertices)
        vertices.extend(part_vertices)
        faces.extend(tuple(offset+i for i in face) for face in part_faces)
        uvs.extend(part_uvs)
        colors.extend(part_colors)
        styles.extend([(slot, smooth)] * len(part_faces))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    for mat in materials:
        mesh.materials.append(mat)
    uv = mesh.uv_layers.new(name='UVMap')
    for poly, corners, (slot, smooth) in zip(mesh.polygons, uvs, styles, strict=True):
        poly.material_index = slot
        poly.use_smooth = smooth
        for loop, coord in zip(poly.loop_indices, corners, strict=True):
            uv.data[loop].uv = coord
    if colors:
        color = mesh.color_attributes.new(name='Bioluminescence', type='FLOAT_COLOR', domain='POINT')
        for item, rgba in zip(color.data, colors, strict=True):
            item.color = rgba
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def rings(rows, slot=0, smooth=False, color_at=None):
    """Join ordered cross-sections, with an independent UV at the wrap seam."""
    count, sides = len(rows), len(rows[0])
    vertices = [vertex for row in rows for vertex in row]
    faces, uvs = [], []
    for row in range(count-1):
        for side in range(sides):
            n = (side+1) % sides
            faces.append((row*sides+side, row*sides+n, (row+1)*sides+n, (row+1)*sides+side))
            u, v, next_u, next_v = side/sides, row/(count-1), (side+1)/sides, (row+1)/(count-1)
            uvs.append(((u, v), (next_u, v), (next_u, next_v), (u, next_v)))
    for row, reverse, toward in [(0, True, -1), (count-1, False, 1)]:
        center = sum((Vector(v) for v in rows[row]), Vector((0, 0, 0))) / sides
        neighbor = sum((Vector(v) for v in rows[row-toward]), Vector((0, 0, 0))) / sides
        center += (center - neighbor) * .014
        center_index = len(vertices)
        vertices.append(center)
        for side in range(sides):
            a, b = (side+1) % sides, side
            if not reverse:
                a, b = b, a
            faces.append((center_index, row*sides+a, row*sides+b))
            uvs.append(((.5, .5), (.5+.48*cos(a*tau/sides), .5+.48*sin(a*tau/sides)),
                        (.5+.48*cos(b*tau/sides), .5+.48*sin(b*tau/sides))))
    colors = ([color_at(row/(count-1)) for row in range(count) for _ in range(sides)]
              + [color_at(0), color_at(1)] if color_at else [])
    return vertices, faces, uvs, colors, slot, smooth


def tube(path, radius, sides, slot=0, color_at=None, smooth=True):
    rows = []
    for i, point in enumerate(path):
        tangent = (path[min(i+1, len(path)-1)] - path[max(i-1, 0)]).normalized()
        reference = Vector((1, 0, 0)) if abs(tangent.x) < .9 else Vector((0, 1, 0))
        u = tangent.cross(reference).normalized()
        v = tangent.cross(u)
        t = i/(len(path)-1)
        rows.append([point + (cos(tau*j/sides)*u + sin(tau*j/sides)*v)*radius(t)
                     for j in range(sides)])
    return rings(rows, slot, smooth, color_at)


def trench(rock):
    columns, rows = 161, 133
    vertices, faces, uvs = [], [], []
    for j in range(rows):
        y = -17+34*j/(rows-1)
        center = 2.2*sin(.22*y) + .75*sin(.49*y+.7)
        for i in range(columns):
            x = -21+42*i/(columns-1)
            wall_dist = abs(x-center)
            wall = 1-exp(-(wall_dist/(3.4+.62*sin(y*.43)))**3)
            ridge = exp(-((wall_dist-7.1-.93*sin(.29*y))/4.8)**2)
            folded = abs(sin(.72*x+.9*y+.81*sin(.46*y)))
            long_ridge = sin(.37*y-.32*x)+.62*cos(.44*x+.52*y)
            detail = .49*sin(2.4*x+1.57*y)*cos(1.34*x-2.64*y)+.32*sin(5.7*x-3.49*y)
            z = -4.4 + wall*(4.13+1.2*long_ridge + .75*folded) + 2.23*ridge
            z += (.23+.65*wall)*detail + .43*sin(.6*y)
            vertices.append((x, y, z))
    for j in range(rows-1):
        for i in range(columns-1):
            a = j*columns+i
            corners = (a, a+1, a+columns+1, a+columns)
            coords = [(vertices[k][0]/3.3, vertices[k][1]/3.3) for k in corners]
            split = ((0, 1, 2), (0, 2, 3)) if (i+j)%2 else ((0, 1, 3), (1, 2, 3))
            for triangle in split:
                faces.append(tuple(corners[k] for k in triangle))
                uvs.append(tuple(coords[k] for k in triangle))
    return [mesh_object('Abyssal trench floor and ridges', [(vertices, faces, uvs, [], 0, True)], [rock])]


def export(name, objects, tangents=False):
    vertices = [v.co for obj in objects for v in obj.data.vertices]
    center = Vector([(min(v[a] for v in vertices) + max(v[a] for v in vertices))*.5 for a in range(3)])
    for obj in objects:
        for v in obj.data.vertices:
            v.co -= center
        obj.data.update()
        obj.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(MODELS / f'{name}.glb'), export_format='GLB',
                              use_selection=True, export_tangents=tangents,
                              export_draco_mesh_compression_enable=True,
                              export_draco_mesh_compression_level=6, export_draco_position_quantization=16,
                              export_draco_normal_quantization=12, export_draco_texcoord_quantization=14,
                              export_vertex_color='MATERIAL', export_animations=False)
    for obj in objects:
        bpy.data.objects.remove(obj, do_unlink=True)


def main():
    MODELS.mkdir(parents=True, exist_ok=True)
    TEXTURES.mkdir(parents=True, exist_ok=True)
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    make_textures()
    rock = basalt_material()
    export('abyssal-trench-terrain', trench(rock), tangents=True)


if __name__ == '__main__':
    main()

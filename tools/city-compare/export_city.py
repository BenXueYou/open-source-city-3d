"""Export the original Harbor Street fixture as glTF and 3D Tiles."""

import io
import json
import random
import struct
import sys
from collections import defaultdict
from pathlib import Path

from city_layout import generate
from gltf_writer import write_glb
from materials import material_library, pavement_texture, sign_texture, texture, worn_metal_texture
from tileset_writer import tile, write_tileset


OUTPUT = Path(__file__).resolve().parents[2] / 'public' / 'city-compare'
ORIGIN = [0, 0, 0]
ENU_TO_ECEF = [0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 6378137, 0, 0, 1]
PUDDLE_CORNERS = [
    (-10.68, -3.22), (-10.45, -3.38), (-9.37, -3.41), (-8.74, -3.29),
    (-8.49, -3.09), (-8.76, -2.90), (-9.42, -2.80), (-10.40, -2.92),
]
PUDDLE_HEIGHT = 0.155
PAVEMENT_BOUNDS = (-12, -3.5, -6, 0)
FACES = [
    ((0, -1, 0), (0, 1, 5, 4), (0, 2)),
    ((0, 1, 0), (3, 7, 6, 2), (0, 2)),
    ((-1, 0, 0), (0, 4, 7, 3), (1, 2)),
    ((1, 0, 0), (1, 2, 6, 5), (1, 2)),
    ((0, 0, 1), (4, 5, 6, 7), (0, 1)),
    ((0, 0, -1), (0, 3, 2, 1), (0, 1)),
]


def rounded_outline(points):
    outline = []
    for index, start in enumerate(points):
        end = points[(index + 1) % len(points)]
        for fraction in (0.22, 0.78):
            outline.append(tuple(a + (b - a) * fraction for a, b in zip(start, end)))
    return outline


PUDDLE = rounded_outline(rounded_outline(PUDDLE_CORNERS))


def box(name, x, y, z, width, depth, height, repeat=False):
    return name, (x, y, z, x + width, y + depth, z + height), repeat


def pane(x, y, z, width, height, frame_width=0.09):
    return [
        box('shop-glass', x, y, z, width, 0.012, height),
        box('joinery', x, y - 0.11, z, frame_width, 0.18, height),
        box('joinery', x + width - frame_width, y - 0.11, z, frame_width, 0.18, height),
        box('joinery', x + frame_width, y - 0.11, z, width - 2 * frame_width, 0.18, frame_width),
        box('joinery', x + frame_width, y - 0.11, z + height - frame_width,
            width - 2 * frame_width, 0.18, frame_width),
    ]


def coffee_shop():
    # Front frames are inset against the brick reveals. The counter and shelving
    # sit behind the glass, with opaque walls enclosing the shallow interior.
    parts = [
        *pane(-10.96, 0.46, 0.34, 1.63, 2.58),
        box('joinery', -10.85, 0.35, 0.37, 1.41, 0.16, 0.47),
        box('joinery', -10.85, 0.36, 2.22, 1.41, 0.15, 0.08),
        box('metal', -9.57, 0.27, 1.29, 0.046, 0.18, 0.33),
        box('iron', -10.89, -0.15, 0.349, 1.50, 0.24, 0.016),
        box('stone', -11.10, -0.61, 0.15, 1.91, 0.38, 0.108),
        box('stone', -11.04, -0.23, 0.15, 1.80, 0.70, 0.197),
        *pane(-8.92, 0.11, 0.65, 2.32, 2.29, 0.10),
        box('joinery', -7.80, 0.004, 0.75, 0.085, 0.17, 2.09),
        box('joinery', -8.82, 0.003, 2.16, 2.12, 0.16, 0.085),
        box('joinery', -8.92, 0, 0.25, 2.32, 0.23, 0.36),
        box('stone', -9.03, -0.15, 0.61, 2.54, 0.33, 0.079),
        box('oak', -11.00, 0.48, 0.156, 4.40, 1.65, 0.04),
        box('plaster', -11.00, 2.10, 0.195, 4.40, 0.071, 2.77),
        box('plaster', -11.03, 0.57, 0.195, 0.08, 1.53, 2.77),
        box('plaster', -6.67, 0.24, 0.195, 0.08, 1.86, 2.77),
        box('plaster', -11.00, 0.57, 2.93, 4.40, 1.55, 0.04),
        box('joinery', -11.00, 1.93, 0.20, 4.40, 0.18, 0.16),
        box('joinery', -8.58, 1.08, 0.2, 1.68, 0.58, 0.96),
        box('oak', -8.66, 1.01, 1.16, 1.83, 0.71, 0.075),
        box('iron', -7.66, 1.23, 1.235, 0.58, 0.38, 0.32),
        box('metal', -7.64, 1.15, 1.38, 0.55, 0.078, 0.06),
        box('iron', -7.50, 1.168, 1.32, 0.27, 0.07, 0.055),
        box('enamel', -7.48, 1.19, 1.235, 0.11, 0.105, 0.091),
        box('enamel', -10.78, 1.99, 1.49, 0.63, 0.04, 0.76),
        box('joinery', -10.73, 1.96, 1.54, 0.53, 0.04, 0.66),
        box('stone', -8.68, 2.015, 1.67, 1.83, 0.08, 0.72),
        box('oak', -8.65, 1.79, 1.82, 1.76, 0.24, 0.055),
        box('oak', -8.65, 1.79, 2.13, 1.76, 0.24, 0.055),
        box('iron', -11.72, -1.47, 0.15, 0.48, 0.49, 0.04),
        box('joinery', -11.70, -1.45, 0.19, 0.44, 0.45, 0.67),
        box('metal', -11.72, -1.47, 0.85, 0.48, 0.49, 0.027),
        box('iron', -11.71, -1.46, 0.876, 0.46, 0.47, 0.013),
        box('iron', -11.61, -1.34, 0.89, 0.24, 0.18, 0.007),
    ]
    for x in (-10.1, -8.34, -7.13):
        parts.extend([
            box('iron', x + 0.123, 0.94, 2.60, 0.025, 0.025, 0.35),
            box('joinery', x, 0.82, 2.52, 0.27, 0.27, 0.10),
            box('lamp', x + 0.03, 0.85, 2.50, 0.21, 0.21, 0.02),
        ])
    for x in (-8.44, -8.29, -8.14, -7.42, -7.24):
        parts.extend([
            box('enamel', x, 1.84, 1.875, 0.092, 0.10, 0.13),
            box('metal', x, 1.85, 2.185, 0.094, 0.10, 0.12),
        ])
    for z, width in ((1.98, 0.33), (1.90, 0.28), (1.82, 0.36), (1.74, 0.25)):
        parts.append(box('enamel', -10.66, 1.932, z, width, 0.024, 0.014))
        parts.append(box('metal', -10.25, 1.932, z, 0.043, 0.024, 0.014))
    return parts


def shop_sidewalk():
    parts = []
    for row in range(4):
        y = -3.29 + row * 0.82
        edges = [-12.0, *[x / 2 for x in range(-23 if row % 2 else -22, -12, 2)], -6.0]
        for left, right in zip(edges, edges[1:]):
            parts.append(box('pavement', left + 0.009, y + 0.009, 0.125,
                             right - left - 0.018, min(0.802, -y - 0.009), 0.025))
    for x in range(-12, -6):
        parts.append(box('stone', x + 0.008, -3.53, 0.055, 0.984, 0.225, 0.104))
    parts.extend([
        box('worn-metal', -9.64, -3.48, 0.159, 0.74, 0.23, 0.014),
        box('mortar', -9.604, -3.451, 0.173, 0.668, 0.172, 0.003),
    ])
    for index in range(12):
        parts.append(box('worn-metal', -9.59 + index * 0.056, -3.448, 0.176, 0.026, 0.166, 0.007))
    parts.append(('puddle', tuple((*point, PUDDLE_HEIGHT) for point in PUDDLE), False))
    return parts


def street(left, right, detailed):
    width = right - left
    parts = [
        box('road', left, -12, -0.12, width, 8.5, 0.12),
        box('brick', left, 0, 4.05, width, 8, 5.6),
        box('trim', left, -0.16, 4.06, width, 0.19, 0.24),
        box('trim', left, -0.12, 9.4, width, 8.24, 0.27),
        box('roof', left + 0.1, 0.2, 9.66, width - 0.2, 7.5, 0.12),
    ]
    if detailed and left <= -12 and right >= -6:
        for start, end in ((left, -12), (-6, right)):
            if end > start:
                parts.extend([
                    box('concrete', start, -3.5, -0.10, end - start, 15.5, 0.25),
                    box('trim', start, -3.52, 0.02, end - start, 0.22, 0.14),
                    box('brick', start, 0.65, 0.15, end - start, 7.35, 3.92),
                ])
        parts.extend([
            box('mortar', -12, -3.5, -0.10, 6, 3.5, 0.224),
            box('concrete', -12, 0, -0.10, 6, 12, 0.25),
            box('brick', -12, 2.16, 0.15, 6, 5.84, 3.92),
            box('brick', -12, 0.65, 2.96, 6, 1.51, 1.10),
            *shop_sidewalk(),
            *coffee_shop(),
        ])
    else:
        parts.extend([
            box('concrete', left, -3.5, -0.10, width, 15.5, 0.25),
            box('trim', left, -3.52, 0.02, width, 0.22, 0.14),
            box('brick', left, 0.65, 0.15, width, 7.35, 3.92),
        ])
    if detailed:
        for start in range(left, right, 6):
            parts.extend([
                box('brick', start, 0, 0.15, 1.0, 0.65, 3.91),
                box('brick', start + 2.7, 0, 0.15, 0.38, 0.65, 3.91),
                box('brick', start + 5.4, 0, 0.15, 0.60, 0.65, 3.91),
                box('brick', start + 1, 0, 2.96, 4.4, 0.65, 1.10),
            ])
            if start != -12:
                parts.extend([
                    box('glass', start + 1.07, 0.36, 0.34, 1.58, 0.12, 2.55),
                    box('glass', start + 3.08, 0.05, 0.56, 2.32, 0.12, 2.38),
                    box('concrete', start + 0.95, -0.57, 0.15, 1.84, 0.74, 0.11),
                    box('concrete', start + 1.01, -0.25, 0.26, 1.71, 0.60, 0.09),
                    box('metal', start + 2.52, 0.30, 1.34, 0.07, 0.10, 0.29),
                ])
            for offset in (1.03, 3.27):
                for sill in (5.04, 7.21):
                    x = start + offset
                    parts.extend([
                        box('trim', x - 0.08, -0.13, sill - 0.08, 1.47, 0.15, 1.55, True),
                        box('glass', x, -0.19, sill, 1.31, 0.14, 1.39, True),
                        box('metal', x + 0.63, -0.24, sill, 0.05, 0.05, 1.39, True),
                    ])
            parts.extend([
                box('line', start + 1.6, -8.1, 0.002, 2.4, 0.10, 0.008, True),
                box('worn-metal' if start == -12 else 'roof',
                    start + 4.4, -3.0, 0.15, 0.12, 0.12, 3.47, True),
                box('metal', start + 4.22, -3.13, 3.52, 0.48, 0.33, 0.13, True),
            ])
    else:
        parts.append(box('brick', left, 0, 0.15, width, 0.65, 3.93))
    if left <= -12 < right:
        parts.extend([
            box('metal', -11.27, -0.21, 2.99, 4.55, 0.22, 0.92),
            box('sign', -11.21, -0.23, 3.04, 4.43, 0.025, 0.82),
        ])
    return parts


def district():
    rng = random.Random(446)
    parts = [box('paint', -122, -104, -0.53, 244, 256, 0.36)]
    for y in (-76, -53, 20, 44, 69, 94, 119):
        for x in range(-109, 108, 15):
            if y < 0 and abs(x) < 41:
                continue
            width = rng.uniform(7.5, 12)
            height = rng.uniform(7, 29) + (10 if y > 50 and abs(x) < 36 else 0)
            depth = rng.uniform(9, 16)
            parts.extend([
                box(rng.choice(['paint', 'trim', 'concrete', 'roof']), x, y, 0, width, depth, height),
                box('roof', x + 1, y + 2, height, width - 2, depth - 4, 0.49),
            ])
    return parts


def gltf_axis(point):
    east, north, up = point
    return east, up, -north


def face_data(name, bounds, face):
    left, south, bottom, right, north, top = bounds
    corners = [(left, south, bottom), (right, south, bottom), (right, north, bottom),
               (left, north, bottom), (left, south, top), (right, south, top),
               (right, north, top), (left, north, top)]
    normal, order, axes = face
    positions, normals, uv = [], [], []
    for i, vertex in enumerate(order):
        point = corners[vertex]
        positions.extend(gltf_axis(point))
        normals.extend(gltf_axis(normal))
        u, v = (point[axis] for axis in axes)
        if name == 'sign':
            uv.extend((float(i in (1, 2)), float(i < 2)))
        elif name == 'pavement':
            x, y, east, north = PAVEMENT_BOUNDS
            # Unfold the short vertical faces so normal mapping also has valid UV derivatives there.
            east_offset = point[2] if normal[0] else 0
            north_offset = point[2] if normal[1] else 0
            uv.extend(((point[0] - x + east_offset) / (east - x),
                       (north - point[1] + north_offset) / (north - y)))
        else:
            scale = {'brick': 1.05, 'worn-metal': 0.32}.get(name, 2)
            uv.extend((u / scale, -v / scale))
    return positions, normals, uv


# 这里负责把港湾街的部件转换成 glTF 网格，容器编码交给 write_glb。
def export_glb(filename, parts, images):
    library = material_library()
    groups = defaultdict(list)
    for name, bounds, _repeated in parts:
        groups[(name, -1)].append(bounds)
    blob = bytearray()
    document = {'asset': {'version': '2.0', 'generator': 'Harbor Street'},
                'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0}],
                'meshes': [{'primitives': []}], 'accessors': [], 'bufferViews': [],
                'materials': [], 'images': [], 'textures': []}

    def buffer_view(data, target=None):
        blob.extend(b'\x00' * (-len(blob) % 4))
        view = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data)}
        if target:
            view['target'] = target
        blob.extend(data)
        document['bufferViews'].append(view)
        return len(document['bufferViews']) - 1

    def accessor(values, dimension, indices=False, position=False):
        encoding, component, target = ('I', 5125, 34963) if indices else ('f', 5126, 34962)
        data = struct.pack(f'<{len(values)}{encoding}', *values)
        entry = {'bufferView': buffer_view(data, target), 'componentType': component,
                 'type': {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3'}[dimension],
                 'count': len(values) // dimension}
        if position:
            entry['min'] = [min(values[i::dimension]) for i in range(dimension)]
            entry['max'] = [max(values[i::dimension]) for i in range(dimension)]
        document['accessors'].append(entry)
        return len(document['accessors']) - 1

    material_indices = {}
    for (name, _), shapes in groups.items():
        if name not in material_indices:
            material_indices[name] = len(document['materials'])
            document['materials'].append({'name': name, **library[name]})
        positions, normals, uv, indices = [], [], [], []
        for bounds in shapes:
            if name == 'puddle':
                index = len(positions) // 3
                for point in bounds:
                    positions.extend(gltf_axis(point))
                    normals.extend((0, 1, 0))
                    uv.extend((point[0] / 2, -point[1] / 2))
                for vertex in range(1, len(bounds) - 1):
                    indices.extend((index, index + vertex, index + vertex + 1))
                continue
            for face in FACES:
                index = len(positions) // 3
                xyz, vectors, coordinates = face_data(name, bounds, face)
                positions.extend(xyz)
                normals.extend(vectors)
                uv.extend(coordinates)
                indices.extend(index + i for i in (0, 1, 2, 0, 2, 3))
        document['meshes'][0]['primitives'].append({
            'attributes': {'POSITION': accessor(positions, 3, position=True),
                           'NORMAL': accessor(normals, 3), 'TEXCOORD_0': accessor(uv, 2)},
            'indices': accessor(indices, 1, indices=True), 'material': material_indices[name],
        })
    image_indices = sorted({
        texture['index']
        for item in document['materials']
        for texture in [item.get('normalTexture'), item['pbrMetallicRoughness'].get('baseColorTexture'),
                        item['pbrMetallicRoughness'].get('metallicRoughnessTexture')]
        if texture
    })
    remap = {original: index for index, original in enumerate(image_indices)}
    for item in document['materials']:
        pbr = item['pbrMetallicRoughness']
        for texture in (item.get('normalTexture'), pbr.get('baseColorTexture'), pbr.get('metallicRoughnessTexture')):
            if texture:
                texture['index'] = remap[texture['index']]
    if image_indices:
        for index in image_indices:
            document['textures'].append({'source': len(document['images'])})
            document['images'].append({'bufferView': buffer_view(images[index]), 'mimeType': 'image/png'})
    else:
        del document['images'], document['textures']
    blob.extend(b'\x00' * (-len(blob) % 4))
    document['buffers'] = [{'byteLength': len(blob)}]
    write_glb(OUTPUT / filename, document, blob)


def tileset(filename, root):
    write_tileset(OUTPUT / filename, root, ENU_TO_ECEF)


def build_city_block(index, east, north, variant=0):
    rng = random.Random(7200 + index + variant * 101)
    parts = [box('paint', east, north, -0.64, 500, 500, 0.39)]
    shore = -250
    if north < shore:
        parts.append(box('harbor-water', east, north, -0.36, 500, shore - north, 0.25))
    for row in range(max(north + 12, shore + 12), north + 480, 52 + variant * 5):
        parts.append(box('road', east, row - 10, -0.24, 500, 5, 0.06))
        for column in range(east + 13, east + 480, 39):
            if -145 < column < 145 and -127 < row < 175:
                continue
            height = rng.uniform(8, 30)
            width = rng.uniform(15, 29)
            parts.append(box(rng.choice(['paint', 'trim', 'roof', 'stone']), column, row, -0.2,
                             width, rng.uniform(17, 37), height))
            parts.append(box('roof', column + 2, row + 3, height - 0.2, width - 4, 12, 0.4))
    return parts


# 粗模先提供整条街的覆盖，细节按东西两段替换。延迟参数只加到细节资源上。
def street_branch(detail_delay, suffix=''):
    def source(name):
        options = [suffix] if suffix else []
        if detail_delay and name != 'coarse':
            options.append('detailDelay=3000')
        return f'{name}.glb' + ('?' + '&'.join(options) if options else '')

    details = [tile((left, -12.2, -0.2, right, 12.2, 10), 0, source(name)) for left, right, name in
               [(-18, 0, 'west'), (0, 18, 'east')]]
    return tile((-18, -12.2, -0.2, 18, 12.2, 10), 1.15, source('coarse'), details, 'REPLACE')


def export_study():
    city = generate(OUTPUT, tile)
    blocks = [(-500, -500), (0, -500), (-500, 0), (0, 0)]
    def overview(parts):
        return [part for part in parts if part[0] != 'roof' or part[1][5] - part[1][2] > 1]

    sign_texture().save(OUTPUT / 'storefront-sign.png', optimize=True)
    for variant in (1, 2):
        suburb_skyline = []
        for index, (east, north) in enumerate(blocks):
            parts = build_city_block(index, east, north, variant)
            suburb_skyline.extend(overview(parts))
        suburb_skyline.extend((('stone' if name == 'concrete' else name), bounds, repeated)
                              for name, bounds, repeated in district())
        export_glb(f'pressure-overview-{variant}.glb', suburb_skyline, [])
    for delayed in (False, True):
        suffix = '-delayed' if delayed else ''
        center = street_branch(delayed)
        tileset(f'city{suffix}.json', tile((-510, -500, -1, 550, 500, 96), 130,
                                          children=[city, center], refine='ADD'))
        # 压力场景平移复用城区资产，远处先用低成本的概览模型。
        suburbs = []
        for row in range(-2, 3):
            for column in range(-2, 3):
                if row == column == 0:
                    continue
                offset = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, column * 1000, row * 1000, 0, 1]
                district_id = f'{column}-{row}'
                variant = 1 + (row + column) % 2
                local_city = tile((-510, -500, -1, 550, 500, 96), 5, f'pressure-overview-{variant}.glb', [city], 'REPLACE')
                suburbs.append({**tile((-510, -500, -1, 550, 500, 96), 130,
                                       children=[local_city, street_branch(False, f'block={district_id}')],
                                       refine='ADD'), 'transform': offset})
        tileset(f'pressure{suffix}.json', tile((-2510, -2500, -1, 2550, 2500, 96), 240,
                                               children=[city, center, *suburbs], refine='ADD'))


def export():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    # 图像顺序与 material_library 中的纹理索引对应。
    pixels = [*texture('brick'), *texture('concrete'), sign_texture(),
              *pavement_texture(PAVEMENT_BOUNDS), *worn_metal_texture()]
    images = []
    for image in pixels:
        buffer = io.BytesIO()
        image.save(buffer, format='PNG', optimize=True)
        images.append(buffer.getvalue())

    west, east = street(-18, 0, True), street(0, 18, True)
    coarse = street(-18, 18, False)
    export_glb('west.glb', west, images)
    export_glb('east.glb', east, images)
    export_glb('coarse.glb', coarse, images)

    street_bounds = (-18, -12.2, -0.2, 18, 12.2, 10)
    (OUTPUT / 'manifest.json').write_text(json.dumps({
        'version': 'harbor-street-3',
        'origin': ORIGIN,
        'streetBounds': street_bounds,
        'glbAxes': ['east', 'up', '-north'],
        'puddle': {'outline': PUDDLE, 'height': PUDDLE_HEIGHT},
    }, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    if '--study' not in sys.argv:
        export()
    export_study()

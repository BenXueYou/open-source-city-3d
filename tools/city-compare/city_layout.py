"""Generate the waterfront district, street furniture and shared facade atlas."""

import json
import math
import random
import struct
from collections import defaultdict

from PIL import Image, ImageDraw, ImageFont

from gltf_writer import write_glb


WALLS = ['#cc956f', '#e0d1af', '#a75c45', '#a8b4b7', '#728f94', '#54828e', '#667e91', '#d9bb97']
SHOPS = ['BAKERY', 'NORTH BOOKS', 'ATELIER', 'MARINA', 'STUDIO 17', 'DAILY MARKET', 'FLORA', 'BISTRO',
         'ROASTERS', 'TRATTORIA', 'CYCLE CLUB', 'PORT HOTEL', 'RECORDS', 'GALLERY', 'PHARMACY', 'TEA ROOM']
TRIMS = ['#873e32', '#234941', '#344658', '#936238', '#404842', '#a54d33', '#21645e', '#495062']
PALETTE = {
    'asphalt': '#49545d', 'paved': '#acaa9f', 'curb': '#d5d0c0', 'stripe': '#ebe5cc', 'lane': '#edb050',
    'roof': '#686d70', 'rim': '#a5a39a', 'zinc': '#445361', 'ivory': '#e6d9bd', 'steel': '#364755',
    'sand': '#c99767', 'terracotta': '#b75e42', 'brick': '#914c39', 'glass': '#254555', 'dark': '#182631',
    'teal': '#397f80', 'sea': '#327585', 'ripple': '#59939a', 'deck': '#a5754e', 'soil': '#594738',
    'lawn': '#789464', 'leaf': '#417353', 'pine': '#23584d', 'lime': '#78984e', 'gold': '#be913d',
    'rust': '#a94e2e', 'trunk': '#675444', 'lamp': '#ffe0a1', 'red': '#a83628', 'silver': '#a4bbc3',
    'blue': '#476983', 'white': '#ece4ce', 'light': '#fff4cf', 'tail': '#e94e32', 'shadow': '#303b43',
}
COLORS = list(PALETTE)
SIZE = 2048
PANEL = 512
FACES = [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7)]


def atlas(output):
    rng = random.Random(193)
    base = Image.new('RGB', (SIZE, SIZE), '#383e44')
    light = Image.new('RGB', base.size)
    draw = ImageDraw.Draw(base)
    glow = ImageDraw.Draw(light)
    for style, wall in enumerate(WALLS):
        left, top = style % 4 * PANEL, style // 4 * PANEL
        draw.rectangle((left, top, left + 511, top + 511), wall)
        glazed = style in (4, 5, 6)
        for floor in range(4):
            bottom = top + (floor + 1) * 128 - 1
            draw.rectangle((left, bottom - 6, left + 511, bottom), '#596369' if glazed else '#8f8174')
            if not glazed:
                for line in range(bottom - 119, bottom - 7, 12):
                    draw.line((left, line, left + 511, line), '#ac8b76' if style == 2 else wall)
            for column in range(4):
                west = left + column * 128 + (4 if glazed else 19)
                east = left + (column + 1) * 128 - (4 if glazed else 19)
                sill = bottom - (12 if glazed else 25)
                head = bottom - (125 if glazed else 109)
                draw.rectangle((west - 3, head - 4, east + 3, sill + 6), '#394650')
                lit = rng.random() < (0.13 if glazed else 0.23)
                tint = rng.choice(['#edc186', '#ffe1a6', '#c99a6c']) if lit else rng.choice(['#294450', '#385869', '#426272', '#253948'])
                draw.rectangle((west, head, east, sill), tint)
                if lit:
                    glow.rectangle((west, head, east, sill), '#9e7144')
                else:
                    draw.rectangle((west, head, east, head + 20), '#546d77')
                for image in (draw, glow):
                    frame = '#273841' if image is draw else 'black'
                    image.line(((west + east) // 2, head, (west + east) // 2, sill), frame, 4)
                    image.line((west, head + 21, east, head + 21), frame, 3)
                if not glazed:
                    draw.rectangle((west - 6, sill + 3, east + 6, sill + 8), '#dfd0b7')
    for index, title in enumerate(SHOPS):
        left = index % 4 * PANEL
        top = 1024 + index // 4 * 224
        trim = TRIMS[index % 8]
        draw.rectangle((left, top, left + 511, top + 223), trim)
        for panel in range(5):
            start = left + 13 + panel * 99
            tint = rng.choice(['#d7ad77', '#937d66', '#56717b', '#b3a589'])
            draw.rectangle((start, top + 61, start + 88, top + 202), tint)
            glow.rectangle((start, top + 61, start + 88, top + 202), '#784721')
            for shelf in (114, 147, 180):
                draw.rectangle((start, top + shelf, start + 87, top + shelf + 4), '#493e33')
                for item in range(7):
                    offset = start + item * 12 + 2
                    draw.rectangle((offset, top + shelf - rng.randint(7, 24), offset + 8, top + shelf - 1), rng.choice(TRIMS))
            draw.line((start, top + 78, start + 88, top + 78), trim, 6)
            draw.line((start + 2, top + 122, start + 47, top + 62), '#b8b3a2', 3)
        for image in (draw, glow):
            image.text((left + 256, top + 29), title, font=ImageFont.load_default(33), anchor='mm', fill='#ffe8b1')
    for index, (name, color) in enumerate(PALETTE.items()):
        left, top = index % 32 * 64, 1920 + index // 32 * 64
        draw.rectangle((left, top, left + 63, top + 63), color)
        if name in ('light', 'lamp', 'tail'):
            glow.rectangle((left, top, left + 63, top + 63), color)
    for name, image in [('facades', base), ('windows', light)]:
        for size in (512, 1024):
            image.resize((size, size), Image.Resampling.LANCZOS).save(output / f'city-{name}-{size}.png', optimize=True)


class Mesh:
    def __init__(self):
        self.vertices = bytearray()
        self.indices = bytearray()
        self.low = [math.inf] * 3
        self.high = [-math.inf] * 3

    def face(self, points, color):
        first, second, third = points[:3]
        edge = [second[axis] - first[axis] for axis in range(3)]
        side = [third[axis] - first[axis] for axis in range(3)]
        normal = [edge[axis - 2] * side[axis - 1] - edge[axis - 1] * side[axis - 2] for axis in range(3)]
        length = math.hypot(*normal)
        if length < 1e-7:
            return
        normal = [value / length for value in normal]
        if isinstance(color, tuple):
            left, top, right, bottom = color
        else:
            index = COLORS.index(color)
            left = right = index % 32 * 64 + 32
            top = bottom = 1920 + index // 32 * 64 + 32
        slot = len(self.vertices) // 28
        for (east, north, up), (horizontal, vertical) in zip(points, [(left, bottom), (right, bottom), (right, top), (left, top)]):
            point = (east, up, -north)
            for axis, value in enumerate(point):
                self.low[axis] = min(self.low[axis], value)
                self.high[axis] = max(self.high[axis], value)
            self.vertices.extend(struct.pack('<6f2H', *point, normal[0], normal[2], -normal[1],
                                             round(horizontal * 65535 / SIZE), round(vertical * 65535 / SIZE)))
        self.indices.extend(struct.pack('<3I', slot, slot + 1, slot + 2))
        if len(points) == 4:
            self.indices.extend(struct.pack('<3I', slot, slot + 2, slot + 3))

    def flat(self, color, east, north, level, width, depth):
        self.face([(east, north, level), (east + width, north, level),
                   (east + width, north + depth, level), (east, north + depth, level)], color)

    def box(self, color, east, north, level, width, depth, height, roof=None):
        corners = [(east, north), (east + width, north), (east + width, north + depth), (east, north + depth)]
        points = [(horizontal, vertical, altitude) for altitude in (level, level + height) for horizontal, vertical in corners]
        for index, order in enumerate(FACES):
            self.face([points[vertex] for vertex in order], roof if roof and index == 4 else color)

    def write(self, output, filename):
        count = len(self.vertices) // 28
        resolution = 1024 if 'street' in filename else 512
        size = len(self.vertices) + len(self.indices)
        def attribute(component, kind, offset, **extra):
            return dict(bufferView=0, componentType=component, count=count, type=kind, byteOffset=offset, **extra)
        data = {
            'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0}],
            'buffers': [{'byteLength': size}],
            'bufferViews': [dict(buffer=0, byteLength=len(self.vertices), byteStride=28, target=34962),
                            dict(buffer=0, byteOffset=len(self.vertices), byteLength=len(self.indices), target=34963)],
            'accessors': [attribute(5126, 'VEC3', 0, min=self.low, max=self.high),
                          attribute(5126, 'VEC3', 12), attribute(5123, 'VEC2', 24, normalized=True),
                          dict(bufferView=1, componentType=5125, count=len(self.indices) // 4, type='SCALAR')],
            'images': [{'uri': f'city-facades-{resolution}.png'}, {'uri': f'city-windows-{resolution}.png'}],
            'textures': [{'source': 0}, {'source': 1}],
            'materials': [{'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0, 'roughnessFactor': 0.78},
                           'emissiveTexture': {'index': 1}, 'emissiveFactor': [0.76, 0.66, 0.58]}],
            'meshes': [{'primitives': [{'attributes': {'POSITION': 0, 'NORMAL': 1, 'TEXCOORD_0': 2}, 'indices': 3, 'material': 0}]}],
        }
        write_glb(output / filename, data, self.vertices, self.indices)


def building(mesh, east, north, width, depth, floors, style, shop, detailed):
    height = 4.2 + floors * 3.3
    mesh.box('steel', east, north, 0.14, width, depth, 4.06)
    for start in range(0, floors, 4):
        rows = min(4, floors - start)
        left = style % 4 * PANEL
        top = style // 4 * PANEL
        wall = (left + 2, top + 2, left + 510, top + 128 * rows - 2)
        mesh.box(wall, east, north, 4.2 + start * 3.3, width, depth, rows * 3.3, 'roof')
    mesh.box('rim', east - 0.18, north - 0.18, height, width + 0.36, depth + 0.36, 0.42, 'roof')
    if style in (0, 2, 7) and floors < 6:
        roof = height + 0.42
        ridge = roof + min(width, depth) * 0.19
        south_west, south_east = (east, north, roof), (east + width, north, roof)
        north_west, north_east = (east, north + depth, roof), (east + width, north + depth, roof)
        left, right = (east + 3, north + depth / 2, ridge), (east + width - 3, north + depth / 2, ridge)
        tint = ['terracotta', 'brick', 'zinc'][shop % 3]
        mesh.face([south_west, south_east, right, left], tint)
        mesh.face([south_east, north_east, right], tint)
        mesh.face([north_east, north_west, left, right], tint)
        mesh.face([north_west, south_west, left], tint)
        mesh.box('brick', east + 3, north + depth * 0.33, roof, 1, 1.25, ridge - roof + 0.7)
    elif floors < 13:
        mesh.box('zinc', east + width * 0.25, north + depth * 0.2, height + 0.42, width * 0.4, depth * 0.36, 1.55, 'rim')
    if floors >= 13:
        mesh.box('glass', east + 3, north + 3, height + 0.42, width - 6, depth - 6, 2.8, 'silver')
        mesh.box('lamp', east + 3, north + 3, height + 3.21, width - 6, depth - 6, 0.18)
        mesh.box('steel', east + width / 2, north + depth / 2, height + 3.39, 0.32, 0.32, 6)
    corners = [(east, north), (east + width, north), (east + width, north + depth), (east, north + depth)]
    for side, (start_x, start_y) in enumerate(corners):
        end_x, end_y = corners[(side + 1) % 4]
        length = math.hypot(end_x - start_x, end_y - start_y)
        lanes = max(1, round(length / 8))
        dx, dy = (end_x - start_x) / length, (end_y - start_y) / length
        def point(distance, altitude, offset=0.045):
            return start_x + dx * distance + dy * offset, start_y + dy * distance - dx * offset, altitude
        for lane in range(lanes):
            sign = (shop + side + lane) % len(SHOPS)
            left, top = sign % 4 * PANEL, 1024 + sign // 4 * 224
            begin, end = lane * length / lanes + 0.14, (lane + 1) * length / lanes - 0.14
            mesh.face([point(begin, 0.22), point(end, 0.22), point(end, 4), point(begin, 4)],
                      (left + 2, top + 2, left + 510, top + 222))
            if not detailed:
                continue
            trim = ['rust', 'teal', 'sand', 'ivory'][sign % 4]
            mesh.face([point(begin, 2.88, 1.2), point(end, 2.88, 1.2), point(end, 3.12), point(begin, 3.12)], trim)
            mesh.face([point(begin, 2.68, 1.2), point(end, 2.68, 1.2), point(end, 2.88, 1.2), point(begin, 2.88, 1.2)], trim)
            for distance in (begin, end):
                base_x, base_y, _ = point(distance, 0, 0.11)
                mesh.box('ivory', base_x - 0.11, base_y - 0.11, 0.15, 0.22, 0.22, 3.98)
            door = begin + 0.54 if sign % 2 else end - 1.96
            for start, stop, lower, upper, distance, color in [
                (door, door + 1.49, 0.18, 2.68, 0.075, 'zinc'),
                (door + 0.09, door + 1.4, 0.49, 2.48, 0.1, 'glass'),
                (door + 0.21, door + 0.27, 1, 1.46, 0.13, 'sand'),
                (begin, end, 0.16, 0.35, 0.13, trim),
                (begin, end, 2.68, 2.76, 1.21, 'ivory'),
            ]:
                mesh.face([point(start, lower, distance), point(stop, lower, distance),
                           point(stop, upper, distance), point(start, upper, distance)], color)
            mesh.face([point(door - 0.16, 0.16, 0.57), point(door + 1.65, 0.16, 0.57),
                       point(door + 1.65, 0.16), point(door - 0.16, 0.16)], 'rim')
    if detailed:
        mesh.box('ivory', east - 0.25, north - 0.25, 4.12, width + 0.5, depth + 0.5, 0.19)
        for floor in range(2, floors, 3):
            mesh.box('zinc' if style >= 4 else 'rim', east - 0.25, north - 0.25,
                     4.16 + floor * 3.3, width + 0.5, depth + 0.5, 0.16)
        for index in range(3):
            mesh.box('silver', east + 1.2 + index * 1.7, north + 1, height + 0.42, 1.5, 1.3, 0.72, 'zinc')


def tree(mesh, east, north, seed, detailed):
    rng = random.Random(seed)
    height = rng.uniform(3.9, 6.5)
    radius = rng.uniform(1.45, 2.4)
    mesh.box('trunk', east - 0.14, north - 0.14, 0.11, 0.28, 0.28, height * 0.72)
    leaf = rng.choice(['leaf', 'pine', 'lime', 'gold'])
    segments = 8 if detailed else 5
    crown = []
    for index in range(segments):
        angle = index * math.tau / segments
        size = radius * rng.uniform(0.8, 1.1)
        crown.append((east + size * math.cos(angle), north + size * math.sin(angle), height * rng.uniform(0.63, 0.87)))
    cap = [(east + (point[0] - east) * 0.72, north + (point[1] - north) * 0.72,
            height + rng.uniform(-0.25, 0.25)) for point in crown]
    for index, point in enumerate(crown):
        following = crown[(index + 1) % segments]
        upper = cap[(index + 1) % segments]
        mesh.face([point, following, upper, cap[index]], leaf)
        mesh.face([cap[index], upper, (east + 0.22, north, height + 0.55)], leaf)
        mesh.face([following, point, (east, north, height * 0.44)], 'pine')
    if detailed:
        mesh.box('rim', east - 0.87, north - 0.87, 0.14, 1.74, 1.74, 0.12, 'soil')


def car(mesh, east, north, body, detailed):
    mesh.box(body, east, north, 0.24, 4.35, 1.82, 0.72)
    mesh.box('glass', east + 0.78, north + 0.09, 0.96, 2.55, 1.64, 0.63, body)
    if detailed:
        mesh.box(body, east + 0.74, north + 0.06, 1.57, 2.64, 1.7, 0.09)
        mesh.box(body, east + 1.83, north + 0.06, 0.96, 0.13, 1.7, 0.61)
        mesh.box('silver', east - 0.045, north + 0.14, 0.32, 0.08, 1.54, 0.1)
        mesh.box('white', east - 0.05, north + 0.67, 0.52, 0.06, 0.5, 0.16)
        for offset in (0.56, 3.19):
            mesh.box('dark', east + offset, north - 0.04, 0.01, 0.63, 1.9, 0.63)
            mesh.box('silver', east + offset + 0.12, north - 0.06, 0.14, 0.38, 1.94, 0.38)
        for offset in (0.2, 1.32):
            mesh.box('tail', east - 0.02, north + offset, 0.59, 0.05, 0.3, 0.17)
            mesh.box('light', east + 4.32, north + offset, 0.59, 0.05, 0.3, 0.17)


def block(mesh, east, north, detailed, variant, footprints):
    seed = (north + 500) * 1201 + east + variant * 97
    rng = random.Random(seed)
    park = (east, north) in [(-150, 0), (50, -200), (250, 200), (-350, 200), (350, -100)]
    downtown = 50 <= east <= 250 and 0 <= north <= 200
    central = east == -50 and north == 0
    mesh.box('curb', east + 6, north - 3.48, -0.07, 88, 90.9, 0.205, 'paved')
    mesh.flat('lawn' if park else 'paved', east + 10, north + 1, 0.142, 80, 81.8)
    if park:
        mesh.flat('sand', east + 46, north, 0.16, 8, 84)
        mesh.flat('sand', east + 10, north + 39, 0.16, 80, 5)
        mesh.box('ivory', east + 58, north + 9, 0.145, 25, 23, 0.36, 'sea')
        for index in range(32):
            tree(mesh, east + 13 + 8 * (index % 4) + (45 if index >= 16 else 0),
                 north + 48 + 9 * (index // 4 % 4), seed + index, detailed)
    else:
        for row in range(3):
            for column in range(4):
                if central and row == 0 and column in (1, 2):
                    continue
                if north == -100 and east == -50 and column == 1 and row == 2:
                    continue
                width = rng.uniform(15.4, 19.3)
                depth = rng.uniform(16.4, 22.8)
                west = east + 10.4 + column * 20.2
                south = north + row * 29.7 + (0 if row == 0 else rng.uniform(0, 1.8))
                floors = rng.randint(7, 18) if downtown else rng.randint(2, 7)
                if north < -100:
                    floors = rng.randint(1, 4)
                if (east, north, row, column) == (50, 100, 0, 3):
                    floors = 24
                style = rng.choice([4, 5, 6]) if downtown else rng.choice([0, 1, 2, 3, 7])
                building(mesh, west, south, width, depth, floors, style, rng.randrange(16), detailed)
                if footprints is not None:
                    footprints.append([round(value, 2) for value in (west, south, west + width, south + depth)])
    if detailed:
        for offset in range(6, 94, 2):
            if not central or abs(east + offset) > 18:
                mesh.flat('rim', east + offset, north - 3.4, 0.141, 0.023, 3.4)
            mesh.flat('rim', east + 6, north + offset - 6, 0.141, 4, 0.023)
        mesh.flat('ivory', east + 6, north - 3.48, 0.14, 88, 0.18)
        mesh.flat('ivory', east + 6, north - 3.48, 0.14, 0.18, 90.9)
    if central:
        mesh.flat('paved', -19, 12, 0.151, 38, 17)
        for offset in range(-16, 19, 6):
            tree(mesh, offset, 17, seed + 54 + offset, detailed)
    for offset in (11, 26, 42, 59, 76, 89):
        if central and 30 <= offset <= 70:
            continue
        tree(mesh, east + offset, north - 2.13, seed + offset, detailed)
        tree(mesh, east + 7.8, north + offset - 6, seed - offset, detailed)
    for offset in (18, 53, 84):
        if central and offset == 53:
            continue
        mesh.box('steel', east + offset, north - 3.1, 0.13, 0.13, 0.13, 5.6)
        mesh.box('lamp', east + offset - 0.16, north - 4.14, 5.63, 0.47, 1.18, 0.16)
    for offset in (12, 31, 56, 74):
        if central and 29 <= offset < 72:
            continue
        if rng.random() < 0.67:
            car(mesh, east + offset + rng.uniform(0, 3), north - 5.82, rng.choice(['red', 'teal', 'silver', 'white', 'blue']), detailed)
    for offset in range(12, 90, 8):
        if not central or abs(east + offset) > 21:
            mesh.flat('lane', east + offset, north - 8.06, 0.012, 3.4, 0.14)
        mesh.flat('stripe', east - 0.08, north + offset - 10, 0.013, 0.16, 3.4)
    for index in range(8):
        mesh.flat('stripe', east + 7.3, north - 12 + index * 1.07, 0.019, 3.6, 0.53)
        mesh.flat('stripe', east - 5 + index * 1.35, north - 2.7, 0.019, 0.68, 3.4)
    if detailed:
        for offset in (22, 81):
            mesh.box('deck', east + offset, north - 2.7, 0.57, 2.1, 0.5, 0.12)
            mesh.box('deck', east + offset, north - 2.23, 0.55, 2.1, 0.1, 0.61)
            for delta in (0.16, 1.8):
                mesh.box('steel', east + offset + delta, north - 2.61, 0.13, 0.09, 0.3, 0.44)
        mesh.box('steel', east + 6.5, north - 2.8, 0.14, 0.16, 0.16, 3.7)
        mesh.box('dark', east + 6.42, north - 3.02, 2.56, 0.36, 0.24, 1.12)
        mesh.box('tail', east + 6.47, north - 3.04, 3.32, 0.26, 0.04, 0.25)


def marina(mesh):
    mesh.flat('sea', -450, -500, -0.55, 1000, 182)
    mesh.box('zinc', -450, -319, -1, 1000, 5, 1.17, 'deck')
    rng = random.Random(529)
    for index in range(450):
        mesh.flat('ripple', rng.uniform(-449, 540), rng.uniform(-499, -320), -0.53, rng.uniform(2, 10), 0.17)
    for east in range(-450, 500, 100):
        mesh.box('deck', east, -400, -1, 5, 83, 1.24)
        for index in range(5):
            north = -392 + 14 * index
            hull = [(east + 6, north), (east + 10, north), (east + 10, north + 7.4),
                    (east + 8, north + 11.5), (east + 6, north + 7.4)]
            for side, (west, south) in enumerate(hull):
                right, top = hull[(side + 1) % len(hull)]
                mesh.face([(west, south, -0.63), (right, top, -0.63), (right, top, 0.51), (west, south, 0.51)], 'ivory')
                mesh.face([(west, south, 0.51), (right, top, 0.51), (east + 8, north + 5, 0.51)], 'deck')
            mesh.box('white', east + 6.5, north + 2, 0.51, 3, 5, 1.2, 'silver')
            mesh.box('glass', east + 6.4, north + 3, 1.2, 3.2, 2.6, 0.38)
            mast = rng.uniform(6, 10)
            mesh.box('steel', east + 8, north + 4, 1.71, 0.09, 0.09, mast)
            mesh.box('ivory', east + 6.28, north + 1.78, 1.73, 3.44, 5.38, 0.09)
            if index % 2 == 0:
                sail = [(east + 8.1, north + 4.1, 2.15), (east + 8.6, north + 9.5, 2.15),
                        (east + 8.1, north + 4.1, mast + 1.35)]
                mesh.face(sail, 'white')
                mesh.face(sail[::-1], 'white')
        for plank in range(110):
            mesh.flat('soil', east, -399 + plank * 0.72, 0.245, 5, 0.025)
        for bollard in range(10):
            mesh.box('steel', east + 4.5, -398 + bollard * 8, 0.24, 0.28, 0.28, 0.62, 'silver')
        for offset in range(0, 100, 10):
            mesh.box('steel', east + offset, -318, 0.17, 0.12, 0.12, 1.06)
            mesh.box('silver', east + offset, -318, 1.23, 10, 0.1, 0.1)


def generate(output, tile):
    atlas(output)
    footprints = defaultdict(list)
    coast = Mesh()
    marina(coast)
    coast.flat('asphalt', -450, -318, -0.015, 1000, 818)
    for east in range(-450, 550, 100):
        for north in range(-300, 500, 100):
            coast.flat('paved', east + 6, north - 3.48, 0.005, 88, 90.9)
    coast.write(output, 'city-coast.glb')
    sectors = []
    for row in range(4):
        for column in range(5):
            west = -500 + column * 200
            south = -300 + row * 200
            sector = row * 5 + column
            for detailed in (False, True):
                mesh = Mesh()
                for east in range(west + 50, west + 250, 100):
                    for north in (south, south + 100):
                        block(mesh, east, north, detailed, 0, footprints[str(sector)] if detailed else None)
                name = f'city-{sector}-{"street" if detailed else "skyline"}.glb'
                mesh.write(output, name)
                bounds = (west + 40, south - 13, -0.25, west + 245, south + 192, 96)
                if detailed:
                    sectors.append(tile(bounds, 1.35, proxy, [tile(bounds, 0, name)], 'REPLACE'))
                else:
                    proxy = name
    (output / 'city-footprints.json').write_text(json.dumps(footprints, separators=(',', ':')), encoding='utf-8')
    return tile((-510, -500, -1, 550, 500, 96), 130, 'city-coast.glb', sectors, 'ADD')

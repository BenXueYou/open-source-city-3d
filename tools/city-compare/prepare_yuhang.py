"""python tools/city-compare/prepare_yuhang.py [cache-dir] (NumPy, Pillow, Shapely 2, requests)
Geometry © OpenStreetMap contributors, ODbL 1.0. Local ground metres, south = +Z.
"""
import io
import json
import math
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import time

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
import requests
from shapely import LineString, Polygon, box, get_parts, polygonize
from shapely.geometry.polygon import orient

OUTPUT = Path('public/hangzhou-sandbox')
EXTENT = 5700  # Keep a context margin beyond the 5 km camera boundary.
BOUNDS = box(-EXTENT, -EXTENT, EXTENT, EXTENT)
SIZE = 4096
SCALE = SIZE / (2 * EXTENT)
WALK = [[151, -122], [176, -62], [192, -13], [205, 27], [225, 89], [235, 119]]

# Artistic massing where the source lacks height and floor counts.
CAMPUS = {'海创园4幢': 56, '海创园5栋': 48, '海创园3栋': 36,
          '海创园18幢': 52, '海创园19幢': 40, '海创园6幢': 22}
WIDTH = {'motorway': 15, 'trunk': 13, 'trunk_link': 7, 'motorway_link': 7,
         'primary': 12, 'secondary': 11, 'tertiary': 9, 'unclassified': 7,
         'residential': 6, 'service': 5, 'pedestrian': 4, 'footway': 2, 'path': 2}
CORRIDORS = ['文一西路', '高教路', '余杭塘路', '良睦路', '文二西路', '荆长路', '五常大道', '绿汀路', '天目山西路']


def download(path, url, params):
    if not path.exists():
        response = requests.get(url, params=params, headers={'User-Agent': 'HangzhouCity3D/1.0'}, timeout=60)
        response.raise_for_status()
        path.write_bytes(response.content)
        time.sleep(1)
    return path.read_bytes()


def extract(folder):
    elements = {}
    for i in range(3):
        for j in range(3):
            x, y = 119.9527 + i * .04, 30.233 + j * .034
            bbox = f'{x:.5f},{y:.5f},{x+.04:.5f},{y+.034:.5f}'
            raw = download(folder / f'{i}{j}.json', 'https://api.openstreetmap.org/api/0.6/map.json', {'bbox': bbox})
            for item in json.loads(raw)['elements']:
                elements[item['type'], item['id']] = item
    return elements.values()


def rings(polygon):
    def points(line):
        return [[round(x, 1), round(z, 1)] for x, z in line.coords[:-1]]
    polygon = orient(polygon)
    return [points(polygon.exterior)] + [points(hole) for hole in polygon.interiors]


def features(data):
    nodes = {e['id']: (round((e['lon'] - 120.0127) * 96100, 1), round((30.284 - e['lat']) * 111200, 1))
             for e in data if e['type'] == 'node'}
    ways = {e['id']: LineString([nodes[i] for i in e['nodes']]) for e in data if e['type'] == 'way'}
    members = set()
    for relation in data:
        tags = relation.get('tags', {})
        if tags.get('type') != 'multipolygon' or not ('building' in tags or tags.get('natural') == 'water'):
            continue
        parts = {'outer': [], 'inner': []}
        for part in relation['members']:
            if part['role'] in parts and part['ref'] in ways:
                parts[part['role']].append(ways[part['ref']])
                members.add(part['ref'])
        holes = list(get_parts(polygonize(parts['inner'])))
        for face in get_parts(polygonize(parts['outer'])):
            for hole in holes:
                if face.contains(hole):
                    face = face.difference(hole)
            yield tags, relation['id'], face
    for way in data:
        if way['type'] != 'way' or way['id'] in members:
            continue
        tags = way.get('tags', {})
        line = ways[way['id']]
        if tags.get('highway') in WIDTH:
            yield tags, way['id'], line
        elif line.is_closed and len(line.coords) >= 4:
            yield tags, way['id'], Polygon(line).buffer(0)

    # Approximate internal garden pool and feeder beside the central path, omitted from the extract.
    pool = Polygon([(6, 4), (18, 12), (36, 15), (54, 8), (71, 3), (55, 39),
                    (56, 68), (50, 82), (15, 93), (6, 82), (29, 69), (39, 44),
                    (37, 28), (15, 24), (-9, 12), (-25, -5), (-36, -36), (-30, -39), (-19, -9)])
    yield {'natural': 'water'}, 0, pool.buffer(5).buffer(-8).buffer(3)
    # Garden beds in Haichuang Park and around the smile-shaped pool in Xixi Campus C.
    yield {'landuse': 'grass'}, 0, Polygon([(-222,-105), (26,-193), (85,99), (-153,104)])
    yield {'landuse': 'grass'}, 0, Polygon([(321,-245), (497,-300), (596,-69), (412,2)])


def height(tags, key, area):
    name = tags.get('name', '')
    if 'height' in tags and tags['height'].replace('.', '', 1).isdigit():
        return round(float(tags['height']))
    if tags.get('building:levels', '').isdigit():
        return round(int(tags['building:levels']) * 3.4)
    if name.startswith('海创园'):
        return CAMPUS.get(name, 12 + key % 3 * 3)
    if tags['building'] in ('transportation', 'house', 'roof') or area < 170:
        return 5
    if tags['building'] in ('apartments', 'residential'):
        return 33 + key % 6 * 6
    if '大厦' in name or '智谷' in name:
        return 76 + key % 4 * 8
    if area > 7000:
        return 18 + key % 4 * 4
    return 12 + key % 7 * 4


def prepare(data):
    buildings, streets, water, lawns = [], [], [], []
    for tags, key, geometry in features(data):
        if tags.get('tunnel') or tags.get('layer', '').startswith('-') or tags.get('location') == 'underground':
            continue
        if not geometry.intersects(BOUNDS):
            continue
        far = geometry.distance(box(-850, -850, 850, 850)) > 0
        for part in get_parts(geometry.intersection(BOUNDS).simplify(1.2 if far else .25)):
            road = tags.get('highway')
            if road in WIDTH and part.geom_type == 'LineString':
                width = WIDTH[road]
                if road in ('primary', 'secondary', 'tertiary') and tags.get('oneway') != 'yes':
                    width *= 1.5
                route = CORRIDORS.index(tags['name']) + 1 if tags.get('name') in CORRIDORS else 0
                if road not in ('primary', 'secondary', 'tertiary'):
                    route = 0
                streets.append([width, route, [[round(x, 1), round(z, 1)] for x, z in part.coords]])
            elif part.geom_type != 'Polygon' or part.area < 20:
                continue
            elif tags.get('natural') == 'water':
                water.append(rings(part))
            elif tags.get('building', 'no') not in ('no', 'train_station', 'construction'):
                h = height(tags, key, part.area)
                style = 2 if key == 537752918 else int(tags.get('name', '').startswith('海创园'))
                buildings.append([h, style, rings(part)])
            elif (tags.get('landuse') in ('grass', 'forest', 'meadow', 'orchard') or
                  tags.get('natural') in ('grassland', 'wood', 'scrub', 'wetland') or tags.get('leisure') == 'park'):
                lawns.append(rings(part))
    return {'credit': '© OpenStreetMap contributors, ODbL 1.0', 'buildings': buildings,
            'streets': streets, 'water': water}, lawns


def greenery(folder):
    # As in hangzhou_vegetation.py, retain a vegetation index, not the source imagery.
    angle = math.radians(30.284)
    x = 6378137 * math.radians(120.0127)
    y = 6378137 * math.asinh(math.tan(angle))
    span = EXTENT / math.cos(angle)
    index = np.zeros((SIZE, SIZE), dtype=np.uint8)
    service = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export'
    for i in range(2):
        for j in range(2):
            a, b = x + (i-1)*span, y-j*span
            raw = download(folder / f'veg{i}{j}.png', service, {
                'bbox': f'{a},{b},{a+span},{b+span}', 'size': '2048,2048', 'bboxSR': 3857,
                'imageSR': 3857, 'format': 'png24', 'f': 'image'})
            red, green, blue = np.asarray(Image.open(io.BytesIO(raw)).convert('RGB'), dtype=np.float32).transpose(2, 0, 1)
            contrast = (green-red) / np.maximum(red+green, 38)
            score = np.clip((contrast-.012)/.085, 0, 1)*np.clip((green-blue-1)/16, 0, 1)
            index[j*2048:(j+1)*2048, i*2048:(i+1)*2048] = np.uint8(score*255)
    return Image.fromarray(index)


def terrain(folder, result, lawns):
    def pixel(path):
        return [((x+EXTENT)*SCALE, (z+EXTENT)*SCALE) for x, z in path]

    def paint(draw, areas, value):
        for outer, *holes in areas:
            draw.polygon(pixel(outer), value)
            for hole in holes:
                draw.polygon(pixel(hole), 0)

    vegetation = greenery(folder)
    paint(ImageDraw.Draw(vegetation), lawns, 200)
    footprint = Image.new('L', vegetation.size)
    paint(ImageDraw.Draw(footprint), [rings for _, _, rings in result['buildings']], 255)
    water = Image.new('L', vegetation.size)
    paint(ImageDraw.Draw(water), result['water'], 255)
    road = Image.new('L', vegetation.size)
    draw = ImageDraw.Draw(road)
    for width, _, path in result['streets'] + [[8, 0, WALK]]:
        draw.line(pixel(path), 255, width=round((width+3)*SCALE), joint='curve')
    mask = np.maximum.reduce([footprint, water, road])
    excluded = np.asarray(Image.fromarray(mask).filter(ImageFilter.MaxFilter(3)))
    green = np.asarray(vegetation.filter(ImageFilter.GaussianBlur(1.4))).copy()
    bank = np.asarray(water.filter(ImageFilter.MaxFilter(7)))
    green[bank > 0] = np.maximum(green[bank > 0], 182)
    green[mask > 0] = 0
    # Store coverage, contact shading and pavement as independent texture channels.
    shade = footprint.filter(ImageFilter.GaussianBlur(2.5))
    ground = Image.merge('RGB', (Image.fromarray(green), shade, road))
    ground.save(OUTPUT / 'yuhang-ground.webp', quality=82, method=5)

    plants = []
    def plant(x, z):
        col, row = int((x+EXTENT)*SCALE), int((z+EXTENT)*SCALE)
        if 0 <= col < SIZE and 0 <= row < SIZE and not excluded[row, col]:
            plants.append([round(x), round(z)])

    for width, _, path in result['streets'] + [[8, 0, WALK]]:
        if width < 5:
            continue
        for (x, z), (u, v) in zip(path, path[1:]):
            if abs(x) > 1150 or abs(z) > 1150:
                continue
            length = math.hypot(u-x, v-z)
            spacing = 10 if width >= 8 else 15
            for j in range(spacing//2, int(length), spacing):
                for side in (-1, 1):
                    offset = (width*.5 + 6.7)*side
                    plant(x + ((u-x)*j - (v-z)*offset)/length, z + ((v-z)*j + (u-x)*offset)/length)
    rng = np.random.default_rng(2749)
    for radius, count in [(430, 6500), (1300, 23000), (5500, 48000)]:
        for col, row in rng.integers(-int(radius*SCALE), int(radius*SCALE), size=(count, 2)) + SIZE//2:
            if green[row, col] > 85 and not excluded[row, col]:
                plant(col/SCALE-EXTENT, row/SCALE-EXTENT)
    result['plants'] = plants


if __name__ == '__main__':
    with TemporaryDirectory() as tmp:
        folder = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tmp)
        folder.mkdir(exist_ok=True, parents=True)
        result, lawns = prepare(extract(folder))
        terrain(folder, result, lawns)
        target = OUTPUT / 'yuhang.json'
        target.write_text(json.dumps(result, separators=(',', ':')) + '\n', encoding='utf-8')
        print({key: len(result[key]) for key in ('buildings', 'streets', 'water', 'plants')})

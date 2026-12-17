"""Generate the Hangzhou display vegetation layer (NumPy, Pillow, requests)."""
import io
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
import requests

PUBLIC = Path('public')
VEGETATION_DATA = Path('src/city-compare/hangzhou/data/vegetation.json')
WEST, NORTH, EAST, SOUTH = -17600, -18200, -12920, -13600
STEP = 4
SIZE = ((EAST - WEST) // STEP, (SOUTH - NORTH) // STEP)
CENTER = np.array([90590, 0, -30737])


def imagery():
    radius = 6378137
    x = radius * math.radians(120.208817) - (75856.28125 - CENTER[0])
    y = radius * math.asinh(math.tan(math.radians(30.244499))) + (-46490.81640625 - CENTER[2])
    service = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export'
    response = requests.get(service, params={
        'bbox': f'{x + WEST},{y - SOUTH},{x + EAST},{y - NORTH}',
        'size': f'{SIZE[0]},{SIZE[1]}', 'bboxSR': 3857, 'imageSR': 3857,
        'format': 'png24', 'f': 'image',
    }, timeout=40)
    response.raise_for_status()
    image = Image.open(io.BytesIO(response.content)).convert('RGB')
    if image.size != SIZE:
        raise ValueError(f'Unexpected imagery dimensions: {image.size}')
    return np.asarray(image, dtype=np.float32) / 255


def pixel(x, z):
    return (x - WEST) / STEP, (z - NORTH) / STEP


def accessor(path, gltf, index, columns):
    item = gltf['accessors'][index]
    view = gltf['bufferViews'][item['bufferView']]
    dtype = {5126: '<f4', 5125: '<u4', 5123: '<u2'}[item['componentType']]
    return np.memmap(path.parent / gltf['buffers'][view['buffer']]['uri'], dtype=dtype, mode='r',
                     offset=view.get('byteOffset', 0) + item.get('byteOffset', 0), shape=(item['count'], columns))


def mesh_exclusions(draw, path, water=False):
    gltf = json.loads(path.read_text(encoding='utf-8'))
    for primitive in gltf['meshes'][0]['primitives']:
        if not water and primitive['material'] not in {2, 4, 5, 10}:
            continue
        points = accessor(path, gltf, primitive['attributes']['POSITION'], 3)
        indices = accessor(path, gltf, primitive['indices'], 1).reshape(-1, 3)
        for start in range(0, len(indices), 160000):
            tri = points[indices[start:start + 160000]].astype(np.float64)
            if water:
                # The source water XY plane rotates onto the world XZ plane.
                tri = tri[:, :, [0, 2, 1]]
            tri -= CENTER
            xs, zs = tri[:, :, 0], tri[:, :, 2]
            hits = (xs.max(1) >= WEST) & (xs.min(1) <= EAST) & (zs.max(1) >= NORTH) & (zs.min(1) <= SOUTH)
            for face in tri[hits]:
                draw.polygon([pixel(x, z) for x, _, z in face], fill=255)


def building_footprints():
    # Project individual faces so a merged district still has open courtyards.
    path = PUBLIC / 'HZ_Web_Test/SM_Test_4Line.gltf'
    gltf = json.loads(path.read_text(encoding='utf-8'))
    buildings = Image.new('L', SIZE)
    draw = ImageDraw.Draw(buildings)
    for node in gltf['nodes']:
        if 'mesh' not in node:
            continue
        offset = np.array(node.get('translation', [0, 0, 0])) - CENTER
        for primitive in gltf['meshes'][node['mesh']]['primitives']:
            position = primitive['attributes']['POSITION']
            bounds = gltf['accessors'][position]
            a, b = offset + bounds['min'], offset + bounds['max']
            if b[0] < WEST or a[0] > EAST or b[2] < NORTH or a[2] > SOUTH:
                continue
            points = accessor(path, gltf, position, 3) + offset
            indices = accessor(path, gltf, primitive['indices'], 1).reshape(-1, 3)
            projected = (points[:, [0, 2]] - [WEST, NORTH]) / STEP
            faces = projected[indices]
            inside = ((faces.max(1) >= 0) & (faces.min(1) < SIZE)).all(1)
            for face in faces[inside]:
                draw.polygon(face.ravel().tolist(), fill=255)
    return buildings


def blurred(values, radius):
    raster = Image.fromarray(np.uint8(np.clip(values, 0, 1) * 255))
    return np.asarray(raster.filter(ImageFilter.GaussianBlur(radius)), dtype=np.float32) / 255


def main():
    red, green, blue = imagery().transpose(2, 0, 1)
    # Green contrast identifies vegetation; dark green clusters indicate likely canopy.
    contrast = (green - red) / np.maximum(green + red, .15)
    visible_green = np.clip((contrast - .017) / .079, 0, 1) * np.clip((green - blue - .005) / .072, 0, 1)
    visible_green *= np.clip((green - .11) / .15, 0, 1)
    canopy = blurred(visible_green * np.clip((.50 - green) / .28, 0, 1), 1.8)
    local = blurred(visible_green, .85)
    grove = blurred(visible_green, 3.4)
    coverage = np.clip((.6 * local + .4 * grove - .09) / .42, 0, 1)
    roads = Image.new('L', SIZE)
    water = Image.new('L', SIZE)
    mesh_exclusions(ImageDraw.Draw(roads), PUBLIC / 'HZ_Web_Test/SM_Test_Road.gltf')
    mesh_exclusions(ImageDraw.Draw(water), PUBLIC / 'water/water_delivery.gltf', water=True)
    buildings = building_footprints()
    excluded = Image.fromarray(np.maximum.reduce([roads, water, buildings]))
    street = np.asarray(roads, dtype=np.float32) / 255
    river = np.asarray(water, dtype=np.float32) / 255
    blocks = np.asarray(buildings, dtype=np.float32) / 255
    bank = np.clip(blurred(river, 10) * 4.1, 0, 1) * (1 - river)
    verge = np.clip(blurred(street, 2.4) * 3, 0, 1) * (1 - street)
    # Connect nearby patches along streets and the river, leaving a paved lip.
    apron = blurred(blocks, 2.6)
    coverage = np.maximum(coverage, np.maximum(bank * .94, verge * np.minimum(1, grove * 4.6)))
    # In open parks carry the lawn through gaps in the photographed tree crowns.
    park = np.clip((blurred(grove, 5) - .12) * 5, 0, 1)
    coverage = np.maximum(coverage, park * .88)
    coverage *= np.clip(1 - 1.12 * apron, 0, 1)
    coverage *= 1 - blurred(np.asarray(excluded) / 255, .52)
    coverage = coverage * coverage * (3 - 2 * coverage)
    ground = np.array([86, 103, 99], dtype=np.float32)
    foliage = np.array([76, 138, 83], dtype=np.float32)
    # Local contact shading anchors buildings and traces the street edge.
    paving = ground + verge[:, :, None] * 13 + apron[:, :, None] * 20
    occlusion = 1 - .46 * blurred(blocks, 1.3) - .12 * blurred(blocks, 5.5)
    lawn = foliage * (1 - .27 * canopy)[:, :, None]
    texture = paving + (lawn - paving) * coverage[:, :, None]
    texture *= occlusion[:, :, None]

    no_plants = np.asarray(excluded.filter(ImageFilter.MaxFilter(3))) > 0
    shade = Image.new('L', SIZE)
    shade_draw = ImageDraw.Draw(shade)
    random = np.random.default_rng(479038)
    plants = []
    for row in range(3, SIZE[1] - 4, 3):
        for column in range(3, SIZE[0] - 4, 3):
            x, z = np.array([column, row]) + random.integers(-1, 2, 2)
            strength = max(canopy[z, x], bank[z, x] * .68, verge[z, x] * grove[z, x] * 1.4)
            if no_plants[z, x] or coverage[z, x] < .50 or strength < .13 or random.random() > strength * 1.9:
                continue
            height = 6 + random.random() * 6.5 if strength > .24 else 1.4 + random.random() * 1.7
            plants.append([int(WEST + (x + .5) * STEP), int(NORTH + (z + .5) * STEP), round(height, 1)])
            radius = .46 * height / STEP
            shade_draw.ellipse((x - radius, z - radius, x + radius, z + radius), fill=150)

    texture *= (1 - .52 * blurred(np.asarray(shade) / 255, .85))[:, :, None]

    output = PUBLIC / 'hangzhou-sandbox'
    output.mkdir(exist_ok=True)
    Image.fromarray(np.uint8(np.round(texture))).save(output / 'vegetation.webp', lossless=True, method=6)
    data = {'bounds': [WEST, NORTH, EAST, SOUTH], 'plants': plants,
            'groundColor': ground.astype(int).tolist(), 'foliageColor': foliage.astype(int).tolist()}
    VEGETATION_DATA.write_text(json.dumps(data, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'{len(plants)} plant candidates; {np.mean(coverage > .5):.1%} estimated vegetation in image bounds')


if __name__ == '__main__':
    main()

"""Texture generation and glTF materials for the Harbor Street assets."""

import math
import random

from PIL import Image, ImageDraw, ImageFont


def smooth(value):
    value = max(0, min(1, value))
    return value * value * (3 - 2 * value)


def noise_layer(size, rng):
    grid = [[rng.random() for _ in range(size)] for _ in range(size)]

    def sample(u, v):
        x, y = u * size, v * size
        ix, iy = math.floor(x), math.floor(y)
        tx, ty = smooth(x - ix), smooth(y - iy)
        a, b = grid[iy % size], grid[(iy + 1) % size]
        left, right = ix % size, (ix + 1) % size
        return (a[left] * (1 - tx) + a[right] * tx) * (1 - ty) + (b[left] * (1 - tx) + b[right] * tx) * ty

    return sample


def pavement_texture(bounds):
    width, height = 768, 448
    left, south, right, north = bounds
    rng = random.Random(57)
    stains, mottling, grains = [noise_layer(size, rng) for size in (11, 39, 126)]
    base = Image.new('RGB', (width, height))
    relief = Image.new('L', base.size)
    surface = Image.new('RGB', base.size)
    for y in range(height):
        v = (y + 0.5) / height
        world_y = north + (south - north) * v
        for x in range(width):
            u = (x + 0.5) / width
            world_x = left + (right - left) * u
            stain, patch, grain = stains(u, v), mottling(u, v), grains(u, v)
            basin = math.hypot((world_x + 9.60) / 1.42, (world_y + 3.14) / 0.63)
            wet = smooth((1.44 - basin + 0.54 * (stain - 0.5) + 0.3 * (patch - 0.5)) / 0.56)
            grit = rng.uniform(-5, 5)
            tone = 137 + 20 * (stain - 0.5) + 20 * (patch - 0.5) + 32 * (grain - 0.5) + grit
            base.putpixel((x, y), tuple(round((tone + tint) * (1 - 0.42 * wet)) for tint in (7, 0, -12)))
            relief.putpixel((x, y), round(128 + (37 * (grain - 0.5) + grit) * (1 - 0.62 * wet)))
            surface.putpixel((x, y), (255, round(219 - 158 * wet + 25 * (patch - 0.5)), 0))
    return base, normal_map(relief), surface


def worn_metal_texture():
    size = 256
    rng = random.Random(82)
    clouds, chips = noise_layer(8, rng), noise_layer(62, rng)
    base = Image.new('RGB', (size, size))
    relief = Image.new('L', base.size)
    surface = Image.new('RGB', base.size)
    for y in range(size):
        for x in range(size):
            u, v = x / size, y / size
            cloud, chip = clouds(u, v), chips(u, v)
            rust = smooth((cloud + chip * 0.38 - 0.69) / 0.31)
            scratch = 12 if (x + y // 8) % 53 == 0 and chip > 0.36 else 0
            base.putpixel((x, y), tuple(round(clean * (1 - rust) + worn * rust + scratch)
                                        for clean, worn in zip((84, 91, 89), (134, 71, 39))))
            relief.putpixel((x, y), round(118 + chip * 45 * rust + scratch))
            surface.putpixel((x, y), (255, round(88 + rust * 144), round(205 * (1 - rust))))
    return base, normal_map(relief), surface


def normal_map(height):
    width, rows = height.size
    normals = Image.new('RGB', height.size)
    for y in range(rows):
        for x in range(width):
            horizontal = (height.getpixel(((x - 1) % width, y)) - height.getpixel(((x + 1) % width, y))) / 255
            vertical = (height.getpixel((x, (y - 1) % rows)) - height.getpixel((x, (y + 1) % rows))) / 255
            length = math.sqrt(1 + horizontal ** 2 + vertical ** 2)
            normals.putpixel((x, y), tuple(round(127.5 * (1 + value / length))
                                           for value in (horizontal, vertical, 1)))
    return normals


def texture(kind):
    size = 256
    rng = random.Random(61)
    base = Image.new('RGB', (size, size))
    height = Image.new('L', base.size)
    palette = [(154, 85, 65), (172, 101, 77), (145, 78, 60), (187, 111, 84)]
    for y in range(size):
        for x in range(size):
            grain = rng.randrange(-8, 9)
            if kind == 'brick':
                row = y // 32
                column = (x + row % 2 * 64) % 256
                joint = min(column % 128, y % 32) < 4
                tone = (174, 151, 133) if joint else palette[(row * 3 + column // 128) % 4]
                relief = 65 if joint else 183
            else:
                broad = round(5 * math.sin(x * math.tau / size) * math.cos(y * math.tau / size))
                fleck = rng.choice((0, 0, 0, 0, -18, 9))
                tone = tuple(channel + broad + fleck for channel in (144, 137, 125))
                relief = 132 + fleck
            base.putpixel((x, y), tuple(channel + grain for channel in tone))
            height.putpixel((x, y), relief + grain)
    surface = Image.new('RGB', base.size)
    for y in range(size):
        for x in range(size):
            surface.putpixel((x, y), (255, min(255, 204 + height.getpixel((x, y)) // 5), 0))
    return base, normal_map(height), surface


def sign_texture():
    image = Image.new('RGB', (768, 256), '#183a38')
    drawing = ImageDraw.Draw(image)
    drawing.rectangle((12, 12, 755, 243), outline='#ddba79', width=5)
    drawing.text((384, 100), 'HARBOR', fill='#fff1d4', font=ImageFont.load_default(111), anchor='mm')
    drawing.text((384, 192), 'COFFEE  /  01', fill='#ddba79', font=ImageFont.load_default(44), anchor='mm')
    return image


def material(color, metal=0, rough=0.8):
    return {'pbrMetallicRoughness': {'baseColorFactor': [*color, 1],
                                     'metallicFactor': metal, 'roughnessFactor': rough}}


def material_library():
    specs = {
        'brick': material((1, 1, 1)),
        'concrete': material((1, 1, 1)),
        'pavement': material((1, 1, 1), rough=1),
        'worn-metal': material((1, 1, 1), metal=1, rough=1),
        'glass': material((0.038, 0.14, 0.19), 0.38, 0.26),
        'metal': material((0.69, 0.44, 0.15), 0.7, 0.32),
        'sign': material((1, 1, 1), 0.08, 0.58),
        'trim': material((0.47, 0.38, 0.25)),
        'roof': material((0.15, 0.17, 0.16)),
        'road': material((0.12, 0.14, 0.14)),
        'harbor-water': material((0.045, 0.115, 0.15), rough=0.26),
        'greenery': material((0.10, 0.21, 0.15)),
        'soil': material((0.19, 0.15, 0.11)),
        'line': material((0.85, 0.66, 0.28)),
        'paint': material((0.27, 0.40, 0.39)),
        'puddle': material((0.031, 0.046, 0.046), rough=0.09),
        'mortar': material((0.21, 0.20, 0.17)),
        'stone': material((0.59, 0.52, 0.43)),
        'iron': material((0.075, 0.083, 0.083), 0.65, 0.46),
        'joinery': material((0.06, 0.17, 0.14), 0.1, 0.48),
        'oak': {**material((0.48, 0.28, 0.12)), 'emissiveFactor': [0.055, 0.021, 0.007]},
        'plaster': {**material((0.57, 0.43, 0.28)), 'emissiveFactor': [0.083, 0.037, 0.012]},
        'enamel': material((0.85, 0.79, 0.63), rough=0.42),
        'lamp': {**material((1, 0.72, 0.35)), 'emissiveFactor': [0.85, 0.43, 0.16]},
        'shop-glass': {
            **material((0.30, 0.49, 0.52), metal=0.14, rough=0.18),
            'alphaMode': 'BLEND',
        },
    }
    specs['shop-glass']['pbrMetallicRoughness']['baseColorFactor'][3] = 0.19
    for name, base in [('brick', 0), ('concrete', 3), ('pavement', 7), ('worn-metal', 10)]:
        pbr = specs[name]['pbrMetallicRoughness']
        pbr['baseColorTexture'] = {'index': base}
        pbr['metallicRoughnessTexture'] = {'index': base + 2}
        specs[name]['normalTexture'] = {'index': base + 1, 'scale': 0.7}
    specs['sign']['pbrMetallicRoughness']['baseColorTexture'] = {'index': 6}
    return specs

"""Bound the working set before glTF optimization. Requires numpy and Pillow."""
import copy
import json
import mmap
from pathlib import Path
import sys
import numpy as np
from hangzhou_coverage import write_coverage
from PIL import Image

source = Path('public/HZ_Web_Test').resolve()
output = Path(sys.argv[1])
output.mkdir(parents=True, exist_ok=True)
write_coverage('public/hangzhou-optimized/model-coverage.json')
textures = output / 'textures'
textures.mkdir(exist_ok=True)
for path in source.iterdir():
    if path.suffix.lower() in ('.jpg', '.png'):
        with Image.open(path) as image:
            image.thumbnail((1024, 1024))
            image.save(textures / (path.stem + '.webp'), 'WEBP', quality=85)

types = {5126: '<f4', 5125: '<u4', 5123: '<u2', 5121: 'u1', 5122: '<i2', 5120: 'i1'}
widths = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
manifest = {'layers': []}
for layer, filename in [('buildings', 'SM_Test_4Line'), ('roads', 'SM_Test_Road')]:
    doc = json.loads((source / (filename + '.gltf')).read_text(encoding='utf-8'))
    stream = (source / doc['buffers'][0]['uri']).open('rb')
    data = mmap.mmap(stream.fileno(), 0, access=mmap.ACCESS_READ)
    def read(index):
        accessor = doc['accessors'][index]
        view = doc['bufferViews'][accessor['bufferView']]
        dtype = np.dtype(types[accessor['componentType']])
        width = widths[accessor['type']]
        return np.ndarray((accessor['count'], width), dtype=dtype, buffer=data,
                          offset=view.get('byteOffset', 0) + accessor.get('byteOffset', 0),
                          strides=(view.get('byteStride', dtype.itemsize * width), dtype.itemsize))
    chunks = []
    primitives = []
    binary = bytearray()
    accessors = []
    buffer_views = []
    triangles = 0
    def append_array(array, kind):
        while len(binary) % 4:
            binary.append(0)
        start = len(binary)
        binary.extend(array.tobytes())
        buffer_views.append({'buffer': 0, 'byteOffset': start, 'byteLength': len(binary) - start})
        component = {'float32': 5126, 'uint32': 5125}[str(array.dtype)]
        accessor = {'bufferView': len(buffer_views) - 1, 'componentType': component,
                    'count': len(array), 'type': kind}
        if kind == 'VEC3':
            accessor.update(min=array.min(axis=0).tolist(), max=array.max(axis=0).tolist())
        accessors.append(accessor)
        return len(accessors) - 1
    def flush():
        global primitives, binary, accessors, buffer_views, triangles
        if not primitives:
            return
        name = f'{layer}-{len(chunks)}'
        result = {key: copy.deepcopy(doc[key]) for key in ('asset', 'materials', 'textures', 'images', 'samplers', 'extensionsUsed') if key in doc}
        for image in result.get('images', []):
            image['uri'] = 'textures/' + Path(image['uri']).stem + '.webp'
            image.pop('mimeType', None)
        result.update(scene=0, scenes=[{'nodes': [0]}], nodes=[{'mesh': 0}],
                      meshes=[{'primitives': primitives}], accessors=accessors, bufferViews=buffer_views,
                      buffers=[{'uri': name + '.bin', 'byteLength': len(binary)}])
        (output / (name + '.gltf')).write_text(json.dumps(result), encoding='utf-8')
        (output / (name + '.bin')).write_bytes(binary)
        chunks.append({'file': name + '.gltf', 'sourceTriangles': triangles})
        print(name, triangles, flush=True)
        primitives, binary, accessors, buffer_views, triangles = [], bytearray(), [], [], 0
    entries = []
    for node in doc['nodes']:
        if any(key in node for key in ('matrix', 'rotation', 'scale', 'children')):
            raise ValueError('Unsupported source node transform')
        entries.extend((primitive, node) for primitive in doc['meshes'][node['mesh']]['primitives'])
    entries.sort(key=lambda entry: entry[0]['material'])
    for primitive, node in entries:
        if primitive.get('mode', 4) != 4:
            raise ValueError('Expected triangle geometry')
        indices = read(primitive['indices']).reshape(-1)
        for start in range(0, len(indices), 300000):
            selected, inverse = np.unique(indices[start:start + 300000], return_inverse=True)
            attributes = {}
            for semantic, index in primitive['attributes'].items():
                array = read(index)[selected].astype(np.float32)
                if semantic == 'POSITION':
                    array += np.array(node.get('translation', [0, 0, 0]), dtype=np.float32)
                attributes[semantic] = append_array(array, doc['accessors'][index]['type'])
            primitives.append({'attributes': attributes, 'indices': append_array(inverse.astype(np.uint32), 'SCALAR'), 'material': primitive['material']})
            triangles += len(inverse) // 3
            if triangles >= 150000:
                flush()
    flush()
    data.close()
    stream.close()
    manifest['layers'].append({'key': layer, 'chunks': chunks})
(output / 'source.json').write_text(json.dumps(manifest), encoding='utf-8')

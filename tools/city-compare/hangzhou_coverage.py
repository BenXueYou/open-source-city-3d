"""Export building-block bounds used to select imagery resolution."""
import json
from pathlib import Path

COVERAGE_OUTPUT = Path('src/city-compare/hangzhou/data/model-coverage.json')


def write_coverage(output):
    source = Path('public/HZ_Web_Test/SM_Test_4Line.gltf')
    doc = json.loads(source.read_text(encoding='utf-8'))
    accessors = doc['accessors']
    bounds = []
    for node in doc['nodes']:
        # Public-building batches span unrelated sites. Use the original city blocks.
        if not node.get('name', '').startswith('BLDG_'):
            continue
        translation = node.get('translation', [0, 0, 0])
        positions = [accessors[p['attributes']['POSITION']] for p in doc['meshes'][node['mesh']]['primitives']]
        bounds.append([min(a['min'][0] for a in positions) + translation[0],
                       min(a['min'][2] for a in positions) + translation[2],
                       max(a['max'][0] for a in positions) + translation[0],
                       max(a['max'][2] for a in positions) + translation[2]])
    Path(output).write_text(json.dumps(bounds, separators=(',', ':')), encoding='utf-8')


if __name__ == '__main__':
    write_coverage(COVERAGE_OUTPUT)

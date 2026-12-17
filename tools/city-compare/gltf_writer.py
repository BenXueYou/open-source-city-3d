"""Write a GLB container from a glTF document and aligned binary chunks."""

import json
import struct


def write_glb(path, document, *chunks):
    # JSON 补齐到四字节边界，二进制分块按调用方在 bufferViews 中声明的顺序拼接。
    header = json.dumps(document, separators=(',', ':')).encode()
    header += b' ' * (-len(header) % 4)
    size = sum(map(len, chunks))
    with path.open('wb') as stream:
        stream.write(struct.pack('<4sII', b'glTF', 2, 28 + len(header) + size))
        stream.write(struct.pack('<I4s', len(header), b'JSON') + header)
        stream.write(struct.pack('<I4s', size, b'BIN\0'))
        for chunk in chunks:
            stream.write(chunk)

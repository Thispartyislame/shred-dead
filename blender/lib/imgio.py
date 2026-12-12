# Image IO with no dependencies beyond numpy (works in Blender's bundled Python and in `pip install bpy`):
#   write_png(path, rgba_uint8)  -> bytes written (deterministic: same pixels -> same bytes)
#   png_bytes(rgba_uint8)        -> PNG file bytes
#   read_png(path)               -> HxWx4 uint8 (8-bit RGB/RGBA/grey/palette, non-interlaced: what Aseprite etc. save)
#   read_exr(path)               -> { 'Layer.Pass.Channel': HxW float32 } for UNCOMPRESSED scanline EXRs, single or
#                                   multi-part (Blender's multilayer output with exr_codec='NONE')
import struct
import zlib
import numpy as np


# ---------------------------------------------------------------- PNG
def _chunk(tag, data):
    c = struct.pack('>I', len(data)) + tag + data
    return c + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)


def png_bytes(rgba):
    rgba = np.ascontiguousarray(rgba, dtype=np.uint8)
    h, w = rgba.shape[:2]
    if rgba.ndim == 2:
        rgba = np.stack([rgba] * 3 + [np.full_like(rgba, 255)], -1)
    if rgba.shape[2] == 3:
        rgba = np.concatenate([rgba, np.full((h, w, 1), 255, np.uint8)], 2)
    raw = np.zeros((h, w * 4 + 1), np.uint8)
    raw[:, 1:] = rgba.reshape(h, w * 4)
    hdr = struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)
    return (b'\x89PNG\r\n\x1a\n' + _chunk(b'IHDR', hdr) +
            _chunk(b'IDAT', zlib.compress(raw.tobytes(), 9)) + _chunk(b'IEND', b''))


def write_png(path, rgba):
    data = png_bytes(rgba)
    with open(path, 'wb') as f:
        f.write(data)
    return data


def _paeth(a, b, c):
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    return b if pb <= pc else c


def read_png(path):
    with open(path, 'rb') as f:
        data = f.read()
    if data[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError(path + ': not a PNG')
    pos, idat, plte, trns = 8, [], None, None
    w = h = depth = ctype = interlace = 0
    while pos < len(data):
        n, tag = struct.unpack('>I4s', data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + n]
        pos += 12 + n
        if tag == b'IHDR':
            w, h, depth, ctype, _, _, interlace = struct.unpack('>IIBBBBB', body)
        elif tag == b'PLTE':
            plte = np.frombuffer(body, np.uint8).reshape(-1, 3)
        elif tag == b'tRNS':
            trns = np.frombuffer(body, np.uint8)
        elif tag == b'IDAT':
            idat.append(body)
        elif tag == b'IEND':
            break
    if depth != 8 or interlace:
        raise ValueError(path + ': only 8-bit non-interlaced PNGs are supported here (re-save it as 8-bit RGBA)')
    ch = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[ctype]
    raw = np.frombuffer(zlib.decompress(b''.join(idat)), np.uint8).reshape(h, w * ch + 1)
    out = np.zeros((h, w * ch), np.int32)
    prev = np.zeros(w * ch, np.int32)
    for y in range(h):
        ft, line = raw[y, 0], raw[y, 1:].astype(np.int32)
        if ft == 0:
            cur = line
        elif ft == 2:
            cur = (line + prev) & 255
        else:
            cur = line.copy()
            for x in range(w * ch):
                a = cur[x - ch] if x >= ch else 0
                b = prev[x]
                c = prev[x - ch] if x >= ch else 0
                if ft == 1:
                    cur[x] = (cur[x] + a) & 255
                elif ft == 3:
                    cur[x] = (cur[x] + ((a + b) >> 1)) & 255
                else:
                    cur[x] = (cur[x] + _paeth(a, b, c)) & 255
        out[y] = cur
        prev = cur
    px = out.astype(np.uint8).reshape(h, w, ch)
    if ctype == 6:
        return px
    if ctype == 2:
        return np.concatenate([px, np.full((h, w, 1), 255, np.uint8)], 2)
    if ctype == 0:
        return np.concatenate([px] * 3 + [np.full((h, w, 1), 255, np.uint8)], 2)
    if ctype == 4:
        return np.concatenate([px[..., :1]] * 3 + [px[..., 1:]], 2)
    idx = px[..., 0]
    alpha = np.full(256, 255, np.uint8)
    if trns is not None:
        alpha[:len(trns)] = trns
    pal = np.zeros((256, 3), np.uint8)
    pal[:len(plte)] = plte
    return np.concatenate([pal[idx], alpha[idx][..., None]], 2)


# ---------------------------------------------------------------- EXR (uncompressed only)
def _cstr(b, p):
    e = b.index(b'\0', p)
    return b[p:e].decode('latin-1'), e + 1


def _header(b, p):
    attrs = {}
    while True:
        name, p = _cstr(b, p)
        if not name:
            return attrs, p
        typ, p = _cstr(b, p)
        size = struct.unpack_from('<i', b, p)[0]
        p += 4
        val = b[p:p + size]
        p += size
        if typ == 'chlist':
            chans, q = [], 0
            while val[q] != 0:
                cn, q = _cstr(val, q)
                pt = struct.unpack_from('<i', val, q)[0]
                q += 16
                chans.append((cn, pt))
            attrs[name] = chans
        elif typ == 'box2i':
            attrs[name] = struct.unpack('<4i', val)
        elif typ == 'compression':
            attrs[name] = val[0]
        elif typ == 'string':
            attrs[name] = val.decode('latin-1')
        elif typ == 'int':
            attrs[name] = struct.unpack('<i', val)[0]
        else:
            attrs[name] = val


def read_exr(path):
    with open(path, 'rb') as f:
        b = f.read()
    if struct.unpack_from('<I', b, 0)[0] != 20000630:
        raise ValueError(path + ': not an EXR')
    flags = struct.unpack_from('<I', b, 4)[0]
    multi = bool(flags & 0x1000)
    if flags & 0x200:
        raise ValueError(path + ': tiled EXR not supported')
    p, parts = 8, []
    while True:
        attrs, p = _header(b, p)
        parts.append(attrs)
        if not multi:
            break
        if b[p] == 0:
            p += 1
            break
    for a in parts:
        if a.get('compression', 0) != 0:
            raise ValueError(path + ': EXR must be saved uncompressed (exr_codec NONE)')
    # skip offset tables
    total = 0
    for a in parts:
        x0, y0, x1, y1 = a['dataWindow']
        total += a.get('chunkCount', y1 - y0 + 1)
    p += 8 * total
    out = {}
    bufs = []
    for a in parts:
        x0, y0, x1, y1 = a['dataWindow']
        w, h = x1 - x0 + 1, y1 - y0 + 1
        bufs.append({c: np.zeros((h, w), np.float32) for c, _ in a['channels']})
    sizes = {0: 4, 1: 2, 2: 4}
    dt = {0: '<u4', 1: '<f2', 2: '<f4'}
    while p < len(b):
        pi = 0
        if multi:
            pi = struct.unpack_from('<i', b, p)[0]
            p += 4
        a = parts[pi]
        x0, y0, x1, y1 = a['dataWindow']
        w = x1 - x0 + 1
        y, size = struct.unpack_from('<ii', b, p)
        p += 8
        q = p
        for cn, pt in a['channels']:
            n = w * sizes[pt]
            bufs[pi][cn][y - y0] = np.frombuffer(b, dt[pt], w, q).astype(np.float32)
            q += n
        p += size
    for a, buf in zip(parts, bufs):
        prefix = a.get('name', '')
        for cn, arr in buf.items():
            out[cn if (not prefix or cn.startswith(prefix.split('.')[0] + '.')) else prefix + '.' + cn] = arr
    return out

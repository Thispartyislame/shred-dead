# High-resolution render passes -> HD sprite frame: colour, normal map, roughness map (numpy only).
#
#   px = reduce(passes, spec)        # area downscale by spec['super'], alpha-weighted
#   rgba, nrgba, rrgba = finish(px)  # straight alpha with soft anti-aliased edges, the same alpha in all three
#
# Colour = albedo x ambient occlusion + emission (art bible: no lighting baked in except AO; the game lights the
# sprite per pixel through the normal and roughness maps). Normal map: camera space (x right, y up, z toward the
# viewer), RGB = n * 0.5 + 0.5. Roughness: greyscale. Under fully transparent pixels the values are bled outward
# from the edge, so mipmaps and linear filtering never pull in a dark fringe.
# Feet: the frame's bottom edge is the floor line (scene.place_camera), so the feet land on the bottom row.
import numpy as np


def srgb(lin):
    lin = np.clip(lin, 0, 1)
    return np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - 0.055)


def _block(a, f):
    h, w = a.shape[:2]
    return a.reshape(h // f, f, w // f, f, *a.shape[2:])


def reduce(p, spec):
    f = int(spec['super'])
    a = np.clip(p['alpha'], 0, 1).astype(np.float32)
    n = p['normal'].astype(np.float32)
    n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
    ao = 1 - spec.get('ao', 0.85) * (1 - np.clip(p['ao'], 0, 1))
    col = p['albedo'] * ao[..., None] + p['emit']
    wsum = _block(a, f).sum((1, 3))
    safe = np.maximum(wsum, 1e-6)
    n_d = _block(n * a[..., None], f).sum((1, 3))
    return {
        'alpha': wsum / (f * f),
        'color': _block(col * a[..., None], f).sum((1, 3)) / safe[..., None],
        'rough': _block(p['rough'] * a, f).sum((1, 3)) / safe,
        'normal': n_d / np.maximum(np.linalg.norm(n_d, axis=-1, keepdims=True), 1e-6),
    }


def _bleed(img, mask, steps=6):
    """Copy edge values into transparent neighbours (a few pixels) so filtering never sees black."""
    img = img.copy()
    have = mask.copy()
    for _ in range(steps):
        acc = np.zeros_like(img)
        cnt = np.zeros(mask.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            acc += np.roll(np.roll(img * have[..., None], dy, 0), dx, 1)
            cnt += np.roll(np.roll(have.astype(np.float32), dy, 0), dx, 1)
        new = ~have & (cnt > 0)
        if not new.any():
            break
        img[new] = acc[new] / cnt[new][:, None]
        have = have | new
    return img


def finish(px, spec=None):
    """-> (colour rgba, normal rgba, roughness rgba) uint8, straight alpha, identical alpha channels."""
    a8 = np.round(np.clip(px['alpha'], 0, 1) * 255).astype(np.uint8)
    m = a8 > 0
    imgs = (srgb(px['color']), px['normal'] * 0.5 + 0.5, np.repeat(px['rough'][..., None], 3, -1))
    out = []
    for img in imgs:
        img = _bleed(img, m)
        o = np.zeros(a8.shape + (4,), np.uint8)
        o[..., :3] = np.round(np.clip(img, 0, 1) * 255).astype(np.uint8)
        o[..., 3] = a8
        out.append(o)
    return out

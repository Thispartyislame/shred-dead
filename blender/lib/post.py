# High-resolution render passes -> pixel-art sprite frame + matching normal map (numpy only).
#
#   px = reduce(passes, spec)                # per frame: shaded colour, normal, depth, coverage at the sprite size
#   pal = palette([px, ...], spec['palette'])  # one limited palette shared by every frame of a sprite
#   rgba, nrgba = finish(px, pal, spec)      # palette colours, dark lines, 1 px outline, hard alpha
#
# Colour = albedo x (soft baked key light + ambient occlusion) + emission: just enough form to read when the room
# is flatly lit; the game lights the sprite again per pixel with the normal map, so the baked light stays gentle.
# Normal map: camera space (x right, y up, z toward the viewer), RGB = n * 0.5 + 0.5, the same alpha as the colour.
# Feet: the frame's bottom edge is the floor line (scene.place_camera), so the feet land on the bottom row.
import numpy as np

INK = np.array([20, 12, 28], np.float32)  # outline colour, same as the build-1 art (#140c1c)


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
    L = np.array(spec['light'], np.float32)
    L /= np.linalg.norm(L)
    amb, key = spec['shade']
    lam = np.clip(n @ L, 0, 1)
    ao = 1 - spec['ao'] * (1 - np.clip(p['ao'], 0, 1))
    lxy = L[:2] / max(np.linalg.norm(L[:2]), 1e-6)
    rim = np.clip(1 - n[..., 2], 0, 1) ** 1.5 * np.clip(n[..., :2] @ lxy, 0, 1) * spec.get('rim', 0)
    col = p['albedo'] * ((amb + key * lam) * ao + rim)[..., None] + p['emit']
    sat, con = spec.get('saturation', 1), spec.get('contrast', 1)
    if sat != 1 or con != 1:  # punchier colour and value range, done in sRGB like a paint program would
        s_ = srgb(col)
        lum = (s_ @ np.array([0.3, 0.59, 0.11], np.float32))[..., None]
        s_ = np.clip(lum + (s_ - lum) * sat, 0, 1)
        s_ = np.clip(0.5 + (s_ - 0.5) * con, 0, 1)
        col = np.where(s_ <= 0.04045, s_ / 12.92, ((s_ + 0.055) / 1.055) ** 2.4).astype(np.float32)
    wsum = _block(a, f).sum((1, 3))
    cov = wsum / (f * f)
    safe = np.maximum(wsum, 1e-6)[..., None]
    col_d = _block(col * a[..., None], f).sum((1, 3)) / safe
    n_d = _block(n * a[..., None], f).sum((1, 3))
    n_d /= np.maximum(np.linalg.norm(n_d, axis=-1, keepdims=True), 1e-6)
    z = np.where(a > 0.5, p['depth'], np.inf)
    z_d = _block(z, f).min((1, 3))
    emit_d = _block(p['emit'].max(-1) * a, f).sum((1, 3)) / np.maximum(wsum, 1e-6)
    mask = cov >= spec.get('coverage', 0.45)
    return {'mask': mask, 'color': col_d, 'normal': n_d, 'depth': z_d, 'emit': emit_d}


def _neighbours(m):
    """4-neighbour views of a 2D array padded with False/0: (left, right, up, down) as seen from each pixel."""
    pad = np.pad(m, 1)
    return pad[1:-1, :-2], pad[1:-1, 2:], pad[:-2, 1:-1], pad[2:, 1:-1]


def lines(px, spec):
    """Darken pixels that sit behind a nearer neighbour (arm in front of the body, guitar in front of the belly)."""
    t = spec.get('lines', 0)
    col = px['color'].copy()
    if not t:
        return col
    z = np.where(px['mask'], px['depth'], np.inf)
    zp = np.pad(z, 1, constant_values=np.inf)
    near = np.zeros(z.shape, bool)
    for q in (zp[1:-1, :-2], zp[1:-1, 2:], zp[:-2, 1:-1], zp[2:, 1:-1]):
        near |= q < z - t
    near &= px['mask'] & (px['emit'] < 0.2)
    col[near] *= 0.45
    return col


# ---- palette: k-means in Oklab (perceptual), deterministic ----
def _to_oklab(rgb):  # rgb in sRGB 0..1
    lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566],
                   [0.0883024619, 0.2817188376, 0.6299787005]], np.float64)
    M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099],
                   [0.0259040371, 0.7827717662, -0.8086757660]], np.float64)
    lms = np.cbrt(lin @ M1.T)
    return lms @ M2.T


def _from_oklab(lab):
    M2i = np.linalg.inv(np.array([[0.2104542553, 0.7936177850, -0.0040720468],
                                  [1.9779984951, -2.4285922050, 0.4505937099],
                                  [0.0259040371, 0.7827717662, -0.8086757660]]))
    M1i = np.linalg.inv(np.array([[0.4122214708, 0.5363325363, 0.0514459929],
                                  [0.2119034982, 0.6806995451, 0.1073969566],
                                  [0.0883024619, 0.2817188376, 0.6299787005]]))
    lin = np.clip((lab @ M2i.T) ** 3 @ M1i.T, 0, 1)
    return np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055)


def palette(frames, k):
    """frames: reduced frames (after lines()); returns k sRGB colours (uint8, k x 3) shared by all of them."""
    cols = [srgb(f['line_color'][f['mask']]) for f in frames if f['mask'].any()]
    if not cols:
        return np.zeros((1, 3), np.uint8)
    x = np.concatenate(cols).astype(np.float64)
    x = np.round(x * 255) / 255
    uniq, counts = np.unique(np.round(x * 255).astype(np.int32), axis=0, return_counts=True)
    if len(uniq) <= k:
        return uniq.astype(np.uint8)
    lab = _to_oklab(uniq / 255.0)
    w = counts.astype(np.float64)
    rng = np.random.default_rng(12345)
    # k-means++ seeding, weighted by pixel count
    cent = [lab[np.argmax(w)]]
    d2 = ((lab - cent[0]) ** 2).sum(1)
    for _ in range(1, k):
        pr = d2 * w
        i = rng.choice(len(lab), p=pr / pr.sum()) if pr.sum() > 0 else 0
        cent.append(lab[i])
        d2 = np.minimum(d2, ((lab - lab[i]) ** 2).sum(1))
    cent = np.array(cent)
    for _ in range(30):
        lbl = np.argmin(((lab[:, None, :] - cent[None]) ** 2).sum(2), 1)
        new = cent.copy()
        for j in range(k):
            sel = lbl == j
            if sel.any():
                new[j] = (lab[sel] * w[sel, None]).sum(0) / w[sel].sum()
        if np.allclose(new, cent, atol=1e-5):
            break
        cent = new
    rgb = np.round(_from_oklab(cent) * 255).astype(np.uint8)
    order = np.argsort(_to_oklab(rgb / 255.0)[:, 0])  # dark -> light, so the palette strip reads nicely
    return rgb[order]


def quantise(rgb01, pal):
    lab = _to_oklab(rgb01.astype(np.float64))
    plab = _to_oklab(pal.astype(np.float64) / 255.0)
    idx = np.argmin(((lab[:, None, :] - plab[None]) ** 2).sum(2), 1)
    return pal[idx]


def prepare(px, spec):
    px['line_color'] = lines(px, spec)
    return px


def finish(px, pal, spec):
    """-> (rgba uint8, normal rgba uint8) with identical alpha."""
    m = px['mask']
    h, w = m.shape
    rgba = np.zeros((h, w, 4), np.uint8)
    nrm = np.zeros((h, w, 4), np.uint8)
    col = px['line_color']
    rgba[m, :3] = quantise(srgb(col[m]), pal)
    rgba[m, 3] = 255
    n = px['normal'][m]
    st = spec.get('normal_step', 0)
    if st:
        q = np.round(n[:, :2] * st) / st
        z = np.sqrt(np.clip(1 - (q ** 2).sum(-1), 0, 1))
        n = np.concatenate([q, z[:, None]], 1)
        n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
    nrm[m, :3] = np.round(np.clip(n * 0.5 + 0.5, 0, 1) * 255).astype(np.uint8)
    nrm[m, 3] = 255
    if spec.get('outline', True):
        l_, r_, u_, d_ = _neighbours(m)
        ring = ~m & (l_ | r_ | u_ | d_)
        # outward direction in screen space (x right, y up): away from the filled neighbours
        ox = l_.astype(np.float32) - r_.astype(np.float32)
        oy = d_.astype(np.float32) - u_.astype(np.float32)
        on = np.stack([ox * 0.8, oy * 0.8, np.full_like(ox, 0.6)], -1)
        on /= np.linalg.norm(on, axis=-1, keepdims=True)
        rgba[ring, :3] = INK.astype(np.uint8)
        rgba[ring, 3] = 255
        nrm[ring, :3] = np.round((on[ring] * 0.5 + 0.5) * 255).astype(np.uint8)
        nrm[ring, 3] = 255
    return rgba, nrm


def palette_strip(pal):
    """Palette as a 1-row image (what render.py saves next to the .blend so Steve can recolour by hand)."""
    a = np.full((1, len(pal), 4), 255, np.uint8)
    a[0, :, :3] = pal
    return a

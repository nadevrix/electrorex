"""Crops the stills, and joins the frames of what moves into sheets of 6 columns.

Usage: sheets.py <.work folder> <apps/web/public/art/things>. Prints the sizes for apps/web/src/lib/art.ts.
"""
import glob, re, sys
from multiprocessing import Pool
import numpy as np
from scipy import ndimage
from PIL import Image
S, OUT = sys.argv[1], sys.argv[2]
def bbox(im, cut): return im.getchannel('A').point(lambda v: 255 if v > cut else 0).getbbox()
def soften(im):
    """The shadow fades with the distance to the object, so the picture has no visible border."""
    a = np.asarray(im.getchannel('A')).astype(np.float32)
    solid = a > 215
    lab, n = ndimage.label(solid)
    if n:
        keep = ndimage.sum(solid, lab, range(1, n + 1)) > 40
        solid = np.isin(lab, np.flatnonzero(keep) + 1)
    d = ndimage.distance_transform_edt(~solid) / im.width
    k = np.clip(1 - d / 0.17, 0, 1); k = k * k * (3 - 2 * k)
    a = np.where(solid | (d < 0.004), a, a * k); a[a < 5] = 0
    im.putalpha(Image.fromarray(a.astype(np.uint8))); return im
def one(f):
    n = re.search(r'([a-z0-9]+)\.png$', f)[1]
    soft = (lambda im: im) if n == 'mosquito' else soften  # it flies, and its wings are thin
    im = soft(Image.open(f).convert('RGBA'))
    frames = [soft(Image.open(g).convert('RGBA')) for g in sorted(glob.glob(f'{S}/seq/{n}-*.png'))]
    b = bbox(im, 9)
    if frames:
        k = im.width / frames[0].width
        for fr in frames:
            q = bbox(fr, 9); b = (min(b[0], q[0] * k), min(b[1], q[1] * k), max(b[2], q[2] * k), max(b[3], q[3] * k))
    if b[0] < 2 or b[1] < 2 or b[2] > im.width - 2 or b[3] > im.height - 2: print('touches the border:', n, b)
    b = tuple(int(round(v)) for v in b)
    c = im.crop(b); c.thumbnail((560, 560), Image.LANCZOS); c.save(f'{OUT}/{n}.webp', quality=84, method=6); size = c.size
    t = c.copy(); t.thumbnail((176, 176), Image.LANCZOS); t.save(f'{OUT}/{n}-s.webp', quality=82, method=6)
    if frames:
        q = tuple(int(round(v / k)) for v in b); w, h = q[2] - q[0], q[3] - q[1]; m = 300 / max(w, h); w, h = round(w * m), round(h * m)
        sh = Image.new('RGBA', (w * 6, h * (len(frames) // 6)), (20, 15, 4, 0))
        for i, fr in enumerate(frames): sh.paste(fr.crop(q).resize((w, h), Image.LANCZOS), ((i % 6) * w, (i // 6) * h))
        sh.save(f'{OUT}/{n}-m.webp', quality=66, alpha_quality=70, method=6)
    return n, size, len(frames)

if __name__ == '__main__':
    with Pool(4) as pool:
        for n, (w, h), frames in pool.map(one, sorted(glob.glob(f'{S}/png/*.png')), 1):
            print(f'{n}: [{w}, {h}],' + (f'  // {frames} frames' if frames else ''))

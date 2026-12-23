"""Splits the hero T-Rex in what moves: head, jaw, the inside of its mouth, and a map with depth, circuits
and eye. Also draws the fog.

Its upper teeth belong to the head, whole, even where they cross in front of the jaw. The picture has no lower
teeth, so the jaw gets a row made with the same ones, turned upwards, that fits between the upper row.

Usage: rex_layers.py <rex.webp> <output folder>. proof.jpg shows it with the mouth shut, half open and open.
"""
import cv2, numpy as np, sys
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage
SRC, OUT = sys.argv[1], sys.argv[2]
im = Image.open(SRC).convert('RGBA'); W, H = im.size
A = np.asarray(im).astype(np.float32); a = A[..., 3] / 255
S = 4
def cut(*shapes, blur=0.6):
    """Mask of some polygons, with soft edges."""
    m = Image.new('L', (W * S, H * S), 0); q = ImageDraw.Draw(m)
    for p in shapes: q.polygon([(x * S, y * S) for x, y in p], fill=255)
    return np.asarray(m.resize((W, H), Image.LANCZOS).filter(ImageFilter.GaussianBlur(blur))).astype(np.float32) / 255
def over(top, ta, bottom, ba):
    """One picture over another, both with their transparency."""
    o = ta + ba * (1 - ta)
    return (top * ta[..., None] + bottom * (ba * (1 - ta))[..., None]) / np.maximum(o, 1e-4)[..., None], o
def save(rgb, alpha, name):
    Image.fromarray(np.dstack([rgb, alpha * 255]).clip(0, 255).astype(np.uint8)).save(f'{OUT}/{name}.webp', quality=90, method=6, exact=True)

# The top of the jaw, and its whole outline.
RIM = [(31, 488), (34, 484), (41, 481.5), (62, 483), (86, 485), (140, 485), (148, 484), (200, 481), (222, 480), (258, 478), (284, 473), (312, 470.5), (321, 463), (350, 451), (383, 431), (400, 420), (420, 406), (432, 403), (470, 404), (520, 406), (552, 408), (580, 398)]
JAW = [(16, 492)] + RIM + [(628, 351), (658, 311), (668, 298), (690, 282), (725, 275), (745, 284), (757, 305), (758, 335), (738, 372), (716, 402), (700, 455), (682, 498), (660, 520), (610, 560), (600, 580), (520, 589), (470, 604), (440, 616), (380, 614), (300, 600), (200, 602), (130, 604), (40, 604), (12, 532)]
# Each upper tooth, from the gum to the tip.
UPPER = [
    [(21, 417), (29, 417), (37.5, 453), (36, 459), (33, 453)], [(28, 416), (43, 416), (44, 452), (40, 456), (37, 453)],
    [(45, 416), (58, 418), (58, 454), (54, 453), (48, 438)], [(64, 419), (79, 421), (80, 457), (76, 458), (68, 442)],
    [(87, 424), (111, 427), (112, 467), (105, 464), (93, 445)], [(119, 427), (141, 431), (139.7, 474.5), (127, 460), (121, 445)],
    [(163, 436), (181, 439), (177, 476.5), (173.5, 476.5), (165, 458)], [(190.5, 443), (211, 443), (209.4, 488.5), (205.5, 488.5), (194, 467)],
    [(222, 443), (246.5, 440), (250.4, 490), (243, 490), (226.5, 466)], [(254, 439), (279, 434), (280.5, 464), (284.5, 486.5), (278, 486.5), (257, 459)],
    [(291.5, 432), (313.5, 427), (318.5, 467), (312, 467), (298.5, 454)], [(318.5, 424), (332, 418), (338.5, 447), (334, 447.5)],
    [(339, 412), (358, 398), (359.7, 427), (356.5, 430)], [(364, 391), (375, 385), (378.5, 405), (375, 403.5)]]
teeth = cut(*UPPER, blur=0.45)
jaw = cut(JAW)
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
rim = np.interp(np.arange(W), *zip(*RIM))
# The edge of the snout, where the gums of the upper teeth begin.
LIP = [(0, 419), (21, 418.5), (45, 418.5), (64, 422), (98, 427), (120, 431), (162, 440), (190, 446.5), (215, 447), (250, 443), (290, 437), (318, 429), (330, 421), (358, 402), (378, 387), (400, 372), (430, 360)]
lip = np.interp(np.arange(W), *zip(*LIP))
gap = np.clip((yy - lip[None]) / 1.5, 0, 1) * np.clip((380 - xx) / 10, 0, 1) * (yy < rim[None] + 12)

# ---- Teeth, one by one, to build with them
def tooth(k):
    p = np.array(UPPER[k]); x0, y0 = np.floor(p.min(0)).astype(int) - 2; x1, y1 = np.ceil(p.max(0)).astype(int) + 2
    top = int(np.interp(p[:, 0].mean(), *zip(*LIP))) + 1
    m = cut(UPPER[k], blur=0.45)[top:y1, x0:x1]
    return np.dstack([A[top:y1, x0:x1, :3], m * 255])
def place(canvas, sprite, x, y, w, h, light=1.0, lean=0.0, up=True):
    """Stands a tooth with the middle of its gum on (x, y)."""
    sh, sw = sprite.shape[:2]; pre = sprite.copy(); pre[..., :3] *= pre[..., 3:] / 255 * light
    if up: pre = pre[::-1]
    sx, sy = w / sw, h / sh; c, s = np.cos(lean), np.sin(lean); fy = sh if up else 0
    M = np.float32([[c * sx, -s * sy, x - c * sx * sw / 2 + s * sy * fy], [s * sx, c * sy, y - s * sx * sw / 2 - c * sy * fy]])
    t = cv2.warpAffine(pre, M, (W, H), flags=cv2.INTER_AREA if sx < 1 else cv2.INTER_CUBIC); t = np.clip(t, 0, 255); ta = t[..., 3:] / 255
    canvas[:] = t + canvas * (1 - ta)
def layer(canvas): return canvas[..., :3] / np.maximum(canvas[..., 3:] / 255, 1e-4), canvas[..., 3] / 255

# ---- Lower teeth: where, how wide and how tall. Each one fits between two of the upper row.
LOWER = [(47, 15, 27, 2), (63, 17, 33, 3), (85, 22, 31, 4), (115, 24, 38, 5), (151, 25, 33, 6), (184, 23, 34, 7), (217, 21, 28, 8), (252, 22, 29, 9), (287, 20, 23, 10), (320, 17, 21, 9), (346, 14, 16, 10), (369, 12, 13, 9)]
near, far = np.zeros((H, W, 4), np.float32), np.zeros((H, W, 4), np.float32)
for x, w, h, k in LOWER:
    y = float(rim[x]); lean = np.arctan2(float(rim[min(x + 14, W - 1)] - rim[x - 14]), 28)
    place(far, tooth(k), x + 15, y + 5, w * 0.8, h * 0.82, 0.42, lean)
    place(near, tooth(k), x, y + 6, w, h + 6, 0.92, lean)

# ---- Jaw: its plate without the tips that crossed it, its teeth, and the shadow behind them
tips = cv2.dilate((teeth > 0.02).astype(np.uint8), np.ones((3, 3), np.uint8)) * (jaw > 0.02)
bare = A[482:494, 212:232, :3].reshape(-1, 3); bare = np.median(bare[bare.max(1) < 90], 0)  # the board without circuits
fix = Image.new('RGB', (W * S, H * S), tuple(int(v) for v in bare)); q = ImageDraw.Draw(fix)
for line in ([(228, 501), (239, 488.5)], [(238, 499.6), (243, 495), (290, 488.6)]):  # the tracks go on under the tips
    q.line([(x * S, y * S) for x, y in line], fill=(18, 78, 48), width=5 * S); q.line([(x * S, y * S) for x, y in line], fill=(196, 250, 222), width=int(2.4 * S))
k = ndimage.gaussian_filter(tips.astype(np.float32), 0.7)[..., None]
plate = A[..., :3] * (1 - k) + np.asarray(fix.resize((W, H), Image.LANCZOS)).astype(np.float32) * k
DARK = np.array([5, 10, 7], np.float32)
gum = np.clip(1 - (rim[None] - yy) / 15, 0, 1) * (yy < rim[None] + 6) * np.clip((xx - 38) / 10, 0, 1) * np.clip((395 - xx) / 25, 0, 1)
rgb, al = layer(far); rgb, al = over(rgb, al, np.broadcast_to(DARK, A[..., :3].shape), gum ** 1.4)
n, na = layer(near); root = np.clip((rim[None] + 1 - yy) / 11, 0, 1)[..., None]  # darker where they come out
rgb, al = over(n * (0.45 + 0.55 * root), na, rgb, al)
rgb, al = over(plate, jaw * a, rgb, al)
save(rgb, al, 'rex-jaw')

# ---- Head: everything but the jaw and the air between its teeth. Behind the upper row, the one of the other side
back = np.zeros((H, W, 4), np.float32)
for k, p in enumerate(UPPER[1:12], 1):
    q = np.array(p); x = q[:, 0].mean() + 14; w, h = np.ptp(q[:, 0]) * 0.85, np.ptp(q[:, 1]) * 0.72
    place(back, tooth(k), x, float(np.interp(x, *zip(*LIP))) - 3, w, h, 0.4, 0.0, up=False)
skull = a * (1 - np.clip(jaw * 1.3, 0, 1)) * (1 - gap)
b, ba = layer(back)
rgb, al = over(A[..., :3], np.maximum(skull, teeth * a), b, ba * a)
save(rgb, al, 'rex-head')

# ---- Mouth: dark behind everything. With the mouth open, only the throat stays dark, and the air passes in front
deep = np.clip((xx - 110) / 250, 0, 1); deep = deep * deep * (3 - 2 * deep)
save(np.broadcast_to(DARK, A[..., :3].shape), np.clip(gap + np.clip(jaw * 1.3, 0, 1), 0, 1) * a, 'rex-mouth')

# depth: round, higher in the middle, and the snout nearer than the neck
d = ndimage.distance_transform_edt(a > 0.5); d = np.sqrt(np.clip(d / d.max(), 0, 1))
near = np.clip(1 - (xx / W) * 0.75, 0, 1)
depth = ndimage.gaussian_filter(d * 0.72 + near * 0.28, 9)
# circuits: thin bright lines on dark plates, only where there are some
lum = A[..., :3].max(-1); local = lum - ndimage.uniform_filter(lum, 15)
zone = Image.new('L', (W, H), 0); q = ImageDraw.Draw(zone)
q.polygon([(130,484),(330,474),(440,412),(580,402),(660,308),(672,360),(580,452),(440,470),(400,530),(170,556)], fill=255)
q.polygon([(570,572),(660,560),(720,660),(790,740),(790,800),(720,800),(640,690)], fill=255)
z = np.asarray(zone.filter(ImageFilter.GaussianBlur(3))).astype(np.float32) / 255
green = np.clip((A[..., 1] - A[..., 0]) / 30, 0, 1)
c = np.clip((local - 26) / 60, 0, 1) * z * np.clip(green + (lum > 170), 0, 1)
c = np.clip(c + ndimage.gaussian_filter(c, 2.4) * 1.1, 0, 1)
# eye: the green lens
e = np.exp(-(((xx - 476) / 30) ** 2 + ((yy - 170) / 21) ** 2) ** 1.6)
eye = np.clip(e * np.clip((lum - 28) / 70, 0, 1) * 1.2, 0, 1)
M = np.stack([depth * 255, c * 255, ndimage.gaussian_filter(eye, 0.8) * 255], -1)
Image.fromarray(M.clip(0, 255).astype(np.uint8)).resize((W // 2 * 1, H // 2), Image.LANCZOS).save(f'{OUT}/rex-map.webp', quality=90, method=6)
# fog that repeats sideways
rng = np.random.default_rng(5); h, w = 256, 1024
fy, fx = np.fft.fftfreq(h)[:, None] * h, np.fft.fftfreq(w)[None] * w
r = np.hypot(fx, fy * 1.0); r[0, 0] = 1
n = np.fft.ifft2(np.fft.fft2(rng.standard_normal((h, w))) * r ** -2.1 * (r > 1.5)).real; n = (n - n.min()) / (n.max() - n.min())
v = np.sin(np.linspace(0, np.pi, h))[:, None] ** 1.5
f = np.clip((n - 0.36) * 1.9, 0, 1) * v
F = np.zeros((h, w, 4), np.uint8); F[..., :3] = (206, 222, 200); F[..., 3] = (f * 235).astype(np.uint8)
Image.fromarray(F).save(f'{OUT}/fog.webp', quality=60, alpha_quality=60, method=6)
# proof
def comp(ang):
    """The same sums as the shader of RexLive.tsx."""
    get = lambda n: Image.open(f'{OUT}/rex-{n}.webp').convert('RGBA')
    split = lambda i: (np.asarray(i).astype(np.float32)[..., :3], np.asarray(i).astype(np.float32)[..., 3] / 255)
    h, ha = split(get('head')); j, ja = split(get('jaw').rotate(ang, Image.BICUBIC, center=(730, 325))); m, ma = split(get('mouth'))
    o = min(1, ang / 10 / 0.35); ma = ma * (1 - o * (1 - deep))
    front = np.clip((395 - xx) / 12, 0, 1)
    c1, a1 = over(j, ja, h, ha); c2, a2 = over(h, ha, j, ja)
    c, al = c1 * (1 - front[..., None]) + c2 * front[..., None], a1 * (1 - front) + a2 * front
    c, al = over(c, al, m, ma)
    return Image.fromarray((c * al[..., None] + np.array([70, 84, 72]) * (1 - al[..., None])).clip(0, 255).astype(np.uint8))
o = Image.new('RGB', (W * 2, H * 2))
for k, ang in enumerate((0, 4, 10)): o.paste(comp(ang), (W * (k % 2), H * (k // 2)))
o.paste(Image.open(f'{OUT}/rex-map.webp').resize((W, H)), (W, H))
o.save(f'{OUT}/proof.jpg', quality=92)

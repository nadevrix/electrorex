"""Redraws the logo of Electrorex as vectors: the same emblem, traced from its picture, and the name in letters of its own.

Usage: python3 logo.py. Needs opencv and potrace.
"""
import os
import re
import subprocess
import tempfile

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)) + "/"
ROOT = HERE + "../../"

# ---- the emblem: one shape for each color, over the whole dinosaur and the whole shield, so no seams show
im=cv2.imread(ROOT + "docs/assets/electrorex-logo-dark.png",cv2.IMREAD_UNCHANGED)[:,:213].astype(np.float32); K=8
al=im[...,3:]/255; pre=np.dstack([im[...,:3]*al,al*255]); up=cv2.resize(pre,None,fx=K,fy=K,interpolation=cv2.INTER_CUBIC); ua=np.clip(up[...,3]/255,0,1)
rgb=np.clip(up[...,:3]/np.maximum(ua,.05)[...,None],0,255).astype(np.uint8); rgb=cv2.medianBlur(cv2.medianBlur(rgb,15),15)[...,::-1].astype(np.float32)
solid=(cv2.GaussianBlur(ua,(0,0),1.6)>.5)
REF={'G':(46,172,102),'D':(22,120,80),'W':(255,255,255),'M':(200,230,210),'K':(8,12,10)}
names=list(REF); d=np.stack([((rgb-np.array(REF[n]))**2).sum(2) for n in names]); cls=d.argmin(0)
n,lab=cv2.connectedComponents(solid.astype(np.uint8))
dino=np.zeros(solid.shape,bool); shield=np.zeros(solid.shape,bool)
for k in range(1,n):
    m=lab==k
    if m.sum()<400: continue
    c=np.bincount(cls[m],minlength=5); (dino if c[0]+c[1]>c[2]+c[3] else shield)[m]=True
def clean(m):
    m=cv2.medianBlur(m.astype(np.uint8)*255,21); q,l,st,_=cv2.connectedComponentsWithStats(m)
    for k in range(1,q):
        if st[k,4]<900: m[l==k]=0
    return m>0
dark=clean((cls==1)&dino); eye=clean((cls==4)&cv2.erode(cv2.morphologyEx(dino.astype(np.uint8),cv2.MORPH_CLOSE,np.ones((9,9))),np.ones((3,3))).astype(bool)); mint=clean((cls==3)&shield)
def trace(m):
    h,w=m.shape
    with tempfile.TemporaryDirectory() as t:
        with open(t+'/m.pbm','wb') as f: f.write(f'P4\n{w} {h}\n'.encode()+np.packbits(m,axis=1).tobytes())
        subprocess.run(['potrace','-b','svg','-a','0.75','-O','0.6','-t','60','-u','1',t+'/m.pbm','-o',t+'/m.svg'],check=True); s=open(t+'/m.svg').read()
    return ''.join(re.findall(r' d="([^"]+)"',s)).replace('\n',' '),h
L={k:trace(v) for k,v in dict(dino=dino,shield=shield,dark=dark,mint=mint,eye=eye).items()}; H=L['dino'][1]

# ---- the name: letters cut like the plates of the dinosaur, 100 high, with the open ends in a blade
LETTERS = {
    "E": (76, [(0, 0), (76, 0), (67, 24), (28, 24), (28, 38), (64, 38), (56, 61), (28, 61), (28, 76), (76, 76), (67, 100), (15, 100), (0, 85)]),
    "L": (70, [(0, 0), (28, 0), (28, 76), (72, 76), (63, 100), (15, 100), (0, 85)]),
    "C": (80, [(20, 0), (82, 0), (73, 24), (36, 24), (28, 32), (28, 68), (36, 76), (82, 76), (73, 100), (20, 100), (0, 80), (0, 20)]),
    "T": (81, [(0, 0), (86, 0), (77, 24), (57, 24), (57, 84), (41, 100), (29, 100), (29, 24), (9, 24)]),
    "R": (86, [(0, 0), (64, 0), (82, 18), (82, 46), (68, 60), (88, 100), (56, 100), (39, 65), (28, 65), (28, 84), (12, 100), (0, 100)], [(28, 24), (28, 43), (47, 43), (54, 37), (54, 30), (47, 24)]),
    "O": (88, [(21, 0), (67, 0), (88, 21), (88, 79), (67, 100), (21, 100), (0, 79), (0, 21)], [(36, 24), (28, 32), (28, 68), (36, 76), (52, 76), (60, 68), (60, 32), (52, 24)]),
    "X": (96, [(0, 0), (33, 0), (48, 29), (63, 0), (96, 0), (66, 50), (96, 100), (63, 100), (48, 71), (33, 100), (0, 100), (30, 50)]),
}


def word(text, x, top, height, gap=12):
    k, out = height / 100, ""
    for ch in text:
        width, *shapes = LETTERS[ch]
        out += "".join("M" + "L".join(f"{x + a * k:.1f} {top + b * k:.1f}" for a, b in shape) + "Z" for shape in shapes)
        x += (width + gap) * k
    return out, x


GREEN = dict(mint="#c4e8d1", dino="#1fb264", dark="#0c7747", eye="#07130d")
electro, x = word("ELECTRO", 224, 80, 82)
rex, x = word("REX", x, 80, 82)


def emblem(shield, mint=GREEN["mint"]):
    fill = dict(GREEN, shield=shield, mint=mint)
    shapes = "".join(f'<path fill="{fill[k]}" d="{L[k][0]}"/>' for k in ("shield", "mint", "dino", "dark", "eye"))
    return f'<g transform="scale({1 / K}) translate(0 {H}) scale(1 -1)">{shapes}</g>'


def logo(ink, accent, *shield):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {x:.0f} 242" role="img" aria-label="Electrorex">{emblem(*shield)}'
        f'<path fill="{ink}" d="{electro}"/><path fill="{accent}" d="{rex}"/></svg>\n'
    )


def save(path, text):
    with open(ROOT + path, "w", encoding="utf8") as f:
        f.write(text)


save("docs/assets/logo-on-dark.svg", logo("#ffffff", "#1fb264", "#ffffff"))
save("docs/assets/logo-on-light.svg", logo("#10201a", "#12924f", "#bfe8cf", "#93d4ad"))
save("apps/web/public/assets/logo.svg", logo("#ffffff", "#1fb264", "#ffffff"))
# the browser tab
save(
    "apps/web/src/app/icon.svg",
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 270 270"><rect width="270" height="270" rx="56" fill="#0d1a13"/>'
    f'<g transform="translate(29 14)">{emblem("#ffffff")}</g></svg>\n',
)
print(f"logo {x:.0f} x 242")

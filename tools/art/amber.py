"""The drop of amber with the key of a wallet inside.

Usage: amber.py <metalkey.png> <forest.webp> <output.webp>. The key comes from page.html?do=stills&only=metalkey.
"""
import sys
import cv2, numpy as np
KEY, FOREST, OUT = sys.argv[1:4]
rng=np.random.default_rng(7)
def noise(h,w,scale,octaves=4,seed=0):
    r=np.random.default_rng(seed); out=np.zeros((h,w),np.float32); amp=1; tot=0
    for o in range(octaves):
        g=r.random((max(2,int(h/scale*2**o))+3,max(2,int(w/scale*2**o))+3)).astype(np.float32)
        out+=amp*cv2.resize(g,(w,h),interpolation=cv2.INTER_CUBIC); tot+=amp; amp*=.5
    return out/tot
# ---- the key, cut to its own size
im=cv2.imread(KEY,cv2.IMREAD_UNCHANGED).astype(np.float32)/255; ys,xs=np.where(im[...,3]>.05); im=im[ys.min():ys.max()+1,xs.min():xs.max()+1]
k_=560/im.shape[1]; board=cv2.resize(im,None,fx=k_,fy=k_,interpolation=cv2.INTER_AREA)
# ---- amber drop
H,W=1000,1200; y,x=np.mgrid[0:H,0:W].astype(np.float32); X=(x-W/2)/(W*.455); Y=(y-H/2)/(H*.43)
th=np.arctan2(Y,X); wob=1+.045*np.sin(2*th+.6)+.04*np.sin(3*th+2.1)+.018*np.sin(5*th+1)
r=np.sqrt(np.abs(X)**2.25+np.abs(Y)**2.25)**(2/2.25)/wob
inside=r<1; hgt=np.where(inside,(1-np.clip(r,0,1)**2.6)**.52,0)
hgt=hgt*(1+.10*(noise(H,W,420,2,3)-.5)+.035*(noise(H,W,120,2,5)-.5)); hgt=cv2.GaussianBlur(hgt.astype(np.float32),(0,0),2.2)
D=300; gx=cv2.Sobel(hgt,cv2.CV_32F,1,0,ksize=5)/128*D; gy=cv2.Sobel(hgt,cv2.CV_32F,0,1,ksize=5)/128*D
N=np.dstack([-gx,-gy,np.ones_like(gx)]); N/=np.linalg.norm(N,axis=2,keepdims=True)
# light crossing the resin, brightest opposite to the lamp (top left)
sw=noise(H,W,300,5,11); warp=cv2.remap(sw,(x+90*(noise(H,W,260,3,21)-.5)*2),(y+90*(noise(H,W,260,3,22)-.5)*2),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT)
glow=np.clip(.40+.50*X+.62*Y,0,1.5)*.75+.30*np.exp(-((X-.42)**2+(Y-.45)**2)/.16)+.16
glow*=.72+.62*warp
thick=.25+hgt*1.25+.35*(warp-.5)
absorb=np.dstack([np.exp(-3.3*thick),np.exp(-.86*thick),np.exp(-.13*thick)])  # BGR
col=absorb*glow[...,None]*1.85
# key, seen through the curved surface
bh,bw=board.shape[:2]; sc=1.42; dx=N[...,0]*hgt*95; dy=N[...,1]*hgt*95
mx=((x+dx-W*.50)/sc+bw/2).astype(np.float32); my=((y+dy-H*.50)/sc+bh/2).astype(np.float32)
b=cv2.remap(board,mx,my,cv2.INTER_CUBIC,borderMode=cv2.BORDER_CONSTANT,borderValue=(0,0,0,0)); ba=np.clip(b[...,3:],0,1)
sh=cv2.GaussianBlur(np.roll(ba[...,0],(34,30),(0,1)),(0,0),20)[...,None]
col*=1-.55*sh
lit=np.clip(b[...,:3],0,1)**.82*np.array([.30,.74,1.12])*1.25+col*.16
col=col*(1-ba)+lit*ba
# bubbles and tiny inclusions
for _ in range(46):
    a_=rng.random()*6.28; q=rng.random()**.6*.86; cx=W/2+np.cos(a_)*q*W*.44; cy=H/2+np.sin(a_)*q*H*.41; R=rng.choice([3,4,5,7,10,14],p=[.3,.25,.2,.13,.08,.04])
    d=np.hypot(x-cx,y-cy)/R; k=d<1.25
    if ba[int(np.clip(cy,0,H-1)),int(np.clip(cx,0,W-1)),0]>.4 and R>5: continue
    ring=np.exp(-((d-.9)/.16)**2)*.34; hi=np.exp(-((x-cx+R*.35)**2+(y-cy+R*.35)**2)/(R*.28)**2)*.9
    col=np.where(k[...,None],col*(1-ring[...,None])+hi[...,None]*np.array([.62,.86,1.]),col)
# surface: the forest reflected, stronger at the rim
E=cv2.resize(cv2.imread(FOREST),(2048,1024),interpolation=cv2.INTER_AREA).astype(np.float32)/255; E=cv2.GaussianBlur(E,(0,0),3)
Rv=2*N[...,2:]*N-np.array([0,0,1.]); lon=np.arctan2(Rv[...,0],-Rv[...,2]); lat=np.arcsin(np.clip(-Rv[...,1],-1,1))
ref=cv2.remap(E,(((lon/6.2832+.5)%1)*2047).astype(np.float32),((.5-lat/np.pi)*1023).astype(np.float32),cv2.INTER_LINEAR)**2.0
fr=(.045+.955*(1-N[...,2])**5)[...,None]; col=col*(1-fr*.75)+ref*fr*.95
def lamp(lx,ly,s,p):
    L=np.array([lx,ly,1.]); L/=np.linalg.norm(L); hv=L+np.array([0,0,1.]); hv/=np.linalg.norm(hv); return s*np.clip((N*hv).sum(2),0,1)**p
spec=lamp(-.95,-1.0,1.0,190)+lamp(-.95,-1.0,.16,18)+lamp(1.3,.9,.14,60); col+=spec[...,None]*np.array([.86,.96,1.])
col*=np.clip(1-.75*np.clip(r-.90,0,.1)/.1,0,1)[...,None]
al=np.clip((1-r)/.012,0,1); out=np.dstack([np.clip(col,0,1)**.92,al]); out=cv2.resize((out*255).astype(np.uint8),(1000,833),interpolation=cv2.INTER_AREA)
cv2.imwrite(OUT,out,[cv2.IMWRITE_WEBP_QUALITY,84])

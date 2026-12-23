# Picture workshop

Makes the objects, the film and the amber of the website, and the logo. It runs apart: nothing here goes into the web app.

```bash
./fetch.sh          # three.js, and the materials of Poly Haven (CC0), into .work
python3 serve.py    # http://127.0.0.1:8099, only on this computer
```

Open a page and wait for "Done". A graphics card helps.

| To make | Open | Then |
| :--- | :--- | :--- |
| The objects | `page.html?do=stills` | |
| The ones that move | `page.html?do=moves&size=640` | `python3 sheets.py .work ../../apps/web/public/art/things` |
| The mosquito of the pointer | `page.html?do=moves&only=mosquito&size=640`, and the same with `do=stills` | `sheets.py`, as above. Only `mosquito-m.webp` is used |
| The film | `page.html?do=film` | the command below |
| The key in the amber | `page.html?do=stills&only=metalkey&size=1000` | `python3 amber.py .work/png/metalkey.png ../../apps/web/public/art/forest.webp ../../apps/web/public/art/amber-key.webp` |
| The T-Rex of the hero | | `python3 rex_layers.py ../../apps/web/public/art/rex.webp .work/rex` |
| The logo | | `python3 logo.py` |
| The picture of a shared link | | `python3 share.py` |

`only=coin,dino` makes only those. A picture is cropped to fit its whole movement, so for the ones that move make both. Three tabs with `from=0&step=3`, `from=1&step=3` and `from=2&step=3` share the film.

```bash
F="scale=1280:720:flags=lanczos:in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p"
C="-color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv -an"
ffmpeg -framerate 30 -i .work/frames/%04d.jpg -vf "$F" -c:v libx264 -crf 25 -preset slow -movflags +faststart $C dinner.mp4
ffmpeg -framerate 30 -i .work/frames/%04d.jpg -vf "$F" -c:v libvpx-vp9 -crf 37 -b:v 0 $C dinner.webm
```

| File | What it is |
| :--- | :--- |
| `apps/web/src/scene/objects.js`, `dino.js` | The models, shared with the 3D scene of the dashboard. `userData.pose(u)` moves each one, from 0 to 1 |
| `mosquito.js` | The mosquito, which is only in the hero |
| `studio.js` | The camera and the light. It averages many shots of each frame: soft shadows, blur and glow |
| `still.js`, `film.js` | What is photographed and filmed |
| `sheets.py` | Crops the pictures and joins the moving ones. It prints the sizes for `apps/web/src/lib/art.ts` |

Python needs `numpy`, `opencv-python`, `pillow` and `scipy`. The logo also needs `potrace`.

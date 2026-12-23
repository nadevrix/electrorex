"""The picture that other apps show next to the link: python3 share.py
Some of them crop it to the square in the middle, so everything that matters is inside it."""
import io
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
ART = ROOT / "apps/web/public/art"
W, H = 1200, 630

forest = Image.open(ART / "forest.webp").convert("RGB")
scale = max(W / forest.width, H / forest.height) * 1.05
forest = forest.resize((round(forest.width * scale), round(forest.height * scale)), Image.LANCZOS)
x, y = (forest.width - W) // 2, (forest.height - H) // 2
card = ImageEnhance.Brightness(forest.crop((x, y, x + W, y + H)).filter(ImageFilter.GaussianBlur(2.5))).enhance(0.62).convert("RGBA")

# Light behind the head, so that it stands out of the trees.
glow = Image.new("L", (W, H), 0)
ImageDraw.Draw(glow).ellipse((W / 2 - 330, -90, W / 2 + 330, 470), fill=150)
card.paste(Image.new("RGBA", (W, H), (70, 176, 112, 255)), mask=glow.filter(ImageFilter.GaussianBlur(110)))

rex = Image.open(ART / "rex.webp").convert("RGBA")
rex = rex.crop(rex.getbbox())
rex = rex.resize((round(rex.width * 560 / rex.height), 560), Image.LANCZOS)
rex = Image.merge("RGBA", (*ImageEnhance.Brightness(rex.convert("RGB")).enhance(1.35).split(), rex.getchannel("A")))
card.alpha_composite(rex, ((W - rex.width) // 2, 6))

# Dark ground under the name.
shade = Image.new("L", (1, H))
shade.putdata([round(max(0, min(1, (row - 330) / 170)) * 240) for row in range(H)])
card.paste(Image.new("RGBA", (W, H), (9, 15, 11, 255)), mask=shade.resize((W, H)))

png = subprocess.run(["rsvg-convert", "-w", "580", str(ROOT / "docs/assets/logo-on-dark.svg")], check=True, capture_output=True).stdout
logo = Image.open(io.BytesIO(png)).convert("RGBA")
card.alpha_composite(logo, ((W - logo.width) // 2, H - logo.height - 34))

card.convert("RGB").save(ROOT / "apps/web/public/share.jpg", quality=86, optimize=True, progressive=False)

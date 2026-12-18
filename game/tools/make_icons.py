"""Generate Android launcher icons for Kuriniji War from the user-supplied icon master.

Outputs (under game/android/res):
  mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher.png          legacy square (rounded art)
  mipmap-*/ic_launcher_round.png                                    legacy round
  mipmap-*/ic_launcher_foreground.png                               adaptive foreground (108dp canvas)
  mipmap-anydpi-v26/ic_launcher.xml, ic_launcher_round.xml          adaptive icon descriptors
  drawable-nodpi/splash_logo.png                                    Android 12+ splash icon
  values/colors.xml, values/strings.xml                             (written by build scripts separately)
Previews saved to game/icon/preview_*.png
"""
import os
from PIL import Image, ImageDraw, ImageFilter, ImageEnhance

HERE = os.path.dirname(os.path.abspath(__file__))
GAME = os.path.dirname(HERE)
ICON_DIR = os.path.join(GAME, "icon")
RES = os.path.join(GAME, "android", "res")
MASTER = os.path.join(ICON_DIR, "icon-master.png")

DENSITIES = {"mdpi": 1.0, "hdpi": 1.5, "xhdpi": 2.0, "xxhdpi": 3.0, "xxxhdpi": 4.0}
LEGACY_DP = 48
ADAPTIVE_DP = 108


def rounded(im, radius, size=None):
    if size is not None:
        im = im.resize((size, size), Image.LANCZOS)
    mask = Image.new("L", im.size, 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle([0, 0, im.size[0] - 1, im.size[1] - 1], radius=radius, fill=255)
    out = Image.new("RGBA", im.size, (0, 0, 0, 0))
    out.paste(im.convert("RGBA"), (0, 0), mask)
    return out


def circle_crop(im, size, art_scale=0.86):
    """Circular icon with the poster scaled so its title plate stays inside the circle."""
    bg = Image.new("RGB", (size, size), (14, 19, 24))
    # soft radial glow background derived from the art edges
    draw = ImageDraw.Draw(bg)
    for i in range(10, 0, -1):
        f = i / 10.0
        r = int(size * 0.5 * f)
        c = int(12 + 16 * (1 - f))
        draw.ellipse([size // 2 - r, size // 2 - r, size // 2 + r, size // 2 + r], fill=(c + 6, c + 12, c + 18))
    art_size = int(size * art_scale)
    art = im.resize((art_size, art_size), Image.LANCZOS).convert("RGBA")
    mask = Image.new("L", art.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, art_size - 1, art_size - 1], radius=int(art_size * 0.09), fill=255)
    off = (size - art_size) // 2
    bg.paste(art, (off, off), mask)
    # circular mask
    cmask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(cmask).ellipse([0, 0, size - 1, size - 1], fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(bg.convert("RGBA"), (0, 0), cmask)
    return out


def adaptive_background(size):
    """Dark textured background derived from the poster's palette."""
    master = Image.open(MASTER).convert("RGB")
    # blur + darken the master so background echoes the art without competing with it
    small = master.resize((64, 64), Image.LANCZOS).filter(ImageFilter.GaussianBlur(14))
    bg = small.resize((size, size), Image.BICUBIC)
    bg = ImageEnhance.Brightness(bg).enhance(0.34)
    bg = ImageEnhance.Color(bg).enhance(0.75)
    # vignette
    vig = Image.new("L", (size, size), 0)
    px = vig.load()
    cx = cy = (size - 1) / 2
    maxr = (cx * cx + cy * cy) ** 0.5
    for y in range(size):
        for x in range(size):
            d = ((x - cx) ** 2 + (y - cy) ** 2) ** 0.5 / maxr
            px[x, y] = int(max(0, 255 * (1 - 0.55 * d * d)))
    dark = Image.new("RGB", (size, size), (7, 10, 14))
    bg = Image.composite(bg, dark, vig).convert("RGBA")
    return bg


def adaptive_foreground(size, art_frac=0.56):
    """Foreground layer: poster centered in the safe zone so launcher masks never clip the title."""
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    art_size = int(round(size * art_frac))
    art = Image.open(MASTER).convert("RGBA").resize((art_size, art_size), Image.LANCZOS)
    radius = int(art_size * 0.085)
    # drop shadow
    shadow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    off = (size - art_size) // 2
    sd.rounded_rectangle([off - 2, off + 3, off + art_size + 2, off + art_size + 8], radius=radius + 2, fill=(0, 0, 0, 170))
    shadow = shadow.filter(ImageFilter.GaussianBlur(max(2, size // 64)))
    canvas = Image.alpha_composite(canvas, shadow)
    art_r = rounded(art, radius)
    canvas.alpha_composite(art_r, (off, off))
    # thin metallic border
    border = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    bd = ImageDraw.Draw(border)
    bd.rounded_rectangle([off, off, off + art_size - 1, off + art_size - 1], radius=radius, outline=(255, 190, 110, 120), width=max(1, size // 216))
    canvas = Image.alpha_composite(canvas, border)
    return canvas


def main():
    os.makedirs(ICON_DIR, exist_ok=True)
    master = Image.open(MASTER).convert("RGB")
    assert master.size[0] == master.size[1], "icon master must be square"
    # previews at xxxhdpi (432px adaptive)
    big = 432
    fg = adaptive_foreground(big)
    bg = adaptive_background(big)
    comp = Image.alpha_composite(bg, fg)
    comp.save(os.path.join(ICON_DIR, "preview_adaptive_full.png"))
    # circle masked preview (what Pixel launcher shows)
    cmask = Image.new("L", (big, big), 0)
    ImageDraw.Draw(cmask).ellipse([0, 0, big - 1, big - 1], fill=255)
    circ = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    circ.paste(comp, (0, 0), cmask)
    # place on home-screen-like dark wallpaper
    preview = Image.new("RGB", (big + 120, big + 120), (24, 28, 34))
    preview.paste(circ, (60, 60), circ)
    preview.save(os.path.join(ICON_DIR, "preview_adaptive_circle.png"))
    # squircle preview
    sq = rounded(comp, int(big * 0.23))
    preview2 = Image.new("RGB", (big + 120, big + 120), (24, 28, 34))
    preview2.paste(sq, (60, 60), sq)
    preview2.save(os.path.join(ICON_DIR, "preview_adaptive_squircle.png"))

    for name, scale in DENSITIES.items():
        d = os.path.join(RES, "mipmap-" + name)
        os.makedirs(d, exist_ok=True)
        # legacy square icon (full-bleed rounded poster)
        legacy_px = int(round(LEGACY_DP * scale))
        leg = rounded(master, int(legacy_px * 0.17), legacy_px)
        leg.save(os.path.join(d, "ic_launcher.png"))
        # legacy round icon
        rnd = circle_crop(master, legacy_px, 0.88)
        rnd.save(os.path.join(d, "ic_launcher_round.png"))
        # adaptive layers
        layer_px = int(round(ADAPTIVE_DP * scale))
        adaptive_foreground(layer_px, 0.56).save(os.path.join(d, "ic_launcher_foreground.png"))
        adaptive_background(layer_px).convert("RGB").save(os.path.join(d, "ic_launcher_background.png"))
        print(f"{name}: legacy {legacy_px}px, adaptive {layer_px}px")

    # adaptive XML
    anydpi = os.path.join(RES, "mipmap-anydpi-v26")
    os.makedirs(anydpi, exist_ok=True)
    adaptive_xml = """<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
"""
    for fn in ("ic_launcher.xml", "ic_launcher_round.xml"):
        with open(os.path.join(anydpi, fn), "w", encoding="utf-8") as f:
            f.write(adaptive_xml)

    # splash logo (Android 12+ splash icon) - poster rounded square 512
    nodpi = os.path.join(RES, "drawable-nodpi")
    os.makedirs(nodpi, exist_ok=True)
    rounded(master, 70, 512).save(os.path.join(nodpi, "splash_logo.png"))

    # in-app logo (for web UI) at 512 and 256
    www_img = os.path.join(GAME, "www", "img")
    os.makedirs(www_img, exist_ok=True)
    rounded(master, 70, 512).save(os.path.join(www_img, "logo-512.png"))
    rounded(master, 36, 256).save(os.path.join(www_img, "logo-256.png"))
    rounded(master, 20, 128).save(os.path.join(www_img, "logo-128.png"))
    print("icons + previews generated")


if __name__ == "__main__":
    main()

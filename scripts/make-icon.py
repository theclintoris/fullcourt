"""Package build/icon.png for the app header, Windows, and Android."""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "build"
ANDROID = ROOT / "android/app/src/main/res"
UI = ROOT / "src/assets"
BACKGROUND = (17, 26, 40)
DENSITIES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}


def masked_icon(art, size, radius_fraction):
    mask = Image.new("L", art.size)
    edge = art.width - 1
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, edge, edge), radius=art.width * radius_fraction, fill=255)
    rounded = art.copy()
    rounded.putalpha(mask)
    return rounded.resize((size, size), Image.Resampling.LANCZOS)


def main():
    with Image.open(BUILD / "icon.png") as source:
        art = source.convert("RGBA")
    if art.width != art.height:
        raise ValueError("The source artwork must be square.")

    UI.mkdir(exist_ok=True)
    masked_icon(art, 72, 0.22).save(UI / "fullcourt-icon.png", optimize=True)
    windows_icon = masked_icon(art, 256, 0.22)
    windows_icon.save(BUILD / "icon.ico", sizes=[(size, size) for size in (16, 24, 32, 48, 64, 128, 256)])

    for density, scale in DENSITIES.items():
        folder = ANDROID / f"mipmap-{density}"
        size = round(48 * scale)
        masked_icon(art, size, 0.22).save(folder / "ic_launcher.png", optimize=True)
        masked_icon(art, size, 0.5).save(folder / "ic_launcher_round.png", optimize=True)

        foreground_size = round(108 * scale)
        artwork_size = round(80 * scale)
        foreground = Image.new("RGBA", (foreground_size, foreground_size))
        offset = (foreground_size - artwork_size) // 2
        foreground.alpha_composite(masked_icon(art, artwork_size, 0.5), (offset, offset))
        foreground.save(folder / "ic_launcher_foreground.png", optimize=True)

    for splash in sorted(ANDROID.glob("drawable*/splash.png")):
        with Image.open(splash) as existing:
            width, height = existing.size
        size = round(min(width, height) * 0.32)
        canvas = Image.new("RGBA", (width, height), BACKGROUND)
        canvas.alpha_composite(masked_icon(art, size, 0.5), ((width - size) // 2, (height - size) // 2))
        canvas.convert("RGB").save(splash, optimize=True)


if __name__ == "__main__":
    main()

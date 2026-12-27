#!/usr/bin/env python3
"""Draws the screens the board shows by itself into main/screens/. Needs Pillow, the Inter font and the Home Assistant logo:
    screens.py Inter.ttf home-assistant-wordmark-vertical-color-on-light.png home-assistant-logomark-color-on-light.png"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).parent / "main/screens"
BG, BLUE, WHITE, DIM = "#0d1217", "#18bcf2", "#f3f6f9", "#9aabba"
K = 2       # drawn at twice the size and scaled down
TEXT = {
    "en": {"wifi": ("Connecting to Wi-Fi", "just a moment"), "search": ("Looking for Home Assistant", "Is the HAPanel app running there?"),
           "pair": ("Open HAPanel in Home Assistant", "and check that it shows this code"),
           "removed": ("This panel was removed", "To add it again, hold a finger\non the screen for five seconds"), "update": ("Updating", "Keep it plugged in")},
    "pt": {"wifi": ("Conectando ao Wi-Fi", "só um instante"), "search": ("Procurando o Home Assistant", "O app HAPanel está ligado nele?"),
           "pair": ("Abra o HAPanel no Home Assistant", "e confira se aparece este código"),
           "removed": ("Esta tela foi removida", "Pra adicionar de novo, segure o dedo\nna tela por cinco segundos"), "update": ("Atualizando", "Não tire da tomada")},
}


def font(size, weight):
    f = ImageFont.truetype(sys.argv[1], size * K)
    f.set_variation_by_axes([32 if size > 24 else 14, weight])
    return f


def base():
    im = Image.new("RGB", (480 * K, 480 * K), BG)
    return im, ImageDraw.Draw(im)


def paste(im, logo, height, y):
    logo = logo.crop(logo.getbbox())
    logo = logo.resize((round(logo.width * height / logo.height) * K, height * K), Image.LANCZOS)
    im.paste(logo, ((im.width - logo.width) // 2, y * K), logo)


def write(d, y, text, size, weight, color):
    d.multiline_text((240 * K, y * K), text, color, font(size, weight), "ma", align="center", spacing=8 * K)


def save(im, name):
    im.resize((480, 480), Image.LANCZOS).save(OUT / f"{name}.jpg", quality=90, subsampling="4:2:0")


OUT.mkdir(exist_ok=True)
word, mark = (Image.open(p).convert("RGBA") for p in sys.argv[2:4])
# the wordmark's letters are dark: on this background they have to be light
px = word.load()
for y in range(word.height):
    for x in range(word.width):
        r, g, b, a = px[x, y]
        if a and max(r, g, b) < 120:
            px[x, y] = (243, 246, 249, a)
im, d = base()
paste(im, word, 220, 130)
save(im, "logo")
im, d = base()
paste(im, mark, 96, 52)
write(d, 176, "Welcome", 34, 700, WHITE)
write(d, 230, "On a computer, open Chrome or Edge at", 19, 500, DIM)
write(d, 262, "hudsonbrendon.github.io/hapanel", 24, 650, BLUE)
write(d, 300, "and connect this panel to your Wi-Fi", 19, 500, DIM)
write(d, 378, "Num computador, abra este endereço no Chrome\nou no Edge e conecte a tela ao seu Wi-Fi", 17, 500, DIM)
save(im, "setup")
for lang, t in TEXT.items():
    for name, (a, b) in t.items():
        im, d = base()
        if name == "pair":
            paste(im, mark, 72, 48)
            write(d, 146, a, 24, 650, WHITE)
            write(d, 334, b, 21, 500, DIM)
        else:
            paste(im, mark, 96, 118)
            write(d, 250, a, 29, 700, WHITE)
            write(d, 304, b, 21, 500, DIM)
        save(im, f"{name}_{lang}")
strip = b""
for n in "0123456789":
    im = Image.new("L", (58 * K, 88 * K))
    ImageDraw.Draw(im).text((29 * K, 44 * K), n, 255, font(84, 700), "mm")
    strip += im.resize((58, 88), Image.LANCZOS).tobytes()
(OUT / "digits.bin").write_bytes(strip)

"""Draws the placeholder sprites: public/art/starter.png and starter.json.

All art is original and drawn from code. Run with `npm run art`.
"""
import json
import random
from pathlib import Path

from PIL import Image, ImageDraw

T = 16
OUT = Path(__file__).resolve().parent.parent / "public" / "art"
CLEAR = (0, 0, 0, 0)


def rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) + (255,)


INK = rgb("2b2438")
GRASS = [rgb(c) for c in ("8ed672", "72c160", "56a552", "3f8848")]
PATH = [rgb(c) for c in ("f3dfaa", "e2c587", "c79f62", "9c7547")]
WATER = [rgb(c) for c in ("b5e7fa", "67b8ec", "4597d8", "2f74b5")]
STONE = [rgb(c) for c in ("d9d6df", "b7b2c2", "8d879d", "655f78")]
WOOD = [rgb(c) for c in ("e0a868", "c4854a", "9b6236", "6d4228")]
LEAF = [rgb(c) for c in ("7fd07a", "4fae63", "33884f", "20623f")]
RED = [rgb(c) for c in ("ff9a86", "e85d52", "bb3c44", "842a3b")]
BLUE = [rgb(c) for c in ("9cc4ff", "5d8fe6", "3f69bd", "2c4888")]
CREAM = [rgb(c) for c in ("fff6df", "f1dfba", "d3b98f", "a88b68")]
YELLOW = [rgb(c) for c in ("fff0a0", "f9cf4a", "d99a2b", "a56b24")]

# One repeating speckle pattern per material keeps every tile seamless.
_r = random.Random(7)
SPECK = {k: [(_r.randrange(16), _r.randrange(16)) for _ in range(9)] for k in "gpsw"}


def grass_at(x, y):
    x, y = x % T, y % T
    for sx, sy in SPECK["g"][:5]:
        if (x, y) in ((sx, sy), ((sx + 2) % T, sy)):
            return GRASS[2]
        if (x, y) == ((sx + 1) % T, (sy + 1) % T):
            return GRASS[2]
    return GRASS[0] if (x, y) in SPECK["g"][5:] else GRASS[1]


def path_at(x, y):
    x, y = x % T, y % T
    if (x, y) in SPECK["p"][:5]:
        return PATH[2]
    return PATH[0] if (x, y) in SPECK["p"][5:] else PATH[1]


def water_at(x, y):
    x, y = x % T, y % T
    for sx, sy, n in ((2, 3, 5), (10, 7, 4), (4, 12, 6)):
        if y == sy and sx <= x < sx + n:
            return WATER[0]
        if y == sy + 1 and sx + 1 <= x < sx + n + 1:
            return WATER[2]
    return WATER[1]


def fill(w, h, fn):
    im = Image.new("RGBA", (w, h), CLEAR)
    for y in range(h):
        for x in range(w):
            c = fn(x, y)
            if c:
                im.putpixel((x, y), c)
    return im


def inside(x, y, w, h, m, r):
    """Is (x, y) inside a rounded rectangle inset by m with corner radius r?"""
    if x < m or y < m or x >= w - m or y >= h - m:
        return False
    cx = min(max(x + .5, m + r), w - m - r)
    cy = min(max(y + .5, m + r), h - m - r)
    return (x + .5 - cx) ** 2 + (y + .5 - cy) ** 2 <= r * r


def patch(inner, rim, shade):
    def at(x, y):
        if inside(x, y, 48, 48, 5, 7):
            return inner(x, y)
        if inside(x, y, 48, 48, 4, 8):
            return shade if y < 24 else rim
        if inside(x, y, 48, 48, 3, 9):
            return rim
        return grass_at(x, y)
    return fill(48, 48, at)


def outline(im, colour=INK):
    """Adds a one-pixel outline inside the image bounds."""
    src = im.copy()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            if src.getpixel((x, y))[3]:
                continue
            near = ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1))
            if any(0 <= a < w and 0 <= b < h and src.getpixel((a, b))[3] for a, b in near):
                im.putpixel((x, y), colour)
    return im


def blank(w=T, h=T):
    im = Image.new("RGBA", (w, h), CLEAR)
    return im, ImageDraw.Draw(im)


def ball(im, cx, cy, rx, ry, ramp):
    """A shaded ellipse lit from the top left."""
    for y in range(max(0, int(cy - ry)), min(im.height, int(cy + ry) + 1)):
        for x in range(max(0, int(cx - rx)), min(im.width, int(cx + rx) + 1)):
            u, v = (x + .5 - cx) / rx, (y + .5 - cy) / ry
            if u * u + v * v > 1:
                continue
            d = ((u + .35) ** 2 + (v + .45) ** 2) ** .5
            im.putpixel((x, y), ramp[0 if d < .42 else 1 if d < .98 else 2 if d < 1.26 else 3])


def flowers(petal, heart):
    im, d = blank()
    for x, y in ((3, 4), (11, 2), (7, 10), (13, 11)):
        d.point([(x, y + 2), (x + 1, y + 3)], GRASS[3])
        d.point([(x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)], petal)
        d.point((x, y), heart)
    return im


def tall_grass():
    im, d = blank()
    for row, y in enumerate((5, 10, 15)):
        for x in range(-1 + (row % 2) * 2, 17, 4):
            d.line([(x, y), (x, y - 3)], LEAF[2])
            d.line([(x + 1, y), (x + 1, y - 5)], LEAF[1])
            d.line([(x + 2, y), (x + 2, y - 3)], LEAF[3])
            d.point((x + 1, y - 5), LEAF[0])
    return im


def pebbles():
    im, d = blank()
    for x, y in ((3, 5), (10, 9), (5, 12)):
        d.rectangle([x, y, x + 2, y + 1], STONE[1])
        d.point((x, y), STONE[0])
        d.line([(x, y + 2), (x + 2, y + 2)], STONE[3])
    return im


def lily():
    im, d = blank()
    d.ellipse([3, 5, 12, 11], LEAF[1], LEAF[3])
    d.line([(8, 8), (12, 6)], WATER[1])
    d.point([(5, 7), (6, 7)], LEAF[0])
    d.rectangle([6, 8, 7, 9], RED[0])
    return im


def rock():
    im, _ = blank()
    ball(im, 8, 9, 6.5, 5.8, STONE)
    return outline(im)


def bush():
    im, _ = blank()
    ball(im, 5, 10, 4.6, 4.6, LEAF)
    ball(im, 11, 10, 4.6, 4.6, LEAF)
    ball(im, 8, 7, 5, 5, LEAF)
    return outline(im)


def sign():
    im, d = blank()
    d.rectangle([7, 9, 8, 14], WOOD[2])
    d.rectangle([2, 3, 13, 9], WOOD[1])
    d.line([(2, 3), (13, 3)], WOOD[0])
    d.line([(4, 5), (11, 5)], WOOD[3])
    d.line([(4, 7), (9, 7)], WOOD[3])
    return outline(im)


def fence():
    im, d = blank()
    for y in (6, 10):
        d.rectangle([0, y, 15, y + 1], CREAM[1])
        d.line([(0, y + 2), (15, y + 2)], CREAM[3])
    for x in (3, 11):
        d.rectangle([x, 3, x + 2, 14], CREAM[0])
        d.line([(x + 2, 4), (x + 2, 14)], CREAM[2])
        d.line([(x, 2), (x + 2, 2)], CREAM[3])
    return im


def ledge():
    def at(x, y):
        if y < 7:
            return grass_at(x, y)
        if y == 7:
            return GRASS[0]
        if y < 13:
            return PATH[3] if (x + (y > 9) * 4) % 8 == 0 else PATH[2] if y < 11 else PATH[3]
        return GRASS[3] if y == 13 else grass_at(x, y)
    return fill(T, T, at)


def stone_floor():
    def at(x, y):
        a = (x + (8 if y >= 8 else 0)) % 16
        if y % 8 == 7 or a == 15:
            return STONE[2]
        return STONE[0] if y % 8 == 0 or a == 0 else STONE[1]
    return fill(T, T, at)


def wood_floor():
    def at(x, y):
        if y % 4 == 3 or x == (3, 11, 7, 14)[y // 4]:
            return WOOD[2]
        return WOOD[0] if y % 4 == 0 else WOOD[1]
    return fill(T, T, at)


def wall():
    def at(x, y):
        if y < 3:
            return CREAM[0]
        if y == 3 or y > 13:
            return CREAM[3]
        return CREAM[2] if x % 8 == 0 else CREAM[1]
    return fill(T, T, at)


def tree():
    im, d = blank(32, 48)
    d.ellipse([5, 40, 26, 47], GRASS[3])
    d.rectangle([12, 34, 19, 45], WOOD[2])
    d.rectangle([12, 34, 14, 44], WOOD[1])
    d.line([(19, 34), (19, 45)], WOOD[3])
    ball(im, 9, 26, 8, 9, LEAF)
    ball(im, 23, 26, 8, 9, LEAF)
    ball(im, 16, 15, 12, 13, LEAF)
    ball(im, 16, 28, 9, 8, LEAF)
    for x, y in ((10, 9), (18, 12), (7, 23), (14, 25), (22, 22), (20, 30)):
        d.line([(x, y), (x + 2, y)], LEAF[0])
        d.point((x + 1, y + 1), LEAF[2])
    return outline(im)


def house(roof):
    w, h = 80, 80
    im, d = blank(w, h)
    d.rectangle([5, 44, 74, 77], CREAM[1])
    d.rectangle([5, 44, 74, 49], CREAM[3])
    for y in range(54, 78, 6):
        d.line([(5, y), (74, y)], CREAM[2])
    d.rectangle([5, 74, 74, 77], STONE[2])
    for y in range(5, 46):
        inset = max(0, 10 - (y - 5) // 3)
        shade = 3 if y > 42 else 2 if y % 8 == 4 else 0 if y % 8 == 5 else 1
        d.line([(2 + inset, y), (77 - inset, y)], roof[shade])
        if shade == 1:
            for x in range(4 + (y // 8 % 2) * 5, 78, 10):
                if 2 + inset <= x <= 77 - inset:
                    d.point((x, y), roof[2])
    d.rectangle([58, 1, 65, 14], STONE[2])
    d.rectangle([58, 1, 65, 3], STONE[0])
    d.rectangle([33, 55, 46, 77], WOOD[3])
    d.rectangle([35, 57, 44, 77], WOOD[1])
    d.rectangle([35, 57, 36, 77], WOOD[0])
    d.point([(43, 68), (43, 69)], YELLOW[1])
    for x in (12, 54):
        d.rectangle([x, 55, x + 13, 67], WOOD[3])
        d.rectangle([x + 1, 56, x + 12, 66], WATER[1])
        d.polygon([(x + 1, 56), (x + 6, 56), (x + 1, 62)], WATER[0])
        d.line([(x + 6, 56), (x + 6, 66)], WOOD[3])
        d.rectangle([x, 68, x + 13, 69], CREAM[0])
    return outline(im)


def person(hair, top, legs):
    """A 3 x 4 sheet of 16 x 32 frames: down, left, right, up."""
    skin, shade = rgb("ffd9b3"), rgb("e3a882")
    sheet = Image.new("RGBA", (48, 128), CLEAR)

    def frame(way, step):
        im, d = blank(16, 32)
        bob = 1 if step else 0
        side = way == "left"
        lx, rx = (5, 8)
        if side:
            a, b = {0: (6, 7), -1: (4, 9), 1: (5, 8)}[step]
            d.rectangle([b, 25, b + 2, 29], legs[2])
            d.rectangle([a, 25, a + 2, 29], legs[1])
            d.rectangle([a - 1, 29, a + 2, 30], INK)
            d.rectangle([b - 1, 29, b + 2, 30], INK)
        else:
            for x, up in ((lx, step == 1), (rx, step == -1)):
                foot = 28 if up else 30
                d.rectangle([x, 25, x + 2, foot - 1], legs[1])
                d.rectangle([x, foot - 1, x + 2, foot], INK)
        y = 17 - bob
        d.rectangle([4, y, 11, y + 8], top[1])
        d.rectangle([4, y + 7, 11, y + 8], top[2])
        if side:
            swing = {0: 6, -1: 4, 1: 8}[step]
            d.rectangle([swing, y + 2, swing + 2, y + 6], top[2])
            d.rectangle([swing, y + 6, swing + 2, y + 7], skin)
        else:
            for x, s in ((2, step), (12, -step)):
                d.rectangle([x, y + 1 + (s > 0), x + 1, y + 5 + (s > 0)], top[2])
                d.rectangle([x, y + 6 + (s > 0), x + 1, y + 7 + (s > 0)], skin)
        hy = 5 - bob
        d.rounded_rectangle([2, hy, 13, hy + 11], 3, skin)
        d.line([(4, hy + 11), (11, hy + 11)], shade)
        if way == "up":
            d.rounded_rectangle([2, hy - 1, 13, hy + 9], 3, hair[1])
            d.rectangle([4, hy, 8, hy + 1], hair[0])
            d.rectangle([3, hy + 8, 12, hy + 9], hair[2])
        elif way == "down":
            d.rounded_rectangle([2, hy - 1, 13, hy + 4], 3, hair[1])
            d.rectangle([4, hy, 8, hy + 1], hair[0])
            d.rectangle([2, hy + 3, 3, hy + 6], hair[1])
            d.rectangle([12, hy + 3, 13, hy + 6], hair[2])
            for x in (5, 10):
                d.rectangle([x, hy + 6, x, hy + 8], INK)
        else:
            d.rounded_rectangle([2, hy - 1, 13, hy + 4], 3, hair[1])
            d.rectangle([4, hy, 8, hy + 1], hair[0])
            d.rectangle([8, hy + 3, 13, hy + 8], hair[1])
            d.rectangle([11, hy + 7, 13, hy + 9], hair[2])
            d.rectangle([4, hy + 6, 4, hy + 8], INK)
        return outline(im)

    for row, way in enumerate(("down", "left", "right", "up")):
        for col, step in enumerate((-1, 0, 1)):
            im = frame("left" if way == "right" else way, step)
            if way == "right":
                im = im.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
            sheet.paste(im, (col * 16, row * 32))
    return sheet


def eyes(d, x1, x2, y):
    for x in (x1, x2):
        d.rectangle([x, y, x + 3, y + 6], INK)
        d.rectangle([x, y + 1, x + 1, y + 2], CREAM[0])


def sproutle():
    im, d = blank(64, 64)
    for x in (22, 42):
        ball(im, x, 56, 7, 5, LEAF)
    ball(im, 32, 41, 19, 17, LEAF)
    ball(im, 32, 47, 11, 9, CREAM)
    d.line([(32, 25), (32, 16)], LEAF[3], 2)
    ball(im, 23, 12, 10, 6, LEAF)
    ball(im, 42, 11, 10, 6, LEAF)
    eyes(d, 23, 37, 33)
    d.arc([28, 38, 36, 44], 20, 160, INK)
    return outline(im)


def emberkit():
    im, d = blank(64, 64)
    ball(im, 51, 33, 6, 12, YELLOW)
    ball(im, 50, 26, 8, 11, RED)
    ball(im, 50, 29, 4, 6, YELLOW)
    ball(im, 34, 48, 14, 12, RED)
    for x in (25, 41):
        ball(im, x, 58, 5, 4, RED)
    d.polygon([(11, 24), (13, 6), (24, 16)], RED[1])
    d.polygon([(45, 24), (43, 6), (32, 16)], RED[2])
    d.polygon([(14, 19), (15, 11), (20, 16)], YELLOW[0])
    d.polygon([(42, 19), (41, 11), (36, 16)], YELLOW[0])
    ball(im, 28, 28, 18, 15, RED)
    ball(im, 28, 35, 8, 6, CREAM)
    eyes(d, 18, 34, 23)
    d.rectangle([27, 32, 29, 33], INK)
    return outline(im)


def puddlefin():
    im, d = blank(64, 64)
    d.polygon([(48, 40), (62, 28), (62, 54)], WATER[3])
    d.polygon([(50, 40), (60, 32), (60, 42)], WATER[2])
    d.polygon([(22, 20), (34, 5), (42, 22)], WATER[3])
    ball(im, 30, 38, 23, 19, WATER)
    ball(im, 26, 47, 14, 9, CREAM)
    ball(im, 38, 48, 7, 5, WATER)
    eyes(d, 14, 29, 31)
    d.arc([18, 37, 28, 43], 20, 160, INK)
    return outline(im)


def main():
    items = []

    def add(kind, name, im, **extra):
        items.append((dict(kind=kind, name=name, w=im.width, h=im.height, **extra), im))

    def tile(name, im, layer, walk, tag):
        add("tile", name, im, layer=layer, walk=walk, tag=tag)

    tile("Grass", fill(T, T, grass_at), 0, "open", "Ground")
    tile("Path", fill(T, T, path_at), 0, "open", "Ground")
    tile("Water", fill(T, T, water_at), 0, "water", "Ground")
    tile("Stone floor", stone_floor(), 0, "open", "Ground")
    tile("Wood floor", wood_floor(), 0, "open", "Ground")
    tile("Wall", wall(), 0, "blocked", "Ground")
    tile("Ledge", ledge(), 0, "ledge", "Ground")
    add("stamp", "Path patch", patch(path_at, PATH[2], PATH[3]), layer=0, walk="open", tag="Ground", behind=0, patch=True)
    add("stamp", "Pond", patch(water_at, PATH[1], WATER[3]), layer=0, walk="water", tag="Ground", behind=0, patch=True)
    tile("Tall grass", tall_grass(), 1, "grass", "Nature")
    tile("Red flowers", flowers(RED[1], YELLOW[0]), 1, "open", "Nature")
    tile("Yellow flowers", flowers(YELLOW[1], RED[1]), 1, "open", "Nature")
    tile("Pebbles", pebbles(), 1, "open", "Nature")
    tile("Lily pad", lily(), 1, "water", "Nature")
    tile("Rock", rock(), 2, "blocked", "Nature")
    tile("Bush", bush(), 2, "blocked", "Nature")
    add("stamp", "Tree", tree(), layer=2, walk="blocked", tag="Nature", behind=2, patch=False)
    tile("Fence", fence(), 2, "blocked", "Town")
    tile("Sign", sign(), 2, "blocked", "Town")
    add("stamp", "Red house", house(RED), layer=2, walk="blocked", tag="Town", behind=2, patch=False)
    add("stamp", "Blue house", house(BLUE), layer=2, walk="blocked", tag="Town", behind=2, patch=False)
    add("character", "Hero", person(WOOD[1:] + [INK], RED, BLUE), fw=16, fh=32)
    add("character", "Villager", person(YELLOW, LEAF, WOOD), fw=16, fh=32)
    add("monster", "Sproutle", sproutle())
    add("monster", "Emberkit", emberkit())
    add("monster", "Puddlefin", puddlefin())

    width, x, y, row = 256, 0, 0, 0
    for meta, im in items:
        if x + im.width > width:
            x, y, row = 0, y + row, 0
        meta["x"], meta["y"] = x, y
        x, row = x + im.width, max(row, im.height)
    sheet = Image.new("RGBA", (width, y + row), CLEAR)
    for meta, im in items:
        sheet.paste(im, (meta["x"], meta["y"]))
    OUT.mkdir(parents=True, exist_ok=True)
    sheet.save(OUT / "starter.png")
    (OUT / "starter.json").write_text(json.dumps([m for m, _ in items], indent=1) + "\n")


if __name__ == "__main__":
    main()

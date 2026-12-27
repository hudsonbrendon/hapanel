#!/usr/bin/env python3
"""Desk stand of HAPanel for the Guition ESP32-S3-4848S040 (86.5 x 86.5 x 12 mm).

  pip install build123d && python stand.py   -> hapanel-stand.stl and .step

Modelled the way it prints: the front lies on the bed (z = 0), y goes up the front, z goes back.
Standing, it leans LEAN degrees back and rests on the plane y = z * tan(LEAN).
The board goes in from the front, the USB-C cable from the right side.
"""
import math
from build123d import *

BOARD, THICK, R_BOARD = 86.5, 12.0, 4.0
GAP = 0.35                      # clearance on each side
P = BOARD + 2 * GAP
W, SILL, H = 98.0, 8.0, 101.0  # width, frame below the board, height
LEAN = 12.0
WALL, FACE = 2.8, 2.6
DEEP, TOP = 74.0, 19.0          # depth at the bottom and at the top
YC = SILL + P / 2


def outline(d=0.0):
    """the front, d mm smaller"""
    return Pos(0, H / 2) * RectangleRounded(W - 2 * d, H - 2 * d, 9 - d)


def slab(sk, z0, z1):
    return extrude(Pos(0, 0, z0) * sk, z1 - z0)


body = slab(outline(), 0, DEEP)
body = chamfer(body.faces().sort_by(Axis.Z)[0].outer_wire().edges(), 1.2)
# hollow behind the board
BACK = THICK + .4
body -= slab(outline(WALL), BACK + 2.4, DEEP + 1)
# pocket of the board
pocket = Pos(0, YC) * RectangleRounded(P, P, R_BOARD)
body -= slab(pocket, -1, BACK)
rim = Pos(0, YC, 0) * RectangleRounded(P + 1.2, P + 1.2, R_BOARD + .6)
body -= loft([Pos(0, 0, -.01) * rim, Pos(0, YC, .6) * RectangleRounded(P, P, R_BOARD)])
# open the middle: only the corners stay, where the board rests
corner = 13.0
stop = Pos(0, YC) * Polygon(*[(sx * a, sy * b) for sx, sy, a, b in (
    (1, 1, P / 2 - corner, P / 2), (-1, 1, P / 2 - corner, P / 2), (-1, 1, P / 2, P / 2 - corner), (-1, -1, P / 2, P / 2 - corner),
    (-1, -1, P / 2 - corner, P / 2), (1, -1, P / 2 - corner, P / 2), (1, -1, P / 2, P / 2 - corner), (1, 1, P / 2, P / 2 - corner))], align=None)
body -= slab(stop, BACK - 1, BACK + 4)
# small ribs that hold the board without glue
for s in (-1, 1):
    for y in (YC - 26, YC + 26):
        body += Pos(s * (P / 2 + .1), y, 1.6) * Cylinder(.55, BACK - 3, align=(Align.CENTER, Align.CENTER, Align.MIN))
# side opening for the USB: with the picture upright the port is on the right (negative x here)
USB_Y, USB_Z, PLUG_W, PLUG_H = YC - 10, 7.4, 14.5, 9.4      # takes plugs up to 13 x 8 mm
def mouth(grow, x):
    return Plane((x, USB_Y, USB_Z), x_dir=(0, 1, 0), z_dir=(-1, 0, 0)) * RectangleRounded(PLUG_W + grow, PLUG_H + grow, 3 + grow / 2)
body -= loft([mouth(0, -P / 2 + 1.5), mouth(0, -W / 2 + 1.2)])
body -= loft([mouth(0, -W / 2 + 1.2), mouth(2.6, -W / 2 - .1)])      # chamfered edge
# sloped floor
t = math.tan(math.radians(LEAN))
floor = Plane((0, 0, 0), x_dir=(1, 0, 0), z_dir=(0, -1, t))
body -= extrude(floor * Rectangle(400, 400), 80)
base = extrude(Plane.YZ * Pos(0, 0) * Polygon(*[(y, z) for z, y in ((6, 6 * t), (DEEP, DEEP * t), (DEEP, DEEP * t + 3), (6, 6 * t + 3))], align=None), W / 2, both=True)
body += base & slab(outline(), 0, DEEP)
# side: deep at the bottom, short at the top, in one curve
y0, y1 = DEEP * t + 7, H - 6
with BuildSketch(Plane.YZ) as sk:
    with BuildLine():
        l1 = Line((y0, DEEP + 1), (y0, DEEP))
        l2 = Bezier((y0, DEEP), (y0 + 26, DEEP - 2), (y1 - 46, TOP + 1), (y1, TOP))
        Polyline((y1, TOP), (220, TOP), (220, DEEP + 1), (y0, DEEP + 1))
    make_face()
body -= extrude(sk.sketch, W, both=True)
part = body.solids().sort_by(SortBy.VOLUME)[-1]
print("solids", len(body.solids()), "size", [round(v, 1) for v in part.bounding_box().size], "volume cm3", round(part.volume / 1000, 1), "valid", part.is_valid)
export_stl(part, "hapanel-stand.stl", tolerance=.02, angular_tolerance=.1)
export_step(part, "hapanel-stand.step")

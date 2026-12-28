"""The film of the site: the printed stand that shows Home Assistant.

  blender -b --factory-startup -P film/film.py -- frames 0-380 OUT_DIR [px] [samples]
  blender -b --factory-startup -P film/film.py -- hero PNG_DIR [px] [samples]     (the opening in two layers: base.png and tiles.png)
  blender -b --factory-startup -P film/film.py -- camera docs/film.json
  blender -b --factory-startup -P film/film.py -- closing FILE.png
  blender -b --factory-startup -P film/film.py -- save FILE.blend

CASE=black (the default) or CASE=white in the environment is the colour of the stand: the site shows the
black one in light mode and the white one in dark mode. Then film/encode.sh makes the webp files.
The panel's screen is a hole (holdout): the site puts real HTML there, using the
projection matrices written by "camera". Front = -Y, up = +Z, 1 unit = 5 cm.
The frame numbers of each chapter are repeated in docs/site.js.
"""
import bpy, bmesh, json, math, os, random, sys
from math import pi, sin, cos, radians as rad
from mathutils import Matrix, Vector
from bpy_extras.object_utils import world_to_camera_view

HERE = os.path.dirname(os.path.abspath(__file__))
ARGS = sys.argv[sys.argv.index("--") + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.preferences.addon_enable(module="io_curve_svg")
S = bpy.context.scene
COL = S.collection
LAST, HERO = 380, 30
MM = 1 / 50
random.seed(4)


# ---------- materials ----------
def lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c] + [1]


def bsdf(m): return next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def mat(name, color, rough=.4, metal=0., coat=0., emit=0.):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    i = bsdf(m).inputs
    i["Base Color"].default_value = lin(color)
    i["Roughness"].default_value = rough
    i["Metallic"].default_value = metal
    i["Coat Weight"].default_value = coat
    i["Coat Roughness"].default_value = .06
    if emit:
        i["Emission Color"].default_value = lin(color)
        i["Emission Strength"].default_value = emit
    return m


# ---------- geometry ----------
def link(o, parent=None, loc=(0, 0, 0)):
    COL.objects.link(o)
    o.parent, o.location = parent, loc
    return o


def empty(name, parent=None, loc=(0, 0, 0)): return link(bpy.data.objects.new(name, None), parent, loc)


def loft(name, rings, m, parent=None, loc=(0, 0, 0)):
    """rings: [(points [(x, z)], y)], all with the same number of points"""
    n, k = len(rings[0][0]), len(rings)
    v = [(x, y, z) for pts, y in rings for x, z in pts]
    f = [(r * n + i, r * n + (i + 1) % n, (r + 1) * n + (i + 1) % n, (r + 1) * n + i) for r in range(k - 1) for i in range(n)]
    f += [tuple(range(n))[::-1], tuple(range((k - 1) * n, k * n))]
    me = bpy.data.meshes.new(name)
    me.from_pydata(v, [], f)
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    me.shade_smooth()
    me.set_sharp_from_angle(angle=rad(35))
    me.materials.append(m)
    return link(bpy.data.objects.new(name, me), parent, loc)


def inset(pts, d):
    n, out = len(pts), []
    for i in range(n):
        t = (Vector(pts[(i + 1) % n]) - Vector(pts[i - 1])).normalized()
        out.append((pts[i][0] - t.y * d, pts[i][1] + t.x * d))
    return out


def prism(name, pts, y0, y1, bev, m, parent=None, loc=(0, 0, 0), seg=6):
    a = [pi / 2 * i / seg for i in range(seg + 1)]
    r = [(inset(pts, bev * (1 - sin(t))), y0 + bev * (1 - cos(t))) for t in a]
    r += [(inset(pts, bev * (1 - cos(t))), y1 - bev * (1 - sin(t))) for t in a]
    return loft(name, r, m, parent, loc)


def circle(r, n=96, cx=0, cz=0): return [(cx + r * cos(2 * pi * i / n), cz + r * sin(2 * pi * i / n)) for i in range(n)]


def rrect(w, h, r, k=14, cx=0, cz=0):
    p = []
    for q, (sx, sz) in enumerate([(1, 1), (-1, 1), (-1, -1), (1, -1)]):
        for i in range(k + 1):
            a = pi / 2 * (q + i / k)
            p.append((cx + sx * (w / 2 - r) + r * cos(a), cz + sz * (h / 2 - r) + r * sin(a)))
    return p


def tube(name, pts, r, m, parent, taper=None):
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution, cu.use_fill_caps = "3D", r, 8, True
    sp = cu.splines.new("POLY")
    sp.points.add(len(pts) - 1)
    for i, (q, c) in enumerate(zip(sp.points, pts)):
        q.co = (*c, 1)
        if taper: q.radius = taper(i / (len(pts) - 1))
    sp.use_smooth = True
    cu.materials.append(m)
    return link(bpy.data.objects.new(name, cu), parent)


def arc(r, a0, a1, y=0, n=60): return [(r * cos(rad(a0 + (a1 - a0) * i / n)), y, r * sin(rad(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def ball(name, r, m, parent, loc, sc=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=r)
    o = bpy.context.object
    o.name, o.parent, o.location, o.scale = name, parent, loc, sc
    o.data.shade_smooth(); o.data.materials.append(m)
    return o


def lathe(name, prof, m, parent, loc=(0, 0, 0), n=96):
    """profile [(radius, z)] turned around Z"""
    v = [(r * cos(2 * pi * i / n), r * sin(2 * pi * i / n), z) for r, z in prof for i in range(n)]
    f = [(a * n + i, a * n + (i + 1) % n, (a + 1) * n + (i + 1) % n, (a + 1) * n + i) for a in range(len(prof) - 1) for i in range(n)]
    me = bpy.data.meshes.new(name); me.from_pydata(v, [], f)
    me.shade_smooth(); me.set_sharp_from_angle(angle=rad(35)); me.materials.append(m)
    return link(bpy.data.objects.new(name, me), parent, loc)


def svg(name, m, parent, size, y, line=None):
    """an icon from film/icons, 24 x 24: strokes as round tubes (line = radius) or a filled shape"""
    before = set(bpy.data.objects)
    bpy.ops.import_curve.svg(filepath=os.path.join(HERE, "icons", name + ".svg"))
    k = size / (24 * .0254 / 72)  # the importer works at 72 dpi, in metres
    e_ = empty("ico_" + name, parent, (0, y, 0))
    new = [o for o in bpy.data.objects if o not in before and o != e_]
    for o in new:
        d = o.data
        d.transform(Matrix.Translation(o.location))
        d.resolution_u, d.bevel_resolution = 12, 4
        if line: d.dimensions, d.fill_mode, d.bevel_depth, d.use_fill_caps = "3D", "FULL", line / k, True
        else: d.dimensions, d.fill_mode, d.extrude, d.bevel_depth = "2D", "BOTH", .012 / k, .003 / k
        d.materials.clear(); d.materials.append(m)
        for c in o.users_collection: c.objects.unlink(o)
        link(o, e_)
        o.scale, o.rotation_euler = (k,) * 3, (pi / 2, 0, 0)
    bpy.context.view_layer.update()
    c = [o.matrix_basis @ Vector(b) for o in new for b in o.bound_box]
    dx, dz = ((min(v[i] for v in c) + max(v[i] for v in c)) / 2 for i in (0, 2))
    for o in new: o.location.x -= dx; o.location.z -= dz
    return e_


PLA = mat("pla", *{"black": ("1B1D20", .42), "white": ("F3F3F0", .5)}[os.environ.get("CASE", "black")])
SILVER = mat("silver", "C9CCD2", .32, .9)
GLASS = mat("glass", "030406", .07, 0, 1)
CERAMIC = mat("ceramic", "F6F8FA", .26, 0, .8)
YELLOW = mat("yellow", "FFB931", .3, 0, .7)
NAVY = mat("navy", "0C3A5C", .3, .05, .7)
CORAL = mat("coral", "FF6B4A", .3, 0, .7)
GREEN = mat("green", "2FBF71", .32, 0, .7)
SKY = mat("sky", "7CD6FA", .3, 0, .6)
SLATE = mat("slate", "16222D", .35, 0, .6)
RAIL = mat("rail", "33434F", .5)
CORD = mat("cord", {"black": "1E2024", "white": "E9EEF2"}[os.environ.get("CASE", "black")], .45)  # the cable matches the stand
HOLE = bpy.data.materials.new("hole")
HOLE.use_nodes = True
hout = next(n for n in HOLE.node_tree.nodes if n.type == "OUTPUT_MATERIAL")
HOLE.node_tree.links.new(HOLE.node_tree.nodes.new("ShaderNodeHoldout").outputs[0], hout.inputs["Surface"])

# ---------- the stand and the board ----------
SW = SH = 480                        # the screen in points: the HTML uses the same size
U = 71.9 * MM / SW
LEAN, YC, B = 12, (8 + 87.2 / 2) * MM, 86.5 * MM
dev = empty("dev")
body = empty("body", dev, (0, -.7, -.985))
bpy.ops.wm.stl_import(filepath=os.path.join(HERE, "..", "docs", "case", "hapanel-stand.stl"))
stand = bpy.context.object
stand.name = "stand"
stand.data.transform(Matrix.Scale(MM, 4) @ Matrix.Rotation(pi, 4, "Z") @ Matrix.Rotation(rad(12), 4, "X") @ Matrix.Rotation(pi / 2, 4, "X"))  # printed lying on its front
bm = bmesh.new(); bm.from_mesh(stand.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
bm.to_mesh(stand.data); bm.free()
stand.data.shade_smooth(); stand.data.set_sharp_from_angle(angle=rad(28))
stand.data.materials.clear(); stand.data.materials.append(PLA)
stand.parent = body
lean = empty("lean", body); lean.rotation_euler.x = rad(-LEAN)
board = empty("board", lean, (0, 0, YC))
prism("shell", rrect(B, B, 4 * MM), .8 * MM, 11.9 * MM, 1.4 * MM, SILVER, board)
prism("glass", rrect(84.6 * MM, 84.6 * MM, 3 * MM), 0, 1.0 * MM, .35 * MM, GLASS, board, seg=4)
hole = prism("hole", rrect(SW * U, SH * U, .4 * MM, 3), -.0012, -.0006, .0001, HOLE, board, seg=1)
screen = empty("screen", board, (0, -.0012, 0))
usb = Vector((B / 2, 7.4 * MM, -10 * MM))  # on the right, a little below the middle
prism("port", rrect(.3 * MM, 9 * MM, .1 * MM, 3, usb.x, usb.z), usb.y - 1.6 * MM, usb.y + 1.6 * MM, .1 * MM, GLASS, board, seg=1)
for x, z in ((-20, 12), (18, -14)): prism("label", rrect(26 * MM, 9 * MM, 1 * MM, 4, x * MM, z * MM), 11.8 * MM, 12.1 * MM, .1 * MM, RAIL, board, seg=1)

cable = empty("cable", lean)
uz = YC + usb.z
prism("plug", rrect(20 * MM, 12 * MM, 3 * MM, 8, usb.x + 11 * MM, uz), usb.y - 3.4 * MM, usb.y + 3.4 * MM, 1.6 * MM, CORD, cable)
prism("metal", rrect(6 * MM, 8.4 * MM, .6 * MM, 4, usb.x - 1 * MM, uz), usb.y - 1.3 * MM, usb.y + 1.3 * MM, .4 * MM, SILVER, cable, seg=2)
P = [Vector(p) for p in ((usb.x + .4, usb.y, uz), (usb.x + .56, usb.y + .02, uz - .01), (usb.x + .78, usb.y + .34, uz - .14), (usb.x + .7, .95, .42), (1.2, 1.5, .16), (.9, 1.95, -.1), (.75, 2.2, -1.4), (.75, 2.2, -4))]
line = []
for i in range(len(P) - 1):  # Catmull-Rom
    a, b, c, d = P[max(0, i - 1)], P[i], P[i + 1], P[min(len(P) - 1, i + 2)]
    line += [.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3) for t in (q / 14 for q in range(14))]
tube("cord", line, .036, CORD, cable)

# ---------- things that go into the screen ----------
tiles = []
for k, m, mi in (("lightbulb", YELLOW, SLATE), ("thermometer", CERAMIC, CORAL), ("lock", NAVY, SKY), ("zap", GREEN, CERAMIC)):
    e_ = empty("tile_" + k)
    prism("t", rrect(.74, .74, .19), -.075, .075, .045, m, e_, seg=8)
    svg(k, mi, e_, .42, -.083, .018)
    tiles.append(e_)
    for o in e_.children_recursive: o.visible_glossy = False  # or it smudges the glass over the clock

toys = []
e_ = empty("weather")
ball("sun", .3, YELLOW, e_, (.17, .1, .18))
for x, z, r in ((-.22, -.06, .2), (.03, .02, .25), (.27, -.07, .18), (.02, -.12, .19), (-.1, -.12, .17), (.16, -.13, .17)): ball("cloud", r, CERAMIC, e_, (x, -.1, z))
toys.append(e_)
for m, a in ((GREEN, 95), (YELLOW, 80)):
    e_ = empty("gauge")
    prism("c", rrect(.92, .74, .13), -.05, .05, .03, SLATE, e_)
    tube("rail", arc(.29, 0, 180, -.075), .052, RAIL, e_)
    tube("value", arc(.29, a, 180, -.08), .058, m, e_)
    for o in e_.children[1:]: o.location.z = -.13
    ball("hub", .06, CERAMIC, e_, (0, -.08, -.13))
    toys.append(e_)

# pendant lamp: its light follows the slider on the screen
lamp = empty("lamp")
SHADE = mat("shade", "FFB931", .35, 0, .6, emit=.01)
BULB = mat("bulb", "FFD9A0", .4, emit=.01)
lathe("shade", [(.05, .40), (.09, .385), (.13, .33), (.2, .22), (.33, .06), (.4, -.06), (.405, -.08), (.39, -.08), (.38, -.05), (.31, .06), (.18, .21), (.1, .3), (.03, .33)], SHADE, lamp)
tube("cap", [(0, 0, .37), (0, 0, .47)], .055, SILVER, lamp)
tube("wire", [(0, 0, .45), (0, 0, 5)], .014, SLATE, lamp)
ball("bulb", .15, BULB, lamp, (0, 0, -.02))
bl = bpy.data.lights.new("bulb", "POINT"); bl.color, bl.shadow_soft_size, bl.energy = lin("FFD9A6")[:3], .16, 0
blo = link(bpy.data.objects.new("bulbl", bl), lamp, (0, 0, -.24))

# night: moon and stars
moon3 = empty("moon3")
MOON = mat("moonm", "FFE3A3", .5, emit=.85)
tube("crescent", arc(.3, 60, 330, 0, 90), .15, MOON, moon3, lambda t: .04 + .96 * sin(pi * t) ** .8)
STAR = mat("star", "FFF3D6", .5, emit=2.2)
stars = []
for i, (x, y, z, s) in enumerate(((-1.62, .9, .5, .05), (-.72, 1.2, 1.78, .06), (1.35, 1, 1.6, .055), (1.72, .8, .7, .04), (.55, 1.4, 1.9, .035), (1.6, .5, -.9, .045), (-1.7, .6, -.75, .04))):
    pts = [((s if q % 2 == 0 else s * .42) * cos(pi * q / 4 + pi / 2), (s if q % 2 == 0 else s * .42) * sin(pi * q / 4 + pi / 2)) for q in range(8)]
    stars.append((prism("star", pts, -.012, .012, .004, STAR, None, seg=2), (x, y, z)))

# ---------- light, floor, camera ----------
def area(name, loc, size, color="FFFFFF", target=(0, 0, 0), sy=None):
    l = bpy.data.lights.new(name, "AREA")
    l.shape, l.size, l.size_y, l.color = "RECTANGLE", size, sy or size, lin(color)[:3]
    o = link(bpy.data.objects.new(name, l), None, loc)
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return o


key = area("key", (-2.5, -4.6, 8.4), 6)
fill = area("fill", (7, -5, 2), 4, "E4F3FF")
face = area("face", (-2.5, -9, 3), 4)
strip = area("strip", (4.5, 2.5, 5), 1.2, sy=6)
edge = area("edge", (-5.5, .5, 1.5), .8, sy=6)
rimv = area("rim_warm", (-4.5, 3.5, 2.5), 2.5, "FFB45A")
rimb = area("rim_blue", (5, 3, 1), 2, "35B4FF")
moonl = area("moonl", (-3, -5, 5), 3, "BFE0FF")
glow = area("glow", (0, -.1, 0), 1.3, "BFE6FF", (0, -2, 0))  # the screen lights what is in front of it
glow.parent = board
W = bpy.data.worlds.new("w"); S.world = W
W.use_nodes = True
bg = next(n for n in W.node_tree.nodes if n.type == "BACKGROUND")
bg.inputs[0].default_value = lin("EDF5FA")

bpy.ops.mesh.primitive_plane_add(size=30)
floor = bpy.context.object
floor.is_shadow_catcher = True
nf = bpy.data.collections.new("no_floor")  # only the key light casts a shadow on the floor
nf.objects.link(floor)
nf.collection_objects[0].light_linking.link_state = "EXCLUDE"
for l in (fill, strip, edge, face): l.light_linking.receiver_collection = nf

cam = link(bpy.data.objects.new("cam", bpy.data.cameras.new("cam")))
S.camera = cam
cam.data.lens = 85
aim = empty("aim")
tc = cam.constraints.new("TRACK_TO")
tc.target, tc.track_axis, tc.up_axis = aim, "TRACK_NEGATIVE_Z", "UP_Y"


# ---------- animation ----------
def K(o, f, loc=None, rot=None, s=None):
    if loc is not None: o.location = loc; o.keyframe_insert("location", frame=f)
    if rot is not None: o.rotation_euler = [rad(a) for a in rot]; o.keyframe_insert("rotation_euler", frame=f)
    if s is not None: o.scale = (s,) * 3; o.keyframe_insert("scale", frame=f)


def KV(sock, f, v, attr="default_value"):
    setattr(sock, attr, v); sock.keyframe_insert(attr, frame=f)


def fly(o, *steps):
    """steps: (frame, position, rotation, scale); outside of them the object is gone"""
    K(o, steps[0][0] - 1, s=1e-6)
    for f, p, r, s in steps: K(o, f, p, r, s)


# chapters: hero 30 | build 72-112 | dash 146-178 | touch 208-244 | night 272-290 | case 322-380
for f, p, r in ((0, (0, .4, 0), (0, 0, 150)), (30, (0, 0, 0), (0, 0, -24)), (72, (0, 0, 0), (3, 0, -12)), (112, (0, 0, 0), (3, 0, -8)),
                (146, (0, 0, 0), (3, 0, 20)), (178, (0, 0, 0), (2, 0, 13)), (208, (-.2, 0, -.1), (3, 0, 20)), (244, (-.2, 0, -.1), (2, 0, 12)),
                (272, (0, 0, -.1), (3, 0, -20)), (290, (0, 0, -.1), (2, 0, -12)), (322, (0, 0, -.1), (6, 0, -34)), (342, (0, 0, -.1), (6, 0, -26)),
                (380, (0, 0, -.1), (6, 0, -212))): K(dev, f, p, r)

HOVER = [((-1.42, -.7, .95), (6, -8, 26)), ((1.46, -.7, 1.0), (6, 9, -22)), ((-1.52, -.9, -.6), (8, 6, 20)), ((1.54, -.9, -.45), (6, -8, -22))]
SPOT = [(-.42, .4), (.42, .4), (-.42, 0), (.42, 0)]
for i, (e_, (hp, hr), (x, z)) in enumerate(zip(tiles, HOVER, SPOT)):
    d = 76 + i * 8
    fly(e_, (0, tuple(a * 2.3 for a in hp), (50, 40 * (-1) ** i, 100), 1), (22 + i * 2, hp, hr, 1), (34, hp, hr, 1),
        (d - 5, (hp[0] * .92, hp[1] - .1, hp[2] + .05), (hr[0], 0, hr[2] * .6), 1.04),
        (d + 4, (x, -1.0, z), (0, 0, 60), .66), (d + 9, (x * .9, -.42, z), (0, 0, 150), 1e-6))

TP = [((-1.3, -.7, .95), (4, -4, 20)), ((1.36, -.7, .55), (5, 6, -22)), ((-1.26, -.9, -.72), (6, 6, 22))]
SP = [(0, .3), (-.35, -.25), (.35, -.25)]
for i, (e_, (p, r), (x, z)) in enumerate(zip(toys, TP, SP)):
    sg = 1 if p[0] < 0 else -1
    d = 152 + i * 8
    fly(e_, (118 + i * 3, (p[0] * 2.4, -2.4, p[2] * 1.6), (20, 30 * sg, 80 * sg), .8), (143 + i, p, r, 1), (d, (p[0], p[1], p[2] + .03), r, 1),
        (d + 6, (x + (p[0] - x) * .3, -1.0, z), (0, 0, 14 * sg), .6), (d + 11, (x, -.42, z), (0, 0, 30 * sg), 1e-6))

LP = (1.36, -1.05, .74)
fly(lamp, (186, (LP[0], LP[1], 4.2), (0, 14, 0), 1), (202, (LP[0], LP[1], LP[2] - .08), (0, -5, 0), 1), (208, LP, (0, 3, 0), 1), (214, LP, (0, -1, 0), 1), (220, LP, (0, 0, 0), 1), (248, LP, (0, 0, 0), 1), (266, (LP[0], LP[1], 4.2), (0, 8, 0), 1), (267, None, None, 1e-6))
SLIDE = ((208, .02), (212, .1), (240, 1), (250, 1), (262, .02))  # the same numbers drive the slider in docs/site.js
for f, v in SLIDE:
    KV(bl, f, 520 * v ** 1.6, "energy"); KV(bsdf(BULB).inputs["Emission Strength"], f, 30 * v); KV(bsdf(SHADE).inputs["Emission Strength"], f, .55 * v)

fly(moon3, (248, (-1.3, .7, -1.9), (0, 40, 20), .8), (270, (-1.38, .7, 1.28), (0, 0, 16), 1), (290, (-1.34, .7, 1.4), (0, -8, 10), 1), (308, (-1.0, .7, 3.6), (0, -40, 0), .9), (309, None, None, 1e-6))
for i, (o, p) in enumerate(stars):
    t = 256 + i * 3
    fly(o, (t, p, (0, 0, 0), 1e-6), (t + 5, p, (0, 40, 0), 1.25), (t + 9, p, (0, 60, 0), .9), (290, p, (0, 90, 0), 1.1), (300, (p[0], p[1], p[2] + .3), (0, 140, 0), 1e-6))

# case: the board comes out, goes back in, and the stand turns around
O = Vector((0, 0, YC))
for f, y in ((300, 0), (320, -1.1), (328, -1.1), (342, 0)): K(board, f, O + Vector((0, y, 0)))
fly(cable, (304, (2.6, 0, 0), None, 1), (320, (.75, 0, 0), None, 1), (334, (.75, 0, 0), None, 1), (346, (0, 0, 0), None, 1))

for f, d, h, az in ((0, 11, 1.2, 0), (30, 10.8, .5, 0), (72, 10.6, .6, 0), (112, 10.4, .6, 0), (146, 9.9, .5, 0), (178, 9.4, .4, 0), (208, 10, .4, 0), (244, 9.6, .3, 0),
                    (272, 10, .5, 0), (290, 9.6, .4, 0), (322, 10.6, 1.6, 0), (342, 9.9, 1.4, 0), (380, 9.5, 1.9, 0)):
    K(cam, f, (0, -d, h)); K(aim, f, (0, 0, az))
for f, z in ((0, -.99), (30, -.99), (50, -14)): K(floor, f, (0, 0, z))

DAY = {face: 420, key: 560, fill: 170, strip: 520, edge: 260, rimv: 0, rimb: 0, moonl: 0, glow: 0}
DIM = {face: 0, key: 14, fill: 6, strip: 40, edge: 40, rimv: 120, rimb: 520, moonl: 60, glow: 9}
NIGHT = {face: 0, key: 6, fill: 6, strip: 60, edge: 60, rimv: 160, rimb: 900, moonl: 330, glow: 9}
if os.environ.get("CASE", "black") == "black":  # black on a dark background needs a stronger outline
    for L in (DIM, NIGHT):
        for l in (strip, edge, rimv, rimb): L[l] *= 1.8
for t, L, w in ((0, DAY, .36), (182, DAY, .36), (204, DIM, .02), (246, DIM, .02), (268, NIGHT, .02), (292, NIGHT, .02), (316, DAY, .36)):
    for l in DAY: KV(l.data, t, float(L[l]), "energy")
    KV(bg.inputs[1], t, w)

# ---------- camera for the HTML ----------
def projection(f):
    """4x4 matrix (as columns, for matrix3d) that takes a screen point to the canvas, 0..1"""
    S.frame_set(f)
    dg = bpy.context.evaluated_depsgraph_get()
    pr = cam.evaluated_get(dg).calc_matrix_camera(dg, x=1, y=1)
    m = pr @ cam.evaluated_get(dg).matrix_world.inverted() @ screen.evaluated_get(dg).matrix_world
    m = m @ Matrix(((U, 0, 0, -SW * U / 2), (0, 0, -U, 0), (0, -U, 0, SH * U / 2), (0, 0, 0, 1)))
    m = Matrix(((.5, 0, 0, .5), (0, -.5, 0, .5), (0, 0, 1, 0), (0, 0, 0, 1))) @ m
    k = (m @ Vector((SW / 2, SH / 2, 0, 1))).w
    return [[m[r][c] / k for c in range(4)] for r in (0, 1, 3)]


def seen(o):
    v = world_to_camera_view(S, cam, o)
    return v.x, 1 - v.y


def camera(path):
    out = {"m": [], "hero": []}
    for f in range(LAST + 1):
        m = projection(f)
        out["m"].append([float(f"{m[r][c]:.5g}") for c in range(4) for r in range(3)])
        if f == HERO:  # where each tile is, so the site can make it float
            for e_ in tiles:
                q = [seen(c.matrix_world @ Vector(b)) for c in e_.children if c.type == "MESH" for b in c.bound_box]
                x0, x1, y0, y1 = min(a for a, _ in q), max(a for a, _ in q), min(b for _, b in q), max(b for _, b in q)
                out["hero"].append([round(v, 4) for v in (x0 - .008, y0 - .008, x1 - x0 + .016, y1 - y0 + .016)])
    json.dump(out, open(path, "w"), separators=(",", ":"))


# ---------- render ----------
S.frame_start, S.frame_end = 0, LAST
R = S.render
R.engine = "CYCLES"
R.film_transparent = True
R.image_settings.file_format, R.image_settings.color_mode = "PNG", "RGBA"
R.use_persistent_data = True
S.view_settings.view_transform = "Khronos PBR Neutral"
C = S.cycles
C.use_denoising, C.denoiser = True, "OPENIMAGEDENOISE"
C.use_adaptive_sampling, C.adaptive_threshold = True, .03
C.max_bounces, C.transparent_max_bounces = 6, 6
C.caustics_reflective = C.caustics_refractive = False
C.seed = 3
try:
    pr = bpy.context.preferences.addons["cycles"].preferences
    pr.compute_device_type = "METAL"; pr.get_devices()
    for d in pr.devices: d.use = d.type == "METAL"
    C.device, C.denoising_use_gpu = "GPU", True
except TypeError: pass


def size(px, sm): R.resolution_x = R.resolution_y = px; R.resolution_percentage = 100; C.samples = sm


if ARGS[0] == "frames":
    out = ARGS[2]
    size(int(ARGS[3]) if len(ARGS) > 3 else 1280, int(ARGS[4]) if len(ARGS) > 4 else 64)
    for p in ARGS[1].split(","):
        lo, _, hi = p.partition("-")
        for f in range(int(lo), int(hi or lo) + 1):
            R.filepath = os.path.join(os.path.abspath(out), f"{f:04d}.png")
            if os.path.exists(R.filepath): continue
            S.frame_set(f)
            bpy.ops.render.render(write_still=True)
elif ARGS[0] == "hero":  # the site makes the tiles float: they come apart from the rest, which keeps their shadow
    size(int(ARGS[2]) if len(ARGS) > 2 else 1280, int(ARGS[3]) if len(ARGS) > 3 else 64)
    S.frame_set(HERO)
    floating = {o for e_ in tiles for o in e_.children_recursive}
    for name in ("base", "tiles"):
        for o in S.objects: o.visible_camera = (o in floating) == (name == "tiles")
        if name == "tiles": floor.hide_render = True
        R.filepath = os.path.join(os.path.abspath(ARGS[1]), name + ".png")
        bpy.ops.render.render(write_still=True)
elif ARGS[0] == "closing":  # the hero at night, with the logo lit on the screen
    size(int(ARGS[2]) if len(ARGS) > 2 else 1280, 96)
    S.frame_set(HERO)
    for l, e in NIGHT.items(): l.data.animation_data_clear(); l.data.energy = e
    W.node_tree.animation_data_clear(); bg.inputs[1].default_value = .02
    em = HOLE.node_tree.nodes.new("ShaderNodeEmission")
    em.inputs[0].default_value, em.inputs[1].default_value = lin("0A2433"), .8
    HOLE.node_tree.links.new(em.outputs[0], hout.inputs["Surface"])
    svg("home-assistant", mat("lit", "18BCF2", .4, emit=1.5), board, .8, -.02)
    R.filepath = os.path.abspath(ARGS[1])
    bpy.ops.render.render(write_still=True)
elif ARGS[0] == "camera": size(1000, 1); camera(ARGS[1])
elif ARGS[0] == "save": bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(ARGS[1]))

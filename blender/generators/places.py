"""The crater's places (visual pass): sheds, the ranger watchtower, the convoy truck, the lab and its fence, den
mouths, the breach in the west cliff, the hunter's camp.

Parameters: assets/params/places.json. Writes blender/build/places.glb: geometry only, one mesh per place and
material, named  <place>__<material>  (e.g. tower__planks). The game gives each material a tiling photo texture
(js/world/Places.js); UVs here are in metres, projected from the side each face looks to, so nothing stretches.
Every place is modelled around its own origin at ground level, +y up, facing +z.
"""
import math
import os

import bmesh
import bpy
from mathutils import noise, Matrix, Vector

from lib import common as C


class Kit:
    """Collects boxes, cylinders and quads per material for one place."""

    def __init__(self, name, bevel=0.012):
        self.name = name
        self.parts = {}
        self.bevel = bevel

    def bm(self, mat):
        if mat not in self.parts:
            self.parts[mat] = bmesh.new()
        return self.parts[mat]

    def box(self, mat, center, size, rot=(0, 0, 0)):
        """center/size in GAME space (x right, y up, z toward the viewer); rot in radians about game x, y, z."""
        b = self.bm(mat)
        m = Matrix.Translation(C.G(*center)) @ game_rot(rot) @ Matrix.Diagonal((size[0], size[2], size[1], 1))
        bmesh.ops.create_cube(b, size=1.0, matrix=m)

    def cyl(self, mat, a, b_, r0, r1=None, seg=10, cap=True):
        """A cylinder from game point a to b."""
        b = self.bm(mat)
        A, B = C.G(*a), C.G(*b_)
        d = B - A
        L = d.length
        q = Vector((0, 0, 1)).rotation_difference(d.normalized())
        m = Matrix.Translation((A + B) / 2) @ q.to_matrix().to_4x4()
        bmesh.ops.create_cone(b, cap_ends=cap, segments=seg, radius1=r0, radius2=r1 if r1 is not None else r0, depth=L, matrix=m)

    def stone(self, mat, center, size, rot=0.0, seed=0.0):
        """A rough stone: an icosphere pushed about by noise, squashed to size (game space)."""
        b = self.bm(mat)
        m = Matrix.Translation(C.G(*center)) @ game_rot((0, rot, 0)) @ Matrix.Diagonal((size[0] / 2, size[2] / 2, size[1] / 2, 1))
        made = bmesh.ops.create_icosphere(b, subdivisions=2, radius=1.0, matrix=Matrix.Identity(4))
        for v in made['verts']:
            n = noise.noise(v.co * 1.7 + Vector((seed, seed * 0.7, 0))) * 0.22 + noise.noise(v.co * 4.1 + Vector((0, seed, 3))) * 0.07
            v.co = v.co * (1 + n)
            v.co.z = max(v.co.z, -0.75) if v.co.z < 0 else v.co.z      # a flatter bed
            v.co = m @ v.co

    def quad(self, mat, pts):
        b = self.bm(mat)
        vs = [b.verts.new(C.G(*p)) for p in pts]
        b.faces.new(vs)

    def build(self, out):
        for mat, b in self.parts.items():
            me = bpy.data.meshes.new(f'{self.name}__{mat}')
            bmesh.ops.recalc_face_normals(b, faces=b.faces)
            # a small bevel on every hard edge: boards and beams catch the light along their edges instead of
            # reading as sharp CG boxes (overhaul)
            if mat not in ('fence', 'web', 'dark', 'canvas'):
                sharp = [e for e in b.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > 1.2]
                if sharp:
                    bmesh.ops.bevel(b, geom=sharp, offset=self.bevel, segments=1 if self.bevel > 0.005 else 2, affect='EDGES', clamp_overlap=True)
            b.to_mesh(me)
            b.free()
            ob = bpy.data.objects.new(me.name, me)
            bpy.context.scene.collection.objects.link(ob)
            box_uv(ob)
            out.append(ob)


def game_rot(r):
    # game axes -> blender: x -> x, y -> z, z -> -y
    return (Matrix.Rotation(r[1], 4, 'Z') @ Matrix.Rotation(-r[2], 4, 'Y') @ Matrix.Rotation(r[0], 4, 'X'))


def box_uv(ob, scale=1.0):
    me = ob.data
    uvl = me.uv_layers.new(name='UVMap')
    for poly in me.polygons:
        n = poly.normal
        ax = max(range(3), key=lambda i: abs(n[i]))
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            if ax == 0:
                uv = (co.y, co.z)
            elif ax == 1:
                uv = (co.x, co.z)
            else:
                uv = (co.x, co.y)
            uvl.data[li].uv = (uv[0] / scale, uv[1] / scale)


# ---------------------------------------------------------------- places
def shed(name, kind, r, W=3.2, D=2.6):
    k = Kit(name)
    H, Hb = 2.5, 2.0
    lean = {'plank': 0.0, 'tin': 0.04, 'collapsed': 0.0, 'old': 0.06}[kind]
    wall = 'siding' if kind in ('plank', 'old') else 'planks'
    # floor sill and corner posts
    for sx in (-1, 1):
        for sz in (-1, 1):
            h = H if sz < 0 else Hb
            if kind == 'collapsed' and sx > 0 and sz > 0:
                h *= 0.4
            k.box('planks', (sx * W / 2, h / 2, sz * D / 2), (0.12, h, 0.12), (0, 0, lean * sx))
    # walls as vertical boards with gaps
    def board_wall(x0, x1, z, h0, h1, missing=()):
        n = int(abs(x1 - x0) / 0.2)
        for i in range(n):
            if i in missing:
                continue
            t = (i + 0.5) / n
            x = x0 + (x1 - x0) * t
            h = h0 + (h1 - h0) * t
            k.box(wall, (x, h / 2, z), (0.19, h, 0.03), (0, 0, lean + r.uniform(-0.01, 0.01)))
    front_missing = (4, 5, 6, 7) if kind != 'collapsed' else (2, 3, 4, 5, 6, 7, 8, 9, 10)
    board_wall(-W / 2, W / 2, D / 2, Hb, Hb, missing=front_missing)          # front, a doorway
    board_wall(-W / 2, W / 2, -D / 2, H, H, missing=(r.randint(3, 12),))      # back
    for sx in (-1, 1):
        n = int(D / 0.2)
        for i in range(n):
            if kind == 'collapsed' and sx > 0 and i > n // 3:
                continue
            t = (i + 0.5) / n
            z = -D / 2 + D * t
            h = H + (Hb - H) * t
            if kind == 'plank' and sx < 0 and 5 <= i <= 7:
                k.box(wall, (sx * W / 2, 0.45, z), (0.03, 0.9, 0.19))   # a window gap
                k.box(wall, (sx * W / 2, h - 0.25, z), (0.03, 0.5, 0.19))
                continue
            k.box(wall, (sx * W / 2, h / 2, z), (0.03, h, 0.19), (0, 0, lean))
    # the door: ajar, or fallen
    if kind != 'collapsed':
        k.box('planks', (0.25, 0.95, D / 2 + 0.35), (0.8, 1.9, 0.04), (0, -1.1, 0))
    else:
        k.box('planks', (0.6, 0.06, D / 2 + 1.0), (0.8, 1.9, 0.04), (math.pi / 2 - 0.08, 0.3, 0))
    # roof
    roof = 'tin' if kind in ('tin', 'collapsed') else 'shingles'
    slope = math.atan2(H - Hb, D)
    if kind == 'collapsed':
        k.box(roof, (0.4, 1.0, 0.3), (W + 0.5, 0.04, D + 0.5), (0.5, 0.2, -0.35))
    else:
        k.box(roof, (0, (H + Hb) / 2 + 0.08, 0), (W + 0.5, 0.05, D + 0.6), (slope, 0, 0))
        k.box('planks', (0, (H + Hb) / 2 + 0.03, 0), (W + 0.3, 0.06, 0.12), (slope, 0, 0))
    # things inside and around: a crate, a barrel, a chopping block
    k.box('planks', (-W / 2 + 0.5, 0.3, -D / 2 + 0.5), (0.6, 0.6, 0.6), (0, 0.3, 0))
    k.cyl('rust', (W / 2 + 0.5, 0, -0.4), (W / 2 + 0.5, 0.9, -0.4), 0.3, seg=14)
    k.cyl('deadbark', (-W / 2 - 0.7, 0, D / 2 + 0.3), (-W / 2 - 0.7, 0.5, D / 2 + 0.3), 0.3, seg=12)
    return k


def tower(r):
    k = Kit('tower')
    Hp, half = 8.0, 1.5
    legs = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    spread = 0.55
    for sx, sz in legs:
        k.box('planks', (sx * (half + spread / 2), Hp / 2, sz * (half + spread / 2)), (0.22, Hp + 0.3, 0.22), (sz * 0.035, 0, -sx * 0.035))
    # cross braces on each side, every 2.6 m
    for lvl in range(3):
        y0, y1 = 0.6 + lvl * 2.5, 0.6 + (lvl + 1) * 2.5
        for side in range(4):
            a, b = legs[side], legs[(side + 1) % 4]
            w0 = half + spread * (1 - y0 / Hp) / 2 + 0.05
            w1 = half + spread * (1 - y1 / Hp) / 2 + 0.05
            for (p, q) in (((a[0] * w0, y0, a[1] * w0), (b[0] * w1, y1, b[1] * w1)), ((a[0] * w1, y1, a[1] * w1), (b[0] * w0, y0, b[1] * w0))):
                k.cyl('planks', p, q, 0.06, seg=6)
    # platform, railing, hut
    k.box('planks', (0, Hp, 0), (half * 2 + 1.0, 0.15, half * 2 + 1.0))
    for i in range(-4, 5):
        for (x, z) in ((i * 0.4, -half - 0.5), (i * 0.4, half + 0.5), (-half - 0.5, i * 0.4), (half + 0.5, i * 0.4)):
            k.box('planks', (x, Hp + 0.5, z), (0.06, 1.0, 0.06))
    for (x, z, w, d) in ((0, -half - 0.5, 4.0, 0.08), (0, half + 0.5, 4.0, 0.08), (-half - 0.5, 0, 0.08, 4.0), (half + 0.5, 0, 0.08, 4.0)):
        k.box('planks', (x, Hp + 1.0, z), (w, 0.1, d))
    hut = 1.2
    for (x, z, w, d) in ((0, -hut, hut * 2, 0.06), (-hut, 0, 0.06, hut * 2), (hut, 0, 0.06, hut * 2)):
        k.box('siding', (x, Hp + 0.6, z), (w, 1.1, d))
    for sx in (-1, 1):
        for sz in (-1, 1):
            k.box('planks', (sx * hut, Hp + 1.4, sz * hut), (0.1, 2.6, 0.1))
    k.box('shingles', (-0.55, Hp + 2.9, 0), (1.6, 0.06, hut * 2 + 0.6), (0, 0, 0.45))
    k.box('shingles', (0.55, Hp + 2.9, 0), (1.6, 0.06, hut * 2 + 0.6), (0, 0, -0.45))
    # ladder up the front
    for sx in (-0.3, 0.3):
        k.box('planks', (sx, Hp / 2, half + spread / 2 + 0.6), (0.08, Hp + 0.6, 0.08), (-0.08, 0, 0))
    for i in range(int(Hp / 0.35)):
        y = 0.3 + i * 0.35
        k.box('planks', (0, y, half + spread / 2 + 0.6 - y * 0.08), (0.7, 0.05, 0.06))
    return k


def truck(r):
    k = Kit('truck')
    paint, L = 'paint', 7.0
    # chassis rails
    for sx in (-0.45, 0.45):
        k.box('rust', (sx, 0.75, 0), (0.15, 0.25, L))
    # wheels: three axles, one sunk and flat; chunky tyres with a tread ring, a dished hub and lug nuts (overhaul)
    for i, z in enumerate((-2.6, 1.6, 2.9)):
        for sx in (-1, 1):
            sink = 0.25 if (i == 0 and sx < 0) else 0.0
            y = 0.5 - sink
            k.cyl('rubber', (sx * 1.02, y, z), (sx * 1.42, y, z), 0.5, seg=24)
            for t in range(12):                                   # tread blocks
                aa = t * math.pi / 6
                k.box('rubber', (sx * 1.22, y + math.sin(aa) * 0.5, z + math.cos(aa) * 0.5), (0.38, 0.07, 0.1), (aa, 0, 0))
            k.cyl('rust', (sx * 1.41, y, z), (sx * 1.44, y, z), 0.3, 0.26, seg=16)
            k.cyl('metal', (sx * 1.43, y, z), (sx * 1.47, y, z), 0.1, seg=10)
            for t in range(6):
                aa = t * math.pi / 3
                k.cyl('metal', (sx * 1.43, y + math.sin(aa) * 0.19, z + math.cos(aa) * 0.19), (sx * 1.46, y + math.sin(aa) * 0.19, z + math.cos(aa) * 0.19), 0.025, seg=6)
    # rounded fenders over the front wheels, flat mudguards over the back pair
    for sx in (-1, 1):
        for t in range(9):
            a0, a1 = math.pi * t / 9, math.pi * (t + 1) / 9
            p0 = (sx * 1.2, 0.5 + math.sin(a0) * 0.68, -2.6 + math.cos(a0) * 0.68)
            p1 = (sx * 1.2, 0.5 + math.sin(a1) * 0.68, -2.6 + math.cos(a1) * 0.68)
            mid = ((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2)
            ln = math.dist(p0, p1)
            k.box('paint', mid, (0.5, 0.04, ln + 0.02), (-(a0 + a1) / 2 + math.pi / 2, 0, 0))
        k.box('paint', (sx * 1.2, 1.08, 2.25), (0.5, 0.04, 2.1))
        k.box('rust', (sx * 1.25, 0.62, -1.35), (0.4, 0.04, 1.2))            # running board
    # cab: body, a rounded roof, the back wall; the hood is a half round over the engine
    k.box(paint, (0, 1.55, -2.0), (2.2, 1.2, 1.6))
    k.box(paint, (0, 2.45, -2.0), (2.1, 0.6, 1.5))
    k.cyl(paint, (-1.05, 2.75, -2.0), (1.05, 2.75, -2.0), 0.18, seg=12)
    k.box(paint, (0, 2.85, -2.0), (2.1, 0.12, 1.2))
    for t in range(8):
        a0, a1 = math.pi * t / 8, math.pi * (t + 1) / 8
        x0, y0 = math.cos(a0) * 0.85, 1.5 + math.sin(a0) * 0.42
        x1, y1 = math.cos(a1) * 0.85, 1.5 + math.sin(a1) * 0.42
        k.quad(paint, [(x0, y0, -2.8), (x1, y1, -2.8), (x1, y1, -4.05), (x0, y0, -4.05)])
    k.box(paint, (0, 1.2, -3.42), (1.7, 0.6, 1.25))
    # grille: a frame and slats, two round headlamps (one smashed), a heavy bumper with tow hooks
    k.box('metal', (0, 1.45, -4.08), (1.1, 0.75, 0.06))
    for t in range(9):
        k.box('rust', (-0.45 + t * 0.112, 1.45, -4.12), (0.035, 0.66, 0.05))
    for sx in (-0.72, 0.72):
        k.cyl('metal', (sx, 1.65, -4.0), (sx, 1.65, -4.18), 0.13, 0.15, seg=14)
        k.cyl('dark' if sx < 0 else 'metal', (sx, 1.65, -4.18), (sx, 1.65, -4.19), 0.12, seg=14)
    k.box('rust', (0, 0.95, -4.25), (2.3, 0.28, 0.18))
    for sx in (-0.7, 0.7):
        k.cyl('rust', (sx, 0.95, -4.35), (sx, 0.95, -4.5), 0.05, seg=6)
    k.box('dark', (0, 2.45, -2.77), (1.9, 0.5, 0.02), (0.12, 0, 0))            # broken windscreen
    k.box('dark', (1.11, 2.4, -2.0), (0.02, 0.45, 0.95))
    k.box(paint, (-1.25, 1.85, -1.75), (0.06, 1.0, 0.9), (0, 0.9, 0))          # the driver's door hanging open
    # fuel tank and a spare wheel behind the cab
    k.cyl('paint', (1.15, 0.85, -0.9), (1.15, 0.85, 0.1), 0.26, seg=14)
    k.cyl('rubber', (0, 1.75, -1.0), (0, 1.75, -1.3), 0.48, seg=20)
    # cargo bed and a torn canvas cover on hoops
    k.box(paint, (0, 1.15, 1.3), (2.4, 0.15, 4.6))
    for sx in (-1, 1):
        k.box(paint, (sx * 1.2, 1.55, 1.3), (0.06, 0.7, 4.6))
    k.box(paint, (0, 1.55, -0.95), (2.4, 0.7, 0.06))
    for z in (-0.7, 0.5, 1.7, 2.9):
        for a0 in range(8):
            a1 = a0 + 1
            p0 = (math.cos(math.pi * a0 / 8) * 1.2, 1.9 + math.sin(math.pi * a0 / 8) * 1.0, z)
            p1 = (math.cos(math.pi * a1 / 8) * 1.2, 1.9 + math.sin(math.pi * a1 / 8) * 1.0, z)
            k.cyl('rust', p0, p1, 0.025, seg=5, cap=False)
    for a0 in range(8):
        if a0 in (3, 4):
            continue          # torn open on top
        a1 = a0 + 1
        x0, y0 = math.cos(math.pi * a0 / 8) * 1.21, 1.9 + math.sin(math.pi * a0 / 8) * 1.01
        x1, y1 = math.cos(math.pi * a1 / 8) * 1.21, 1.9 + math.sin(math.pi * a1 / 8) * 1.01
        zz = 2.9 if a0 not in (2, 5) else 1.4
        k.quad('canvas', [(x0, y0, -0.7), (x1, y1, -0.7), (x1, y1, zz), (x0, y0, zz)])
        k.quad('canvas', [(x0, y0, zz), (x1, y1, zz), (x1, y1, -0.7), (x0, y0, -0.7)])
    # spilled crates
    for i in range(4):
        k.box('planks', (r.uniform(-2.5, 2.5) + 2.0, 0.25, r.uniform(1, 4)), (0.6, 0.5, 0.45), (0, r.uniform(0, 3), r.uniform(-0.2, 0.2)))
    return k


def lab(P, r):
    k = Kit('lab')
    W, D = P['w'], P['d']
    bw, bd, bh = 22.0, 12.0, 6.0
    # the main block, the annex, a loading dock
    k.box('concrete', (0, bh / 2, -2), (bw, bh, bd))
    k.box('concrete', (bw / 2 + 3.5, 2.0, 0), (7, 4.0, 8))
    k.box('concrete', (-3, 0.6, -2 + bd / 2 + 1.5), (8, 1.2, 3))
    k.box('rust', (0, bh + 0.15, -2), (bw + 0.4, 0.3, bd + 0.4))              # roof edge
    # dark windows along the front, a few with boards
    for i in range(7):
        x = -bw / 2 + 2 + i * 3.0
        k.box('dark', (x, 3.6, -2 + bd / 2 + 0.01), (1.6, 1.2, 0.04))
        if i % 3 == 1:
            k.box('planks', (x, 3.6, -2 + bd / 2 + 0.05), (1.8, 0.2, 0.04), (0, 0, 0.3))
    k.box('rust', (3.5, 1.4, -2 + bd / 2 + 0.03), (2.6, 2.8, 0.08))           # the big shutter door
    k.box('dark', (-7, 1.1, -2 + bd / 2 + 0.02), (1.1, 2.2, 0.06))            # a door left open
    # on the roof: vents, a water tank
    for i in range(3):
        k.box('rust', (-6 + i * 5, bh + 0.8, -3), (1.6, 1.2, 1.6))
    k.cyl('rust', (bw / 2 + 2, 0, -6), (bw / 2 + 2, 4, -6), 1.4, seg=20)
    # the fence: posts every 3 m, a chain-link panel between, a gap torn open on the south side
    hw, hd = W / 2, D / 2
    path = [(-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd), (-hw, -hd)]
    gap = (4.0, 7.5)   # metres along the south side where the fence is down
    for (x0, z0), (x1, z1) in zip(path, path[1:]):
        L = math.hypot(x1 - x0, z1 - z0)
        n = max(1, round(L / 3.0))
        for i in range(n):
            ax, az = x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n
            bx, bz = x0 + (x1 - x0) * (i + 1) / n, z0 + (z1 - z0) * (i + 1) / n
            k.cyl('metal', (ax, 0, az), (ax, 2.6, az), 0.04, seg=6)
            south = abs(z0 - hd) < 0.1 and abs(z1 - hd) < 0.1
            s = (ax + hw) if south else -1
            if south and gap[0] <= s <= gap[1]:
                # the panel lies flat on the ground, bent
                k.quad('fence', [(ax, 0.05, az), (bx, 0.05, bz), (bx, 0.5, bz + 2.0), (ax, 0.35, az + 2.2)])
                continue
            k.quad('fence', [(ax, 0.05, az), (bx, 0.05, bz), (bx, 2.4, bz), (ax, 2.4, az)])
            k.cyl('metal', (ax, 2.5, az), (bx, 2.5, bz), 0.025, seg=5, cap=False)
    return k


def den(name, r):
    k = Kit(name)
    # a mound of rock around a black hole sloping down into the ground
    for i in range(14):
        a = math.pi * 2 * i / 14
        rr = 2.6 + r.uniform(-0.3, 0.4)
        s = r.uniform(0.7, 1.4)
        k.box('rock', (math.cos(a) * rr, s * 0.25, math.sin(a) * rr), (s * 1.3, s * 0.9, s), (r.uniform(-0.4, 0.4), a, r.uniform(-0.4, 0.4)))
    for i in range(6):
        a = math.pi * (0.15 + 0.7 * i / 5)
        k.box('rock', (math.cos(a) * 2.0, 1.6 + math.sin(a) * 0.4, -0.6), (1.4, 1.0, 1.6), (0.3, a, 0.2))
    # the throat: a black funnel going down
    seg = 18
    b = k.bm('dark')
    rings = []
    for j, (rad, y) in enumerate(((2.0, 0.15), (1.5, -1.0), (1.0, -2.5), (0.5, -4.0))):
        ring = [b.verts.new(C.G(math.cos(2 * math.pi * i / seg) * rad * 1.2, y, math.sin(2 * math.pi * i / seg) * rad - j * 0.6)) for i in range(seg)]
        rings.append(ring)
    for ra, rb in zip(rings, rings[1:]):
        for i in range(seg):
            b.faces.new((ra[i], ra[(i + 1) % seg], rb[(i + 1) % seg], rb[i]))
    # webs across the mouth
    for i in range(4):
        a0, a1 = r.uniform(0, 3.1), r.uniform(0, 3.1)
        k.quad('web', [(math.cos(a0) * 2.1, 0.2, math.sin(a0) * 1.8), (math.cos(a0) * 1.4, 1.6, -0.2), (math.cos(a1 + 3.1) * 1.4, 1.5, -0.3), (math.cos(a1 + 3.1) * 2.1, 0.1, math.sin(a1) * 1.8)])
    return k


def breach(r):
    k = Kit('breach')
    # two leaning slabs of the cliff with a dark split between, rubble at the foot, webs
    for sx in (-1, 1):
        for j in range(4):
            k.box('rock', (sx * (2.2 + j * 0.6), 6 + j * 3, -j * 1.2), (3.2, 12 - j * 1.5, 3.0), (0.1 * j, sx * 0.15, -sx * (0.08 + j * 0.03)))
    k.box('dark', (0, 6, -1.6), (2.2, 12, 0.2))
    for i in range(18):
        s = r.uniform(0.4, 1.3)
        k.box('rock', (r.uniform(-4, 4), s * 0.3, r.uniform(0, 5)), (s * 1.2, s * 0.8, s), (r.uniform(-0.5, 0.5), r.uniform(0, 3), r.uniform(-0.5, 0.5)))
    for i in range(6):
        y = r.uniform(0.5, 7)
        k.quad('web', [(-1.6, y, -1.2), (1.6, y + r.uniform(-0.8, 0.8), -1.2), (1.2, y + 2.2, -0.9), (-1.2, y + 1.8, -0.9)])
    return k


def camp(r):
    k = Kit('camp')
    for i in range(10):
        a = math.pi * 2 * i / 10
        k.box('rock', (math.cos(a) * 0.7, 0.1, math.sin(a) * 0.7), (0.3, 0.22, 0.25), (0, a, 0))
    for i in range(4):
        a = i * 0.8
        k.cyl('charcoal', (math.cos(a) * 0.4, 0.08, math.sin(a) * 0.4), (-math.cos(a) * 0.3, 0.12, -math.sin(a) * 0.3), 0.06, seg=7)
    # a tripod with a pot
    for i in range(3):
        a = i * 2.09
        k.cyl('deadbark', (math.cos(a) * 0.8, 0, math.sin(a) * 0.8), (0, 1.5, 0), 0.03, seg=6)
    k.cyl('metal', (0, 0.7, 0), (0, 0.95, 0), 0.16, 0.18, seg=12)
    # an A-frame tent, torn and sagging
    tx, tz, L = -2.8, -1.0, 2.4
    k.cyl('deadbark', (tx, 1.25, tz - L / 2), (tx, 1.1, tz + L / 2), 0.03, seg=6)
    for sx in (-1, 1):
        k.quad('canvas', [(tx, 1.25, tz - L / 2), (tx, 1.1, tz + L / 2), (tx + sx * 1.0, 0.02, tz + L / 2 + 0.1), (tx + sx * 1.1, 0.02, tz - L / 2)])
        k.quad('canvas', [(tx + sx * 1.1, 0.02, tz - L / 2), (tx + sx * 1.0, 0.02, tz + L / 2 + 0.1), (tx, 1.1, tz + L / 2), (tx, 1.25, tz - L / 2)])
    # a log bench and a split-wood pile
    k.cyl('deadbark', (1.4, 0.22, -1.5), (1.6, 0.22, 1.2), 0.22, seg=10)
    for i in range(8):
        k.cyl('deadbark', (2.4 + (i % 3) * 0.25, 0.1 + (i // 3) * 0.2, 1.8), (2.4 + (i % 3) * 0.25, 0.1 + (i // 3) * 0.2, 2.4), 0.09, seg=6)
    return k


def cabin_dressing(r):
    """Things around the cabin, in cabin space (the cabin's centre at x = z = 0); y = 0 is the ground beside it
    (CABIN.groundY = -0.4, so a height of 0.4 here is the cabin floor). South wall z = 6.16, door at x = 2.55."""
    k = Kit('cabin')
    zs = 6.16
    # porch deck in front of the door, a step down to the ground
    for i in range(12):
        x = 0.6 + i * 0.32
        k.box('planks', (x, 0.33, zs + 0.85), (0.3, 0.05, 1.7), (0, r.uniform(-0.01, 0.01), 0))
    for x in (0.55, 2.5, 4.35):
        k.box('planks', (x, 0.15, zs + 0.85), (0.12, 0.3, 1.7))
    k.box('planks', (2.55, 0.12, zs + 1.95), (1.6, 0.05, 0.45))
    k.box('planks', (2.55, 0.06, zs + 1.95), (1.5, 0.12, 0.08))
    # a small lean-to roof over the door on two posts
    for x in (1.55, 3.55):
        k.box('planks', (x, 1.45, zs + 1.6), (0.12, 2.3, 0.12))
    k.box('planks', (2.55, 2.62, zs + 1.6), (2.3, 0.12, 0.12))
    k.box('shingles', (2.55, 2.95, zs + 0.85), (2.6, 0.05, 1.9), (-0.3, 0, 0))
    # stovepipe through the roof, with a rain cap
    px, pz = 3.95, -5.35
    k.cyl('metal', (px, 3.7, pz), (px, 5.6, pz), 0.075, seg=14)
    k.cyl('metal', (px, 5.75, pz), (px, 5.95, pz), 0.2, 0.02, seg=14)
    k.cyl('metal', (px, 3.75, pz), (px, 3.95, pz), 0.18, 0.09, seg=14)
    for a in range(3):
        aa = a * 2.09
        k.cyl('metal', (px + math.cos(aa) * 0.08, 5.6, pz + math.sin(aa) * 0.08), (px + math.cos(aa) * 0.16, 5.76, pz + math.sin(aa) * 0.16), 0.01, seg=4)
    # a woodpile against the east wall under the eave, on two rails
    xe = 4.66 + 0.3
    for z in (1.0, 4.0):
        k.box('planks', (xe, 0.05, z), (0.5, 0.1, 0.1))
    for row in range(5):
        for i in range(10):
            z = 1.0 + i * 0.32 + (0.16 if row % 2 else 0)
            if z > 4.2:
                continue
            k.cyl('deadbark', (xe - 0.22, 0.2 + row * 0.24, z), (xe + 0.22, 0.2 + row * 0.24, z), 0.12 + r.uniform(-0.02, 0.02), seg=8)
    # a rain barrel at the south-west corner, a chopping block with split wood
    k.cyl('planks', (-4.95, 0, 5.9), (-4.95, 1.0, 5.9), 0.38, 0.33, seg=18)
    for y in (0.15, 0.8):
        k.cyl('rust', (-4.95, y, 5.9), (-4.95, y + 0.05, 5.9), 0.39 - y * 0.05, seg=18)
    k.cyl('deadbark', (-2.2, 0, 8.2), (-2.2, 0.5, 8.2), 0.32, seg=14)
    for i in range(5):
        a = r.uniform(0, 6.28)
        k.box('planks', (-2.2 + math.cos(a) * 0.8, 0.06, 8.2 + math.sin(a) * 0.8), (0.1, 0.12, 0.45), (0, a, 0))
    return k


def cabin_shell(r):
    """The cabin's outside as a log cabin (overhaul), in cabin space like cabin_dressing: y = 0 is the ground beside
    it, the floor is at 0.4, the outer wall faces at x = +-4.66 and z = +-6.16 (js/world/Layout.js CABIN, WINDOWS,
    DOOR). Round logs half sunk into the wall, interleaved so they cross at the corners; gaps framed in boards at the
    windows and the door (the planks you nail sit in those gaps); log gables; a stone foundation into the ground."""
    k = Kit('cabin')
    XO, ZO, R, EAVE, RIDGE = 4.66, 6.16, 0.14, 3.4, 5.3
    STEP = 0.25
    # openings: (wall, a0, a1, y0, y1) with a = x on the north/south walls, z on east/west
    gaps = [('n', -0.88, 0.88, 1.28, 2.72), ('e', -2.68, -0.92, 1.28, 2.72), ('w', 1.22, 2.98, 1.28, 2.72), ('s', 1.93, 3.17, 0.3, 2.55)]

    def runs(wall, y, a0, a1):
        cut = [(g[1], g[2]) for g in gaps if g[0] == wall and g[3] - R * 0.6 < y < g[4] + R * 0.6]
        out, a = [], a0
        for c0, c1 in sorted(cut):
            if c0 > a:
                out.append((a, c0))
            a = max(a, c1)
        if a < a1:
            out.append((a, a1))
        return out

    def log(wall, y, a0, a1):
        jit = r.uniform(-0.012, 0.012)
        rr = R * r.uniform(0.92, 1.06)
        if wall in 'ns':
            z = (ZO if wall == 's' else -ZO) + 0.02 * (1 if wall == 's' else -1)
            k.cyl('logs', (a0, y + jit, z), (a1, y + jit, z), rr, seg=10)
        else:
            x = (XO if wall == 'e' else -XO) + 0.02 * (1 if wall == 'e' else -1)
            k.cyl('logs', (x, y + jit, a0), (x, y + jit, a1), rr, seg=10)

    y = 0.42
    i = 0
    while y < EAVE + 0.01:
        for wall in 'nsew':
            yy = y + (STEP / 2 if wall in 'ns' else 0)
            if yy > EAVE + 0.05:
                continue
            ext = 0.32 + r.uniform(-0.04, 0.06)               # the ends stick out past the corner
            span = (-XO - ext, XO + ext) if wall in 'ns' else (-ZO - ext, ZO + ext)
            for a0, a1 in runs(wall, yy, *span):
                if a1 - a0 > 0.15:
                    log(wall, yy, a0, a1)
        y += STEP
        i += 1
    # gables (the roof ridge runs along z, so the north and south walls rise to a point)
    yy = EAVE + STEP / 2
    while yy < RIDGE - 0.3:
        half = XO * (1 - (yy - EAVE) / (RIDGE - EAVE)) - 0.1
        for wall in 'ns':
            if half > 0.2:
                log(wall, yy, -half, half)
        yy += STEP
    # boards framing each gap
    for wall, a0, a1, y0, y1 in gaps:
        for a in (a0 - 0.06, a1 + 0.06):
            if wall in 'ns':
                z = (ZO + 0.1) * (1 if wall == 's' else -1)
                k.box('planks', (a, (y0 + y1) / 2, z), (0.14, y1 - y0 + 0.3, 0.08))
            else:
                x = (XO + 0.1) * (1 if wall == 'e' else -1)
                k.box('planks', (x, (y0 + y1) / 2, a), (0.08, y1 - y0 + 0.3, 0.14))
        for yb in ((y0 - 0.08) if wall != 's' else None, y1 + 0.08):
            if yb is None:
                continue
            if wall in 'ns':
                k.box('planks', ((a0 + a1) / 2, yb, (ZO + 0.1) * (1 if wall == 's' else -1)), (a1 - a0 + 0.4, 0.14, 0.09))
            else:
                k.box('planks', ((XO + 0.1) * (1 if wall == 'e' else -1), yb, (a0 + a1) / 2), (0.09, 0.14, a1 - a0 + 0.4))
    # stone foundation: two courses of rough stones from below the ground up to the bottom log
    for wall in 'nsew':
        L = XO if wall in 'ns' else ZO
        for course, (yc, h) in enumerate(((-0.12, 0.42), (0.2, 0.3))):
            a = -L - 0.15 + (0.2 if course else 0)
            while a < L + 0.15:
                w = r.uniform(0.32, 0.62)
                c = min(a + w / 2, L + 0.1)
                off = 0.06 + r.uniform(-0.02, 0.03)
                size = (w * 1.05, h * r.uniform(0.85, 1.1), 0.34)
                if wall in 'ns':
                    pos = (c, yc, (ZO + off - 0.05) * (1 if wall == 's' else -1))
                    k.stone('stone', pos, size, r.uniform(-0.1, 0.1), r.uniform(0, 50))
                else:
                    pos = ((XO + off - 0.05) * (1 if wall == 'e' else -1), yc, c)
                    k.stone('stone', pos, (size[2], size[1], size[0]), r.uniform(-0.1, 0.1), r.uniform(0, 50))
                a += w * 0.92
    return k


def build(P):
    C.reset_scene()
    r = C.rng(P.get('seed', 5))
    out = []
    for i, kind in enumerate(['plank', 'tin', 'collapsed']):
        shed(f'shed_{i}', kind, r).build(out)
    shed('shed_old', 'old', r, W=2.6, D=2.1).build(out)
    tower(r).build(out)
    truck(r).build(out)
    lab(P['lab'], r).build(out)
    for i in range(2):
        den(f'den_{i}', r).build(out)
    breach(r).build(out)
    camp(r).build(out)
    cabin_dressing(r).build(out)
    cabin_shell(r).build(out)
    C.export_glb(out, 'places')
    tris = sum(len(o.data.polygons) for o in out) * 2
    return [f'{len(out)} meshes, about {tris} triangles']

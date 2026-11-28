"""The double-barrelled shotgun and the road flare for the first-person view (overhaul; they were code-made boxes).

No parameter file needed. Writes blender/build/shotgun.glb with meshes named <part>__<material> (the game gives each
material its look, like the places do):
  shotgun_body__blued / __wood / __rubber      in "shotgun space" (= the rifle's space: receiver at the origin,
                                               the stock back along +z, the sight line just above y = 0.03)
  shotgun_barrels__blued / __wood / __brass    in barrels space: the hinge at the origin, muzzles at z -0.66
  flare__red / __cap / __label                 the flare tube along -z from the hand
Game space, metres (x right, y up, z toward the viewer). Must match js/player/ViewModel.js (the fallbacks there).
"""
import math

import bmesh
import bpy
from mathutils import Vector

from lib import common as C
from generators.places import Kit


def loft(k, mat, rings, seg=16, cap0=True, cap1=True):
    """Bridge a list of rings: each (z, cx, cy, rx, ry) is an ellipse across x/y at depth z (game space)."""
    b = k.bm(mat)
    loops = []
    for z, cx, cy, rx, ry in rings:
        loop = [b.verts.new(C.G(cx + math.cos(2 * math.pi * i / seg) * rx, cy + math.sin(2 * math.pi * i / seg) * ry, z)) for i in range(seg)]
        loops.append(loop)
    for a, c in zip(loops, loops[1:]):
        for i in range(seg):
            j = (i + 1) % seg
            b.faces.new((a[i], a[j], c[j], c[i]))
    if cap0:
        b.faces.new(list(reversed(loops[0])))
    if cap1:
        b.faces.new(loops[-1])


def ring(k, mat, center, r_out, r_in, depth, seg=18):
    """A short tube (a muzzle) along z."""
    x, y, z = center
    loft(k, mat, [(z, x, y, r_out, r_out), (z - depth, x, y, r_out, r_out)], seg, cap0=False, cap1=False)
    loft(k, mat, [(z - depth, x, y, r_in, r_in), (z, x, y, r_in, r_in)], seg, cap0=False, cap1=False)
    b = k.bm(mat)
    for zz, flip in ((z, False), (z - depth, True)):
        outer = [b.verts.new(C.G(x + math.cos(2 * math.pi * i / seg) * r_out, y + math.sin(2 * math.pi * i / seg) * r_out, zz)) for i in range(seg)]
        inner = [b.verts.new(C.G(x + math.cos(2 * math.pi * i / seg) * r_in, y + math.sin(2 * math.pi * i / seg) * r_in, zz)) for i in range(seg)]
        for i in range(seg):
            j = (i + 1) % seg
            f = (outer[i], outer[j], inner[j], inner[i])
            b.faces.new(tuple(reversed(f)) if flip else f)


def shotgun():
    body = Kit('shotgun_body', bevel=0.0015)
    # receiver: a box with rounded sideplates and a top tang running back to the wrist
    body.box('blued', (0, 0.004, 0.0), (0.046, 0.058, 0.11))
    for sx in (-1, 1):
        loft(body, 'blued', [(0.05, sx * 0.023, 0.0, 0.0035, 0.024), (-0.05, sx * 0.023, 0.002, 0.0035, 0.026)], 12)
    body.box('blued', (0, 0.031, 0.075), (0.014, 0.004, 0.07))                     # tang
    body.box('blued', (0, 0.036, 0.04), (0.012, 0.006, 0.018), (0, 0.4, 0))        # top lever
    # trigger guard: a loop under the receiver, and two triggers
    pts = [(0, -0.03 - 0.022 * math.sin(math.pi * t / 10), 0.005 + 0.07 * t / 10) for t in range(11)]
    for a, c in zip(pts, pts[1:]):
        body.cyl('blued', a, c, 0.0028, seg=6)
    for z in (0.025, 0.04):
        body.cyl('blued', (0, -0.026, z), (0, -0.045, z + 0.006), 0.0025, 0.002, seg=6)
    # stock: lofted from a slim wrist to the butt, dropping away below the eye; a rubber butt pad
    rings = []
    for i in range(11):
        t = i / 10
        z = 0.055 + t * 0.30
        cy = -0.022 - t * 0.15 - t * t * 0.04            # drops away steeply below the eye (aiming looks over it)
        rx = 0.015 + 0.006 * math.sin(t * math.pi * 0.5) + 0.004 * t
        ry = 0.02 + 0.045 * t ** 1.3
        rings.append((z, 0, cy, rx, ry))
    loft(body, 'wood', rings, 20)
    z, _, cy, rx, ry = rings[-1]
    loft(body, 'rubber', [(z - 0.002, 0, cy, rx * 1.02, ry * 1.02), (z + 0.016, 0, cy, rx * 1.0, ry * 0.99)], 20)

    barrels = Kit('shotgun_barrels', bevel=0.0012)
    for x in (-0.0115, 0.0115):
        loft(barrels, 'blued', [(0.0, x, 0.018, 0.0122, 0.0122), (-0.2, x, 0.018, 0.0118, 0.0118), (-0.645, x, 0.018, 0.0112, 0.0112)], 18, cap0=True, cap1=False)
        ring(barrels, 'blued', (x, 0.018, -0.645), 0.0124, 0.0092, 0.016)     # the thicker muzzle, hollow
    barrels.box('blued', (0, 0.032, -0.33), (0.007, 0.004, 0.64))               # rib
    barrels.box('blued', (0, 0.006, -0.33), (0.006, 0.006, 0.6))                # bottom rib
    barrels.cyl('brass', (0, 0.0345, -0.648), (0, 0.0385, -0.648), 0.0022, seg=8)   # bead
    barrels.cyl('blued', (-0.02, -0.006, 0.0), (0.02, -0.006, 0.0), 0.009, seg=14)   # hinge knuckle
    barrels.box('blued', (0, -0.002, -0.03), (0.04, 0.02, 0.06))                # lump under the breech
    # forend: a rounded beavertail under the barrels
    rings = []
    for i in range(9):
        t = i / 8
        rings.append((-0.1 - t * 0.2, 0, -0.004 - 0.003 * math.sin(t * math.pi), 0.022 - 0.004 * t * t, 0.016 + 0.002 * math.sin(t * math.pi)))
    loft(barrels, 'wood', rings, 18)
    return body, barrels


def flare():
    k = Kit('flare', bevel=0.0008)
    loft(k, 'red', [(0.06, 0, 0, 0.014, 0.014), (-0.165, 0, 0, 0.014, 0.014)], 16)
    loft(k, 'label', [(0.0, 0, 0, 0.0143, 0.0143), (-0.07, 0, 0, 0.0143, 0.0143)], 16, cap0=False, cap1=False)
    loft(k, 'cap', [(-0.165, 0, 0, 0.0152, 0.0152), (-0.2, 0, 0, 0.0152, 0.0152)], 16)
    for i in range(10):                                                           # grip ridges on the striker cap
        a = 2 * math.pi * i / 10
        k.box('cap', (math.cos(a) * 0.0152, math.sin(a) * 0.0152, -0.183), (0.003, 0.003, 0.03), (0, 0, a))
    loft(k, 'cap', [(0.06, 0, 0, 0.0145, 0.0145), (0.066, 0, 0, 0.012, 0.012)], 16)   # end plug
    return k


def build(P):
    C.reset_scene()
    out = []
    body, barrels = shotgun()
    body.build(out); barrels.build(out)
    flare().build(out)
    for o in out:
        C.shade_low(o, 35)
    C.export_glb(out, 'shotgun')
    tris = sum(len(o.data.polygons) for o in out) * 2
    return [f'{len(out)} meshes, about {tris} triangles']

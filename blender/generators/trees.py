"""Trees and plants for the crater (visual pass).

Parameters: assets/params/trees.json. Writes:
  blender/build/trees.glb      geometry only (the game gives it bark and foliage textures):
      <species>_<i>_trunk / _leaves        near detail      (species: pine, spruce, fir)
      <species>_<i>_trunk_lod1 / _leaves_lod1   middle distance: fewer, bigger foliage cards
      dead_<i>, snag_0, stump_0, log_0     bare wood
  assets/textures/foliage_c_2k.png, foliage_c_1k.png, foliage_n_1k.png
      a 2 x 2 atlas rendered here from modelled plants: pine sprig, spruce sprig, fern frond, grass clump
  assets/textures/treecards_c_1k.png
      far trees: each conifer variant rendered from the side, in a row of cells

Game space is y up; Blender is z up (the glTF export turns it). Card UVs: u runs from a sprig's base to its tip.
Foliage normals point out from the trunk (and up), so a crown reads round instead of as flat cards.
Vertex colour (COLOR_0) carries ambient occlusion: darker toward the trunk and low in the crown.
"""
import math
import os

import bpy
import numpy as np
from mathutils import Vector, Matrix, noise

from lib import common as C

ROOT = C.ROOT
TEX_OUT = os.path.join(ROOT, 'assets', 'textures')
UP = Vector((0, 0, 1))


# ---------------------------------------------------------------- mesh building
class MeshData:
    def __init__(self):
        self.v, self.f, self.uv, self.n, self.c = [], [], [], [], []

    def vert(self, p, uv=(0, 0), n=None, c=1.0):
        self.v.append(tuple(p)); self.uv.append(uv); self.n.append(tuple(n) if n is not None else None); self.c.append(c)
        return len(self.v) - 1

    def object(self, name):
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.v, [], self.f)
        me.update()
        uvl = me.uv_layers.new(name='UVMap')
        for poly in me.polygons:
            for li in poly.loop_indices:
                vi = me.loops[li].vertex_index
                uvl.data[li].uv = self.uv[vi]
        col = me.color_attributes.new('Color', 'BYTE_COLOR', 'POINT')
        for i, c in enumerate(self.c):
            col.data[i].color = (c, c, c, 1.0)
        me.color_attributes.active_color = col
        if all(n is not None for n in self.n):
            me.normals_split_custom_set_from_vertices(self.n)
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob


def frame(d):
    """Two unit vectors perpendicular to d."""
    d = d.normalized()
    a = UP if abs(d.dot(UP)) < 0.95 else Vector((1, 0, 0))
    s = d.cross(a).normalized()
    return s, d.cross(s).normalized()


def tube(M, pts, radii, sides, uv_scale=0.9, c=1.0, cap=False):
    """A tapered tube through pts (list of Vector) with the given radii; bark UVs in metres."""
    rings = []
    vacc = 0.0
    circ = 2 * math.pi * max(radii[0], 0.02)
    ku = max(1, round(circ / uv_scale))
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)])
        s, t = frame(d)
        if i:
            vacc += (pts[i] - pts[i - 1]).length
        ring = []
        for k in range(sides + 1):
            a = 2 * math.pi * k / sides
            off = s * math.cos(a) + t * math.sin(a)
            ring.append(M.vert(p + off * radii[i], (ku * k / sides, vacc / uv_scale), off, c))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for k in range(sides):
            a, b, cc, d = rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]
            M.f.append((a, b, cc, d))
    if cap:
        top = rings[-1]
        M.f.append(tuple(reversed(top[:-1])))


# ---------------------------------------------------------------- the foliage atlas
def sprig_scene(r):
    """Model the four plants, one per 1 m cell of a 2 x 2 m square (x right, y up in the image)."""
    objs = []

    def twig_with_needles(M, base, d, length, needle_len, needle_w, spacing, splay, droop=0.0):
        n = max(2, int(length / 0.05))
        pts = [base + d * (length * i / n) + Vector((0, 0, -droop * (i / n) ** 2)) for i in range(n + 1)]
        tube(M, pts, [0.004 * (1 - 0.7 * i / n) + 0.001 for i in range(n + 1)], 4, c=0.6)
        s = d.cross(UP).normalized()
        steps = int(length / spacing)
        for i in range(steps):
            t = (i + 0.5 + r.uniform(-0.45, 0.45)) / steps
            p = base + d * (length * t) + Vector((0, 0, -droop * t * t))
            for side in (-1, 1):
                for layer in (0, 1):
                    a = splay * r.uniform(0.55, 1.25)
                    nd = (d * math.cos(a) + s * side * math.sin(a)).normalized()
                    nd += Vector((0, 0, 0.25 * (layer - 0.4) + r.uniform(-0.1, 0.1)))
                    nd.normalize()
                    L = needle_len * (0.6 + 0.4 * math.sin(math.pi * min(1, t * 1.2 + 0.1))) * r.uniform(0.6, 1.25)
                    tip = p + nd * L
                    w = s * side * 0  # flat needle ribbons lie in the twig plane
                    perp = nd.cross(UP).normalized() * needle_w
                    a0 = M.vert(p - perp, (0, 0), UP, 0.9); a1 = M.vert(p + perp, (0, 0), UP, 0.9)
                    a2 = M.vert(tip, (0, 0), UP, 1.0)
                    M.f.append((a0, a1, a2))

    # cell centres
    cells = [Vector((0.5, 1.5, 0)), Vector((1.5, 1.5, 0)), Vector((0.5, 0.5, 0)), Vector((1.5, 0.5, 0))]
    # 0 pine: long needles, sparse side twigs
    M = MeshData()
    base = cells[0] + Vector((-0.45, 0, 0)); d = Vector((1, 0, 0))
    twig_with_needles(M, base, d, 0.88, 0.085, 0.0009, 0.008, 0.7)
    for i in range(5):
        t = 0.15 + i * 0.15
        for side in (-1, 1):
            sd = Vector((0.55, side * 0.85, 0)).normalized()
            twig_with_needles(M, base + d * (0.88 * t), sd, 0.28 * (1 - t * 0.6), 0.07, 0.0009, 0.009, 0.75)
    o = M.object('sprig_pine'); objs.append((o, (0.055, 0.085, 0.04), (0.06, 0.04, 0.025)))
    # 1 spruce/fir: short dense flat needles, many side twigs
    M = MeshData()
    base = cells[1] + Vector((-0.45, 0, 0))
    twig_with_needles(M, base, d, 0.9, 0.04, 0.001, 0.0035, 1.0)
    for i in range(9):
        t = 0.08 + i * 0.1
        for side in (-1, 1):
            sd = Vector((0.6, side * 0.8, 0)).normalized()
            L = 0.36 * (1 - t * 0.75) * r.uniform(0.85, 1.1)
            twig_with_needles(M, base + d * (0.9 * t), sd, L, 0.038, 0.001, 0.0035, 1.0)
            for j in range(1):
                tt = 0.5
                p2 = base + d * (0.9 * t) + sd * (L * tt)
                sd2 = (sd + d * 0.6 + Vector((0, side * 0.3, 0))).normalized()
                twig_with_needles(M, p2, sd2, L * 0.45, 0.034, 0.001, 0.004, 1.0)
    o = M.object('sprig_spruce'); objs.append((o, (0.04, 0.072, 0.045), (0.05, 0.035, 0.022)))
    # 2 fern frond: a rachis with paired leaflets, each with lobes
    M = MeshData()
    base = cells[2] + Vector((-0.45, 0, 0))
    n = 17
    for i in range(n):
        t = (i + 0.5) / n
        p = base + d * (0.9 * t)
        L = 0.22 * math.sin(math.pi * min(1, t * 0.9 + 0.08)) * (1.1 - t * 0.5)
        for side in (-1, 1):
            ld = Vector((0.35, side, 0)).normalized()
            lobes = 6
            prev = None
            for k in range(lobes + 1):
                u = k / lobes
                c = p + ld * (L * u)
                wv = 0.016 * (1 - u * 0.8) * (0.35 + 0.65 * abs(math.sin(u * math.pi * lobes)))
                s = Vector((-ld.y, ld.x, 0)) * wv
                a = M.vert(c - s, (0, 0), UP, 0.8 + 0.2 * u); b = M.vert(c + s, (0, 0), UP, 0.8 + 0.2 * u)
                if prev:
                    M.f.append((prev[0], prev[1], b, a))
                prev = (a, b)
    tube(M, [base + d * (0.9 * i / 8) for i in range(9)], [0.005 * (1 - i / 10) for i in range(9)], 4, c=0.7)
    o = M.object('frond'); objs.append((o, (0.05, 0.085, 0.03), (0.06, 0.07, 0.03)))
    # 3 grass clump: blades from a bottom-centre point, seen from the side (the card stands upright)
    M = MeshData()
    root = cells[3] + Vector((0, -0.48, 0))
    for i in range(70):
        a = r.uniform(-0.35, 0.35)
        h = r.uniform(0.45, 0.92)
        bend = r.uniform(-0.12, 0.12)
        x0 = r.uniform(-0.08, 0.08)
        prev = None
        for k in range(6):
            u = k / 5
            c = root + Vector((x0 + math.sin(a) * h * u + bend * u * u * h, h * u * math.cos(a * 0.5), 0.001 * i))
            wv = 0.006 * (1 - u) + 0.0008
            pa = M.vert(c + Vector((-wv, 0, 0)), (0, 0), UP, 0.55 + 0.45 * u)
            pb = M.vert(c + Vector((wv, 0, 0)), (0, 0), UP, 0.55 + 0.45 * u)
            if prev:
                M.f.append((prev[0], prev[1], pb, pa))
            prev = (pa, pb)
    o = M.object('grass'); objs.append((o, (0.07, 0.08, 0.035), (0.11, 0.09, 0.045)))
    return objs


def emission_material(name, color, var=0.25, use_ao=True, image=None):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    em = nt.nodes.new('ShaderNodeEmission')
    vc = nt.nodes.new('ShaderNodeVertexColor')
    mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs[0].default_value = 1.0
    noi = nt.nodes.new('ShaderNodeTexNoise'); noi.inputs['Scale'].default_value = 40.0
    tint = nt.nodes.new('ShaderNodeMix'); tint.data_type = 'RGBA'; tint.blend_type = 'MULTIPLY'
    tint.inputs[0].default_value = var
    base = (*color, 1.0)
    if image is not None:
        tx = nt.nodes.new('ShaderNodeTexImage'); tx.image = image
        nt.links.new(tx.outputs['Color'], tint.inputs[6])
    else:
        tint.inputs[6].default_value = base
    nt.links.new(noi.outputs['Color'], tint.inputs[7])
    nt.links.new(tint.outputs[2], mul.inputs[6])
    nt.links.new(vc.outputs['Color'], mul.inputs[7])
    last = mul.outputs[2]
    if use_ao:
        ao = nt.nodes.new('ShaderNodeAmbientOcclusion'); ao.inputs['Distance'].default_value = 0.05
        m2 = nt.nodes.new('ShaderNodeMix'); m2.data_type = 'RGBA'; m2.blend_type = 'MULTIPLY'; m2.inputs[0].default_value = 0.6
        nt.links.new(last, m2.inputs[6]); nt.links.new(ao.outputs['AO'], m2.inputs[7]); last = m2.outputs[2]
    nt.links.new(last, em.inputs['Color'])
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    if image is not None:
        mix = nt.nodes.new('ShaderNodeMixShader'); tr = nt.nodes.new('ShaderNodeBsdfTransparent')
        nt.links.new(tx.outputs['Alpha'], mix.inputs[0]); nt.links.new(tr.outputs[0], mix.inputs[1]); nt.links.new(em.outputs[0], mix.inputs[2])
        nt.links.new(mix.outputs[0], out.inputs['Surface'])
    return mat


def normal_material():
    mat = bpy.data.materials.new('normals')
    mat.use_nodes = True
    nt = mat.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial'); em = nt.nodes.new('ShaderNodeEmission')
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    vm = nt.nodes.new('ShaderNodeVectorMath'); vm.operation = 'MULTIPLY_ADD'
    vm.inputs[1].default_value = (0.5, 0.5, 0.5); vm.inputs[2].default_value = (0.5, 0.5, 0.5)
    nt.links.new(geo.outputs['Normal'], vm.inputs[0]); nt.links.new(vm.outputs[0], em.inputs['Color'])
    nt.links.new(em.outputs[0], out.inputs['Surface'])
    return mat


def setup_render(size_x, size_y, samples, raw=False):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = False
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y = size_x, size_y
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.render.filter_size = 0.8
    try:
        sc.view_settings.view_transform = 'Raw' if raw else 'Standard'
    except TypeError:
        sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    sc.world = sc.world or bpy.data.worlds.new('w')
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs['Color'].default_value = (1, 1, 1, 1); bg.inputs['Strength'].default_value = 1.0


def ortho_camera(center, width, height, top=True, dist=10):
    cam_data = bpy.data.cameras.new('cam'); cam_data.type = 'ORTHO'
    cam_data.ortho_scale = max(width, height)
    cam = bpy.data.objects.new('cam', cam_data); bpy.context.scene.collection.objects.link(cam)
    if top:
        cam.location = center + Vector((0, 0, dist)); cam.rotation_euler = (0, 0, 0)
    else:
        cam.location = center + Vector((0, -dist, 0)); cam.rotation_euler = (math.pi / 2, 0, 0)
    cam_data.clip_end = dist * 3
    bpy.context.scene.camera = cam
    return cam


def render_to(path):
    sc = bpy.context.scene
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def bleed(path, out_paths, iterations=12):
    """Spread colour into the transparent pixels (so mipmaps do not darken the cut-out edges) and save resized copies."""
    img = bpy.data.images.load(path)
    a = C.image_pixels(img).copy()
    alpha = a[..., 3].copy()
    rgb = a[..., :3] * (alpha[..., None] > 0.02)
    filled = (alpha > 0.02).astype(np.float32)
    for _ in range(iterations):
        acc = np.zeros_like(rgb); cnt = np.zeros_like(filled)
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            acc += np.roll(np.roll(rgb * filled[..., None], dx, 0), dy, 1)
            cnt += np.roll(np.roll(filled, dx, 0), dy, 1)
        grow = (filled == 0) & (cnt > 0)
        rgb[grow] = acc[grow] / cnt[grow][..., None]
        filled[grow] = 1
    a[..., :3] = rgb
    C.set_image_pixels(img, a)
    for p, size in out_paths:
        if size != img.size[0]:
            img2 = img.copy(); img2.scale(size, size * img.size[1] // img.size[0])
        else:
            img2 = img
        img2.filepath_raw = p; img2.file_format = 'PNG'; img2.save()
    return img


def clear_scene():
    for o in list(bpy.context.scene.collection.objects):
        bpy.data.objects.remove(o, do_unlink=True)


def build_atlas(P, r):
    size, samples = P['atlas']['size'], P['atlas']['samples']
    objs = sprig_scene(r)
    for o, col, wood in objs:
        o.data.materials.append(emission_material(o.name, col))
    ortho_camera(Vector((1, 1, 0)), 2, 2)
    os.makedirs(TEX_OUT, exist_ok=True)
    tmp = os.path.join(C.BUILD_DIR, 'foliage_raw.png')
    setup_render(size, size, samples)
    render_to(tmp)
    color = bleed(tmp, [(os.path.join(TEX_OUT, 'foliage_c_2k.png'), size), (os.path.join(TEX_OUT, 'foliage_c_1k.png'), size // 2)])
    # normals
    bpy.context.view_layer.material_override = normal_material()
    setup_render(size // 2, size // 2, 4, raw=True)
    tmpn = os.path.join(C.BUILD_DIR, 'foliage_nraw.png')
    render_to(tmpn)
    bpy.context.view_layer.material_override = None
    bleed(tmpn, [(os.path.join(TEX_OUT, 'foliage_n_1k.png'), size // 2)], iterations=6)
    clear_scene()
    return color


# ---------------------------------------------------------------- trees
CELL_UV = [(0.0, 0.5), (0.5, 0.5), (0.0, 0.0), (0.5, 0.0)]   # (u0, v0) of each atlas cell; cells are 0.5 x 0.5


def conifer(S, r, lod=0, L1=None):
    H = r.uniform(*S['height'])
    seed = Vector((r.uniform(-99, 99), r.uniform(-99, 99), 0))
    trunk, leaves = MeshData(), MeshData()

    style = S.get('style', 'plain')
    la = r.uniform(0, 2 * math.pi)                     # which way it leans, or which side is bare
    lean = Vector((math.cos(la), math.sin(la), 0)) * (H * 0.07 if style == 'lean' else H * 0.012)

    def axis(z):
        base = Vector((noise.noise(seed + Vector((0, 0, z * 0.08))) * 0.25 * z / H, noise.noise(seed + Vector((5, 0, z * 0.08))) * 0.25 * z / H, z))
        return base + lean * (max(0.0, z) / H) ** 1.6

    def rad(z):
        t = z / H
        flare = 1 + 0.55 * max(0, 1 - z / 1.1) ** 2
        return (S['rBase'] * (1 - t) ** 0.9 + 0.015) * flare
    # trunk
    sides = 10 if lod == 0 else L1['sides']
    step = 0.45 if lod == 0 else 1.6
    zs = [0.0]
    while zs[-1] < H:
        zs.append(min(H, zs[-1] + step * (0.6 if zs[-1] < 2 else 1)))
    pts = [axis(z) + Vector((0, 0, -0.35 if z == 0 else 0)) for z in zs]
    radii = [rad(z) * (1 + (0.18 * math.sin(7 * 0) if z < 1.0 else 0)) for z in zs]
    tube(trunk, pts, radii, sides, c=1.0)
    # dead stubs low on the trunk
    y0 = H * S['crown']
    if lod == 0:
        for _ in range(S['stubs']):
            z = r.uniform(1.6, max(2.0, y0))
            a = r.uniform(0, 2 * math.pi)
            dvec = Vector((math.cos(a), math.sin(a), r.uniform(-0.3, 0.1))).normalized()
            L = r.uniform(0.3, 1.2)
            b = axis(z)
            tube(trunk, [b, b + dvec * L * 0.5, b + dvec * L], [0.035, 0.02, 0.004], 4, c=0.8)
    # whorls of limbs with sprig cards
    cs = S['cardSize'] * (L1['cardScale'] if lod else 1)
    keep = L1['cardKeep'] if lod else 1.0
    cell = S['sprig']
    u0, v0 = CELL_UV[cell]
    top = H * (0.8 if style == 'brokentop' else 0.985)
    z = y0
    crown_r = lambda zz: S['maxLen'] * max(0.0, 1 - (zz - y0) / (top - y0)) ** S['shape'] + 0.35

    def card(p, d, size, roll, ao, cross=False):
        # a sprig card centred on p, its twig along d, slightly bent down along its length
        s, t = frame(d)
        side = (s * math.cos(roll) + t * math.sin(roll))
        if side.z < 0:
            side = -side
        flat = d.cross(side).normalized()
        if flat.z < 0:
            flat = -flat
        a0 = p - d * size * 0.15
        ids = []
        out = (p - axis(p.z)); out.z = 0
        out = out.normalized() if out.length > 1e-4 else Vector((1, 0, 0))
        n = (out * 0.75 + UP * 0.65).normalized()
        for k in range(3):
            u = k / 2
            c = a0 + d * size * u - Vector((0, 0, 0.12 * size * u * u))
            for sg in (-1, 1):
                q = c + side * sg * size * 0.5
                ids.append(leaves.vert(q, (u0 + 0.5 * (0.02 + 0.96 * u), v0 + 0.5 * (0.5 + sg * 0.48)), n, ao))
        leaves.f.append((ids[0], ids[1], ids[3], ids[2]))
        leaves.f.append((ids[2], ids[3], ids[5], ids[4]))
        if cross:
            # a second, narrower card across the first: a sprig has depth from every side (overhaul: the old
            # single cards read as flat paper sheets up close)
            ids = []
            for k in range(3):
                u = k / 2
                c = a0 + d * size * u - Vector((0, 0, 0.12 * size * u * u))
                for sg in (-1, 1):
                    q = c + flat * sg * size * 0.34
                    ids.append(leaves.vert(q, (u0 + 0.5 * (0.02 + 0.96 * u), v0 + 0.5 * (0.5 + sg * 0.48)), n, ao * 0.9))
            leaves.f.append((ids[0], ids[1], ids[3], ids[2]))
            leaves.f.append((ids[2], ids[3], ids[5], ids[4]))

    while z < top - 0.4:
        t = (z - y0) / (top - y0)
        n = r.randint(*S['perWhorl'])
        a0 = r.uniform(0, 2 * math.pi)
        for k in range(n):
            a = a0 + 2 * math.pi * k / n + r.uniform(-0.3, 0.3)
            if lod and k % 2:
                r.random(); r.random(); r.random()
                continue          # the middle-distance tree keeps every other limb, with bigger cards
            L = crown_r(z) * r.uniform(0.75, 1.15)
            if style == 'onesided' and math.cos(a - la) > 0.2:
                L *= 0.4                                   # the bare, shaded side
            dh = Vector((math.cos(a), math.sin(a), 0))
            b = axis(z) + dh * rad(z) * 0.6
            droop = S['droop'] * r.uniform(0.6, 1.4)
            lift = S['lift'] + 0.25 * (1 - t) * 0
            limb = [b + dh * (L * i / 4) + Vector((0, 0, (lift - droop * (i / 4)) * L * (i / 4))) for i in range(5)]
            if lod == 0:
                tube(trunk, limb, [0.05 * L ** 0.5, 0.035 * L ** 0.5, 0.02, 0.012, 0.004], 4, c=0.7)
            # cards along the limb
            cnt = max(1, int(L * S['cardsPerM']))
            for i in range(cnt):
                if r.random() > keep and i < cnt - 1:
                    continue
                u = 0.25 + 0.75 * (i + 0.5) / cnt
                seg = min(3, int(u * 4)); f = u * 4 - seg
                p = limb[seg].lerp(limb[seg + 1], f)
                dd = (limb[seg + 1] - limb[seg]).normalized()
                sideways = r.choice((-1, 1)) * r.uniform(0.3, 0.8)
                dd = (dd + Vector((-dd.y, dd.x, 0)) * sideways).normalized()
                ao = 0.35 + 0.65 * min(1, u * 1.1) * (0.55 + 0.45 * t)
                card(p, dd, cs * r.uniform(0.8, 1.15) * (0.75 + 0.25 * min(1, L / 2)), r.uniform(-0.9, 0.9), ao, cross=(lod == 0))
            # tip card along the limb
            card(limb[4], (limb[4] - limb[3]).normalized(), cs, r.uniform(-0.3, 0.3), 1.0, cross=(lod == 0))
        z += S['step'] * r.uniform(0.8, 1.2)
    if style == 'brokentop':
        b = axis(top)
        tube(trunk, [b, b + Vector((0.15, 0.05, 1.1)), b + Vector((0.05, 0.2, 1.9))], [rad(top), rad(top) * 0.6, 0.01], 5, c=0.6)
    # leader: upright cards at the top
    for k in range(0 if style == 'brokentop' else (3 if lod == 0 else 2)):
        a = k * math.pi / 3 + r.random()
        b = axis(top - 1.3)
        d = Vector((0.1 * math.cos(a), 0.1 * math.sin(a), 1)).normalized()
        s = Vector((math.cos(a + math.pi / 2), math.sin(a + math.pi / 2), 0))
        ids = []
        for kk in range(3):
            u = kk / 2
            c = b + d * 1.6 * u
            for sg in (-1, 1):
                ids.append(leaves.vert(c + s * sg * 0.35 * (1 - 0.7 * u), (u0 + 0.5 * (0.02 + 0.96 * u), v0 + 0.5 * (0.5 + sg * 0.48)), UP, 1.0))
        leaves.f.append((ids[0], ids[1], ids[3], ids[2])); leaves.f.append((ids[2], ids[3], ids[5], ids[4]))
    return trunk, leaves, H


def dead_tree(r, H, broken=False):
    M = MeshData()
    th = H * (0.55 if broken else 1.0)
    seed = r.uniform(0, 50)
    pts, radii = [], []
    n = 8
    for i in range(n + 1):
        z = th * i / n
        pts.append(Vector((math.sin(z * 0.5 + seed) * 0.15, math.cos(z * 0.4 + seed) * 0.12, z - (0.3 if i == 0 else 0))))
        radii.append(0.3 * (1 - 0.85 * i / n) * (1 + 0.5 * max(0, 1 - z / 1.0) ** 2) + (0.06 if broken and i == n else 0.01))
    tube(M, pts, radii, 7, c=1.0, cap=broken)

    def branch(b, d, L, rr, depth):
        k = 3 if depth == 0 else 2
        bp = [b + d * (L * i / k) + Vector((0, 0, -0.08 * L * (i / k) ** 2)) for i in range(k + 1)]
        tube(M, bp, [rr * (1 - 0.8 * i / k) + 0.003 for i in range(k + 1)], 5 if depth == 0 else 3, c=0.85)
        if depth < 1 or (depth < 2 and r.random() < 0.3):
            for _ in range(3 if depth == 0 else 2):
                t = r.uniform(0.35, 0.9)
                d2 = (d + Vector((r.uniform(-0.8, 0.8), r.uniform(-0.8, 0.8), r.uniform(0.0, 0.6)))).normalized()
                branch(bp[0].lerp(bp[-1], t), d2, L * r.uniform(0.35, 0.6), rr * 0.5, depth + 1)
    for k in range(4 if broken else 7):
        z = th * (0.35 + 0.6 * k / (4 if broken else 7))
        a = r.uniform(0, 2 * math.pi)
        d = Vector((math.cos(a), math.sin(a), r.uniform(0.4, 1.3))).normalized()
        i = min(n, int(z / th * n))
        branch(pts[i], d, H * 0.25 * (1 - z / th * 0.6) * r.uniform(0.6, 1.2), 0.07 * (1 - z / th * 0.5), 0)
    return M


def stump(r):
    M = MeshData()
    pts = [Vector((0, 0, -0.3)), Vector((0, 0, 0.15)), Vector((0, 0, 0.5)), Vector((0, 0, 0.75))]
    tube(M, pts, [0.62, 0.42, 0.34, 0.33], 12, c=1.0, cap=True)
    for k in range(5):
        a = k * 2 * math.pi / 5 + r.uniform(-0.3, 0.3)
        d = Vector((math.cos(a), math.sin(a), -0.35)).normalized()
        b = Vector((0, 0, 0.25))
        tube(M, [b, b + d * 0.6, b + d * 1.2], [0.16, 0.09, 0.02], 5, c=0.8)
    return M


def log(r):
    M = MeshData()
    L = 6.0
    pts = [Vector((L * (i / 10 - 0.5), 0, math.sin(i * 0.7) * 0.03)) for i in range(11)]
    tube(M, pts, [0.36 - 0.06 * i / 10 for i in range(11)], 12, c=1.0, cap=True)
    for k in range(5):
        x = r.uniform(-L * 0.4, L * 0.4)
        a = r.uniform(0, 2 * math.pi)
        d = Vector((r.uniform(-0.3, 0.3), math.cos(a), math.sin(a))).normalized()
        b = Vector((x, 0, 0))
        tube(M, [b, b + d * 0.45, b + d * 0.8], [0.07, 0.04, 0.008], 5, c=0.8)
    return M


STYLES = ['plain', 'lean', 'onesided', 'brokentop', 'plain', 'lean']


def variant(S, r, i):
    """Each variant of a species gets its own proportions and a character, so no two read alike (overhaul)."""
    V = dict(S)
    f = r.uniform(0.85, 1.15)
    V['height'] = [h * f for h in S['height']]
    V['maxLen'] = S['maxLen'] * r.uniform(0.8, 1.2)
    V['droop'] = S['droop'] * r.uniform(0.7, 1.35)
    V['shape'] = S['shape'] * r.uniform(0.85, 1.2)
    V['crown'] = min(0.6, max(0.04, S['crown'] + r.uniform(-0.05, 0.1)))
    V['step'] = S['step'] * r.uniform(0.85, 1.2)
    V['style'] = STYLES[i % len(STYLES)]
    return V


def bush(r, B):
    """A low juniper: a few woody stems and a dome of short spruce sprigs (ground cover you brush through)."""
    stems, leaves = MeshData(), MeshData()
    u0, v0 = CELL_UV[1]
    R = r.uniform(*B['radius']); Hh = r.uniform(*B['height'])
    for k in range(r.randint(5, 8)):
        a = r.uniform(0, 2 * math.pi)
        d = Vector((math.cos(a) * r.uniform(0.5, 1.0), math.sin(a) * r.uniform(0.5, 1.0), r.uniform(0.6, 1.2))).normalized()
        L = r.uniform(0.6, 1.0) * max(R, Hh)
        pts = [d * (L * i / 3) + Vector((0, 0, -0.08)) for i in range(4)]
        tube(stems, pts, [0.035, 0.025, 0.012, 0.003], 4, c=0.5)
    n = int(B['sprigs'] * R)
    for k in range(n):
        # a point on a squashed dome, the sprig pointing outward and a little up
        a = r.uniform(0, 2 * math.pi); el = math.asin(r.uniform(0.0, 0.98))
        out = Vector((math.cos(a) * math.cos(el), math.sin(a) * math.cos(el), math.sin(el)))
        p = Vector((out.x * R, out.y * R, out.z * Hh)) * r.uniform(0.55, 1.0)
        d = (out + Vector((r.uniform(-0.4, 0.4), r.uniform(-0.4, 0.4), 0.25))).normalized()
        size = r.uniform(0.32, 0.5)
        s_, t_ = frame(d)
        for side in (s_, t_):
            ids = []
            for kk in range(3):
                u = kk / 2
                c = p - d * size * 0.3 + d * size * u
                for sg in (-1, 1):
                    ids.append(leaves.vert(c + side * sg * size * 0.4, (u0 + 0.5 * (0.02 + 0.96 * u), v0 + 0.5 * (0.5 + sg * 0.48)),
                                           (out * 0.8 + UP * 0.5).normalized(), 0.45 + 0.55 * (p.z / Hh)))
            leaves.f.append((ids[0], ids[1], ids[3], ids[2])); leaves.f.append((ids[2], ids[3], ids[5], ids[4]))
    return stems, leaves


def build_cards(P, items, color_img):
    """Render each conifer from the side into a row of cells (far trees)."""
    cw, ch = P['far']['cellW'], P['far']['cellH']
    n = len(items)
    leaf_mat = emission_material('farleaf', (1, 1, 1), var=0.0, use_ao=True, image=color_img)
    bark_mat = emission_material('farbark', (0.06, 0.045, 0.035), var=0.2, use_ao=True)
    hmax = max(h for _, _, h in items) * 1.04
    for i, (tr, lv, h) in enumerate(items):
        tr.data.materials.append(bark_mat); lv.data.materials.append(leaf_mat)
        x = (i + 0.5) * (hmax * cw / ch)
        tr.location.x = lv.location.x = x
    width = n * hmax * cw / ch
    cam = ortho_camera(Vector((width / 2, 0, hmax / 2)), width, hmax, top=False, dist=40)
    cam.data.ortho_scale = width
    cam.data.shift_y = 0
    setup_render(cw * n, ch, P['atlas']['samples'])
    bpy.context.scene.render.resolution_y = ch
    # ortho_scale covers the wider side; make the picture exactly n cells wide and one cell tall
    tmp = os.path.join(C.BUILD_DIR, 'treecards_raw.png')
    render_to(tmp)
    img = bleed(tmp, [(os.path.join(TEX_OUT, 'treecards_c_1k.png'), cw * n)])
    return {'cells': n, 'heights': [h for _, _, h in items], 'cardHeight': hmax, 'cellW': cw, 'cellH': ch}


def build(P):
    C.reset_scene()
    r = C.rng(P['seed'])
    color_img = build_atlas(P, r)
    report = ['foliage atlas rendered']
    out, card_src = [], []
    L1 = P['lod1']
    for sp, S in P['species'].items():
        for i in range(S['variants']):
            V = variant(S, r, i)
            state = r.getstate()
            tr, lv, H = conifer(V, r, 0, L1)
            r.setstate(state)
            tr1, lv1, _ = conifer(V, r, 1, L1)
            o_tr, o_lv = tr.object(f'{sp}_{i}_trunk'), lv.object(f'{sp}_{i}_leaves')
            o_tr1, o_lv1 = tr1.object(f'{sp}_{i}_trunk_lod1'), lv1.object(f'{sp}_{i}_leaves_lod1')
            out += [o_tr, o_lv, o_tr1, o_lv1]
            card_src.append((o_tr, o_lv, H))
            report.append(f"{sp}_{i} ({V['style']}): {H:.1f} m, {len(lv.f) * 2} foliage tris, lod1 {len(lv1.f) * 2}")
    B = P.get('bush', {'variants': 0})
    for i in range(B['variants']):
        st, lv = bush(r, B)
        out += [st.object(f'bush_{i}_stems'), lv.object(f'bush_{i}_leaves')]
        report.append(f'bush_{i}: {len(lv.f) * 2} foliage tris')
    D = P['dead']
    for i in range(D['variants']):
        out.append(dead_tree(r, r.uniform(*D['height'])).object(f'dead_{i}'))
    out.append(dead_tree(r, 11, broken=True).object('snag_0'))
    out.append(stump(r).object('stump_0'))
    out.append(log(r).object('log_0'))
    # far cards from copies of the near trees (the originals export untouched)
    for o in out:
        o.hide_render = True
    copies = []
    for tr, lv, h in card_src:
        a, b = tr.copy(), lv.copy()
        a.data = tr.data.copy(); b.data = lv.data.copy()
        a.hide_render = b.hide_render = False
        bpy.context.scene.collection.objects.link(a); bpy.context.scene.collection.objects.link(b)
        copies.append((a, b, h))
    info = build_cards(P, copies, color_img)
    for a, b, _ in copies:
        bpy.data.objects.remove(a, do_unlink=True); bpy.data.objects.remove(b, do_unlink=True)
    for o in out:
        o.data.materials.clear()
    export(out)
    with open(os.path.join(TEX_OUT, 'treecards.json'), 'w') as f:
        import json
        json.dump(info, f)
    report.append(f"far cards: {info['cells']} cells, card height {info['cardHeight']:.1f} m")
    return report


def export(objs):
    os.makedirs(C.BUILD_DIR, exist_ok=True)
    C.select_only(*objs)
    kw = dict(filepath=os.path.join(C.BUILD_DIR, 'trees.glb'), export_format='GLB', use_selection=True,
              export_apply=True, export_yup=True, export_texcoords=True, export_normals=True,
              export_materials='NONE', export_cameras=False, export_lights=False, export_animations=False)
    try:
        bpy.ops.export_scene.gltf(export_vertex_color='ACTIVE', **kw)
    except TypeError:
        bpy.ops.export_scene.gltf(export_colors=True, **kw)

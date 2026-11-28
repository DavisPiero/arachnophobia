"""Bake the CC0 texture sets the game loads at run time (the crater's ground, bark, roofs) into small web files.

    Blender -b --factory-startup -P blender/tools/bake_textures.py -- [keys...]

Reads blender/textures/<Set>/ (fetched by `node tools/fetch-textures.mjs`) and writes assets/textures/:
    <key>_c_2k.jpg / <key>_c_1k.jpg   colour (sRGB); PNG with alpha for cut-out sets (the fence)
    <key>_n_1k.jpg                    normal map (OpenGL convention)
    <key>_m_1k.jpg                    R roughness, G ambient occlusion, B height
Every set is made seamless already by ambientCG, so the files tile. Only these baked files are committed.
"""
import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SRC = os.path.join(ROOT, 'blender', 'textures')
OUT = os.path.join(ROOT, 'assets', 'textures')

# key -> (ambientCG set, also make a 2K colour/normal for ultra?)
SETS = {
    'litter': ('Ground042', True), 'moss': ('Ground037', True), 'grass': ('Grass004', True),
    'mud': ('Ground036', True), 'dirt': ('Ground106', True), 'rock': ('Rock030', True),
    'gravel': ('Gravel040', True), 'leaves': ('ScatteredLeaves009', True),
    'mossrock': ('Rock063', False), 'bark': ('Bark014', True), 'deadbark': ('Bark012', False),
    'shingles': ('WoodSiding013', False), 'siding': ('WoodSiding008', False), 'fence': ('Fence007A', False),
    'planks': ('Planks037A', False), 'tin': ('CorrugatedSteel005', False), 'concrete': ('Concrete042A', False),
    'rust': ('Rust009', False), 'paint': ('PaintedMetal006', False),
}


def find(set_id, kind):
    d = os.path.join(SRC, set_id)
    for f in sorted(os.listdir(d)):
        if f.endswith(f'_{kind}.jpg') or f.endswith(f'_{kind}.png'):
            return os.path.join(d, f)
    return None


def load(path, size, srgb):
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    if img.size[0] != size:
        img.scale(size, size)
    a = np.empty(size * size * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    return a.reshape(size, size, 4)


def save(arr, path, alpha=False):
    h, w = arr.shape[:2]
    img = bpy.data.images.new('out', w, h, alpha=alpha, float_buffer=False)
    img.colorspace_settings.name = 'Non-Color'   # values are written as they are (colour data is already sRGB-encoded)
    img.pixels.foreach_set(arr.astype(np.float32).ravel())
    scene = bpy.context.scene
    s = scene.render.image_settings
    s.file_format = 'PNG' if alpha else 'JPEG'
    s.color_mode = 'RGBA' if alpha else 'RGB'
    s.quality = 80 if '_c_' in os.path.basename(path) else 74
    s.color_management = 'OVERRIDE'
    s.view_settings.view_transform = 'Standard'
    s.display_settings.display_device = 'sRGB'
    img.save_render(path, scene=scene)
    bpy.data.images.remove(img)


def raw(path, size):
    """Pixels exactly as stored in the file (no colour conversion)."""
    return load(path, size, srgb=False)


def bake(key, set_id, big):
    sizes = [2048, 1024] if big else [1024]
    if key == 'fence':
        sizes = [512]
    col_p, nrm_p = find(set_id, 'Color'), find(set_id, 'NormalGL')
    opa_p = find(set_id, 'Opacity')
    for size in sizes:
        tag = {2048: '2k', 1024: '1k', 512: '1k'}[size]
        c = raw(col_p, size)
        if opa_p:
            c[..., 3] = raw(opa_p, size)[..., 0]
            save(c, os.path.join(OUT, f'{key}_c_{tag}.png'), alpha=True)
        else:
            c[..., 3] = 1
            save(c, os.path.join(OUT, f'{key}_c_{tag}.jpg'))
        if nrm_p and size <= 1024:   # normals stay 1K on every level (2K ones doubled the download for little)
            n = raw(nrm_p, size); n[..., 3] = 1
            save(n, os.path.join(OUT, f'{key}_n_{tag}.jpg'))
    m = np.ones((1024, 1024, 4), dtype=np.float32)
    rp, ap, hp = find(set_id, 'Roughness'), find(set_id, 'AmbientOcclusion'), find(set_id, 'Displacement')
    m[..., 0] = raw(rp, 1024)[..., 0] if rp else 0.8
    m[..., 1] = raw(ap, 1024)[..., 0] if ap else 1.0
    m[..., 2] = raw(hp, 1024)[..., 0] if hp else 0.5
    save(m, os.path.join(OUT, f'{key}_m_1k.jpg'))


argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
os.makedirs(OUT, exist_ok=True)
for key, (set_id, big) in SETS.items():
    if argv and key not in argv:
        continue
    bake(key, set_id, big)
    print(f'[textures] {key} <- {set_id}')

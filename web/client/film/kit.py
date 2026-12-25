"""3D buyumlar uchun umumiy asbob: materiallar, shakllar, render. objects.py va line.py ishlatadi (bpy==4.5.9, tex/ — textures.py)."""
import bpy, math, os
from mathutils import Vector
HERE = os.path.abspath('.').replace('\\', '/')
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene; col = S.collection
rad = math.radians

def nodes(name):
    m = bpy.data.materials.new(name); m.use_nodes = True; n = m.node_tree
    return m, n, n.nodes['Principled BSDF']
def plain(name, c, rough=0.4, metal=0, coat=0, emit=0, sheen=0):
    m, nt, b = nodes(name); b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat; b.inputs['Coat Roughness'].default_value = 0.06
    if emit: b.inputs['Emission Color'].default_value = (*c, 1); b.inputs['Emission Strength'].default_value = emit
    return m
def wood(name, asset, scale=1.0, rot=(0, 0, 0), tint=(1, 1, 1), sat=1.0, val=1.0, coat=0.35):
    m, nt, b = nodes(name); L = nt.links.new
    tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (scale,) * 3; mp.inputs['Rotation'].default_value = rot
    L(tc.outputs['Object'], mp.inputs[0])
    def im(k, data):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(f'{HERE}/tex/{asset}_{k}.jpg', check_existing=True); t.projection = 'BOX'; t.projection_blend = 0.2
        if data: t.image.colorspace_settings.name = 'Non-Color'
        L(mp.outputs[0], t.inputs[0]); return t
    d, r = im('diff', False), im('rough', True)
    hs = nt.nodes.new('ShaderNodeHueSaturation'); hs.inputs['Saturation'].default_value = sat; hs.inputs['Value'].default_value = val; L(d.outputs[0], hs.inputs['Color'])
    mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1; mx.inputs[7].default_value = (*tint, 1)
    L(hs.outputs[0], mx.inputs[6]); L(mx.outputs[2], b.inputs['Base Color'])
    mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs[3].default_value, mr.inputs[4].default_value = 0.3, 0.6; L(r.outputs[0], mr.inputs[0]); L(mr.outputs[0], b.inputs['Roughness'])
    b.inputs['Coat Weight'].default_value = coat; b.inputs['Coat Roughness'].default_value = 0.12
    return m
WAL = dict(asset='walnut_veneer', tint=(1.0, 0.80, 0.66), sat=1.1)
walnut = wood('walnut', scale=0.7, val=1.25, **WAL); walnutH = wood('walnutH', scale=0.7, val=1.25, rot=(0, rad(90), 0), **WAL); walnutD = wood('walnutD', scale=0.7, val=0.7, **WAL)
oak = wood('oak', 'oak_veneer_01', 0.8, sat=0.95, val=1.35); oakH = wood('oakH', 'oak_veneer_01', 0.8, (0, rad(90), 0), sat=0.95, val=1.35)
red = plain('red', (0.56, 0.006, 0.008), 0.2, coat=1)
brass = plain('brass', (0.90, 0.62, 0.28), 0.2, 1)
steel = plain('steel', (0.72, 0.74, 0.76), 0.22, 1)
cream = plain('cream', (0.86, 0.78, 0.66), 0.45, coat=0.4)
paper = plain('paper', (0.90, 0.87, 0.80), 0.7)
dark = plain('dark', (0.016, 0.02, 0.022), 0.35, coat=0.5)
teal = plain('teal', (0.012, 0.20, 0.175), 0.22, coat=1)
card = plain('card', (0.55, 0.36, 0.20), 0.75); tape = plain('tape', (0.50, 0.012, 0.012), 0.3, coat=0.6)
def glassy(name, c=(1, 1, 1), rough=0.02):
    m, nt, b = nodes(name); b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Transmission Weight'].default_value = 1; b.inputs['IOR'].default_value = 1.3; return m
glass = glassy('glass')

def link(o, par=None, at=(0, 0, 0), rot=(0, 0, 0)):
    col.objects.link(o) if o.name not in col.objects else None
    o.parent = par; o.location = at; o.rotation_euler = [rad(a) for a in rot]; return o
def soft(o, w=0.02, seg=4):
    m = o.modifiers.new('bv', 'BEVEL'); m.width = w; m.segments = seg; m.limit_method = 'ANGLE'; m.angle_limit = rad(40); m.harden_normals = True
    for p in o.data.polygons: p.use_smooth = True
    return o
def grp(par=None, at=(0, 0, 0), rot=(0, 0, 0)):
    return link(bpy.data.objects.new('g', None), par, at, rot)
def me(name, v, f, mat):
    d = bpy.data.meshes.new(name); d.from_pydata(v, [], f); d.update(); d.materials.append(mat); return bpy.data.objects.new(name, d)
def box(w, d, h, mat, at=(0, 0, 0), par=None, rot=(0, 0, 0), bv=0.02):
    x, y, z = w / 2, d / 2, h / 2
    o = me('b', [(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)], [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], mat)
    link(o, par, at, rot); return soft(o, min(bv, min(w, d, h) * 0.45)) if bv else o
def ext(pts, depth, mat, at=(0, 0, 0), par=None, rot=(0, 0, 0), bv=0.02):
    """XZ tekisligidagi konturni Y bo'ylab qalinlashtiradi"""
    n = len(pts); a = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
    if a < 0: pts = pts[::-1]
    v = [(x, -depth / 2, z) for x, z in pts] + [(x, depth / 2, z) for x, z in pts]
    f = [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i + n, (i + 1) % n + n, (i + 1) % n, i) for i in range(n)]
    o = link(me('x', v, f, mat), par, at, rot); return soft(o, bv, 3) if bv else o
def lathe(prof, mat, at=(0, 0, 0), par=None, rot=(0, 0, 0), n=96, bv=0):
    """(radius, z) profilini Z atrofida aylantiradi"""
    v, f, k = [], [], len(prof)
    for i in range(n):
        a = math.tau * i / n; v += [(r * math.cos(a), r * math.sin(a), z) for r, z in prof]
    for i in range(n):
        j = (i + 1) % n
        f += [(i * k + q, j * k + q, j * k + q + 1, i * k + q + 1) for q in range(k - 1)]
    o = link(me('l', v, f, mat), par, at, rot); m = o.modifiers.new('w', 'WELD'); m.merge_threshold = 1e-5
    for p in o.data.polygons: p.use_smooth = True
    if bv: soft(o, bv, 3)
    else: e = o.modifiers.new('e', 'EDGE_SPLIT'); e.split_angle = rad(42)
    return o
def cyl(r, h, mat, at=(0, 0, 0), par=None, rot=(0, 0, 0), bv=0.015, n=72):
    b = min(bv, r * 0.45, h * 0.45); c = [(b * (1 - math.cos(t)), b * (1 - math.sin(t))) for t in [rad(90 * i / 4) for i in range(5)]]
    pr = [(0, -h / 2)] + [(r - x, -h / 2 + y) for y, x in [(q[1], q[0]) for q in c][::-1]][::-1]
    arc = [(r - b + b * math.sin(rad(18 * i)), -h / 2 + b - b * math.cos(rad(18 * i))) for i in range(6)]
    return lathe([(0, -h / 2)] + arc + [(q, -z) for q, z in arc[::-1]] + [(0, h / 2)], mat, at, par, rot, n)
def ball(r, mat, at=(0, 0, 0), par=None, scale=(1, 1, 1)):
    o = lathe([(r * math.sin(rad(6 * i)), -r * math.cos(rad(6 * i))) for i in range(31)], mat, at, par); o.scale = scale; return o
def torus(R, r, mat, at=(0, 0, 0), par=None, rot=(0, 0, 0), n=96):
    return lathe([(R + r * math.cos(rad(15 * i)), r * math.sin(rad(15 * i))) for i in range(25)], mat, at, par, rot, n)
def wire(pts, r, mat, par=None, at=(0, 0, 0), rot=(0, 0, 0), closed=False, smooth=True):
    c = bpy.data.curves.new('c', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = r; c.bevel_resolution = 6; c.resolution_u = 16; c.use_fill_caps = True
    s = c.splines.new('NURBS' if smooth else 'POLY'); s.points.add(len(pts) - 1)
    for p, q in zip(s.points, pts): p.co = (*q, 1)
    s.use_cyclic_u = closed
    if smooth: s.use_endpoint_u = True; s.order_u = 3
    c.materials.append(mat); return link(bpy.data.objects.new('w', c), par, at, rot)
def circ(r, a0=0, a1=360, n=48, cx=0, cz=0): return [(cx + r * math.cos(rad(a0 + (a1 - a0) * i / n)), cz + r * math.sin(rad(a0 + (a1 - a0) * i / n))) for i in range(n + (0 if a1 - a0 == 360 else 1))]
def rrect(w, h, r, n=8): return [p for cx, cz, a in ((w / 2 - r, h / 2 - r, 0), (r - w / 2, h / 2 - r, 90), (r - w / 2, r - h / 2, 180), (w / 2 - r, r - h / 2, 270)) for p in circ(r, a, a + 90, n, cx, cz)]
def tick(s, mat, at, par=None, rot=(0, 0, 0), d=0.06, w=0.13):
    t = w / 2 ** .5
    p = [(-0.42, 0.02), (-0.42 + t, 0.02 + t), (-0.12, -0.28 + 2 * t), (0.42 - t, 0.26 + 2 * t - 0.0), (0.42, 0.26 + t), (-0.12, -0.28)]
    return ext([(x * s, z * s) for x, z in p], d, mat, at, par, rot, 0.018)
def area(at, to, size, power, color=(1, 1, 1), sy=None):
    l = bpy.data.lights.new('a', 'AREA'); l.energy = power; l.color = color; l.size = size
    if sy: l.shape = 'RECTANGLE'; l.size_y = sy
    o = bpy.data.objects.new('a', l); col.objects.link(o); o.location = at; o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler(); return o
def setup(spp, w, h, alpha, exposure=0.0, look='AgX - Medium High Contrast', bounces=7):
    p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
    for d in p.devices: d.use = d.type == 'OPTIX'
    S.render.engine = 'CYCLES'; c = S.cycles; c.device = 'GPU'; c.samples = spp; c.use_adaptive_sampling = True; c.adaptive_threshold = 0.02; c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.denoising_use_gpu = True
    c.max_bounces = bounces; c.sample_clamp_indirect = 6; c.caustics_reflective = c.caustics_refractive = False; c.seed = 3
    S.render.resolution_x, S.render.resolution_y = w, h; S.render.film_transparent = alpha; S.render.use_persistent_data = True
    S.view_settings.view_transform = 'AgX'; S.view_settings.look = look; S.view_settings.exposure = exposure
    S.render.image_settings.file_format = 'PNG'; S.render.image_settings.color_mode = 'RGBA' if alpha else 'RGB'

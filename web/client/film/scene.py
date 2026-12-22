"""
Kirish sahifasidagi shkaf sahnasi — kadrlar shu yerdan chiziladi (serverda emas, qo'lda, videokartali kompyuterda).
  1) vaqtinchalik papkada: py -3.11 -m venv v; pip install bpy==4.5.9 --extra-index-url https://download.blender.org/pypi/
  2) python textures.py                        — Poly Haven (CC0) teksturalari va buyumlari: tex/, mod/
  3) word.json'ni yoniga qo'ying (logo yozuvining konturi); python scene.py wide 0-140 fw 64; python scene.py phone 0-140 fp 72   (RTX 3050: ~50 daqiqa); so'ng ikkalasini 150-181 bilan (xato parol)
     python scene.py skin 60 sk 64 200     — telefon formasining yog'ochi va tortmasi (assets/login-wood.webp, login-drawer.webp shundan qirqilgan)
  4) python pack.py fp ../src/assets/login-phone.film 780 62; python pack.py fw ../src/assets/login-wide.film 0 70
Sinov: python scene.py wide 0,44,60,74 t 40 40    (MODE KADRLAR PAPKA NAMUNA FOIZ)
Forma shu kadrdagi bo'lim ustiga tushadi: kamera yoki shkaf o'lchami o'zgarsa, KADRDA qatoridagi sonlar bilan index.css `.lg-form` ham.
A/B/C kadrlari components/film.js'dagi BUILT/LIT/END bilan bir xil bo'lishi shart.
"""
import bpy, sys, math, os, random, json
from mathutils import Vector
mode, fr, out = sys.argv[1:4]; spp = int(sys.argv[4]) if len(sys.argv) > 4 else 96; pct = int(sys.argv[5]) if len(sys.argv) > 5 else 100
HERE = os.path.abspath('.').replace('\\', '/')
A, B, C = 44, 60, 140           # yig'ildi | chiroq to'liq, eshik qiya | ichkarida (B..C sekundiga 48 kadr, qolgani 24)
N0, NN = 150, 32                # xato parol: 32 kadr, 60-kadr holatidan boshlanib 44-kadr holatida tugaydi
skin = mode == 'skin'; wide = mode == 'wide' or skin   # phone: shkafning yuqorisi, pastini (forma) sahifaning o'zi davom ettiradi
W, H, D, T = (1.95, 2.35, 0.58, 0.028) if wide else (1.45, 1.54, 0.58, 0.028)
BASE, SPLIT, AJAR = 0.52, 0.36 if wide else 0.27, 0.46
ROWS, FW = (4, 1.60) if wide else (2, 0)               # javon qatorlari | forma bo'limining eni
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene; col = S.collection
random.seed(4)

# ---------- materiallar
def nodes(name):
    m = bpy.data.materials.new(name); m.use_nodes = True; n = m.node_tree
    return m, n, n.nodes['Principled BSDF']
def img(nt, path, data=False, proj='FLAT'):
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(path, check_existing=True); t.projection = proj; t.projection_blend = 0.15
    if data: t.image.colorspace_settings.name = 'Non-Color'
    return t
def tex(name, asset, scale, grain='v', tint=None, rough=(0.0, 1.0), bump=0.25, coat=0, sat=1.0, val=1.0, proj='BOX'):
    m, nt, b = nodes(name); L = nt.links.new
    tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); oi = nt.nodes.new('ShaderNodeObjectInfo')
    off = nt.nodes.new('ShaderNodeVectorMath'); off.operation = 'ADD'; mul = nt.nodes.new('ShaderNodeVectorMath'); mul.operation = 'SCALE'; mul.inputs[3].default_value = 7.3
    L(oi.outputs['Random'], mul.inputs[0]); L(tc.outputs['Object'], off.inputs[0]); L(mul.outputs[0], off.inputs[1]); L(off.outputs[0], mp.inputs[0])
    mp.inputs['Scale'].default_value = (scale,) * 3
    if grain == 'h': mp.inputs['Rotation'].default_value = (0, math.radians(90), 0)
    vec = mp.outputs[0]
    if proj == 'FRONT':
        sp = nt.nodes.new('ShaderNodeSeparateXYZ'); cb = nt.nodes.new('ShaderNodeCombineXYZ'); L(vec, sp.inputs[0]); L(sp.outputs[0], cb.inputs[0]); L(sp.outputs[2], cb.inputs[1]); vec = cb.outputs[0]
    p = 'FLAT' if proj == 'FRONT' else proj
    d = img(nt, f'{HERE}/tex/{asset}_diff.jpg', proj=p); r = img(nt, f'{HERE}/tex/{asset}_rough.jpg', True, p); L(vec, d.inputs[0]); L(vec, r.inputs[0])
    hs = nt.nodes.new('ShaderNodeHueSaturation'); hs.inputs['Saturation'].default_value = sat; hs.inputs['Value'].default_value = val; L(d.outputs[0], hs.inputs['Color'])
    c = hs.outputs[0]
    if tint:
        mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1; mx.inputs[7].default_value = (*tint, 1); L(c, mx.inputs[6]); c = mx.outputs[2]
    L(c, b.inputs['Base Color'])
    mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs[3].default_value, mr.inputs[4].default_value = rough; L(r.outputs[0], mr.inputs[0]); L(mr.outputs[0], b.inputs['Roughness'])
    bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = bump; bp.inputs['Distance'].default_value = 0.002; L(d.outputs[0], bp.inputs['Height']); L(bp.outputs[0], b.inputs['Normal'])
    b.inputs['Coat Weight'].default_value = coat; b.inputs['Coat Roughness'].default_value = 0.15
    return m
def plain(name, color, rough, metal=0, coat=0):
    m, nt, b = nodes(name); b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat; b.inputs['Coat Roughness'].default_value = 0.04; return m
def emit(name, color, power):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); e = nt.nodes.new('ShaderNodeEmission'); o = nt.nodes.new('ShaderNodeOutputMaterial')
    e.inputs[0].default_value = (*color, 1); e.inputs[1].default_value = power; nt.links.new(e.outputs[0], o.inputs[0]); return m, e
walnutF = tex('walnutF', 'walnut_veneer', 0.9, rough=(0.32, 0.62), coat=0.12, tint=(1.0, 0.82, 0.70), sat=1.06, val=0.84, proj='FRONT')
walnut = tex('walnut', 'walnut_veneer', 0.9, rough=(0.32, 0.62), coat=0.12, tint=(1.0, 0.82, 0.70), sat=1.06, val=0.84)
walnutH = tex('walnutH', 'walnut_veneer', 0.9, 'h', rough=(0.32, 0.62), coat=0.12, tint=(1.0, 0.82, 0.70), sat=1.06, val=0.84)
oak = tex('oak', 'oak_veneer_01', 0.8, rough=(0.3, 0.7), sat=0.9, val=1.25)
oakL = tex('oakL', 'oak_veneer_01', 0.8, 'h', rough=(0.5, 0.8), sat=0.7, val=1.7)
oakH = tex('oakH', 'oak_veneer_01', 0.8, 'h', rough=(0.3, 0.7), sat=0.9, val=1.25)
floorM = tex('floor', 'herringbone_parquet', 0.5, rough=(0.12, 0.55), tint=(0.42, 0.33, 0.27), sat=0.75, bump=0.35, coat=0.25)
red = plain('red', (0.50, 0.004, 0.006), 0.22, coat=1)
signR = plain('signR', (0.36, 0.0008, 0.001), 0.6); b = signR.node_tree.nodes['Principled BSDF']; b.inputs['Specular IOR Level'].default_value = 0.08; b.inputs['Emission Color'].default_value = (1.0, 0.0, 0.0, 1); b.inputs['Emission Strength'].default_value = 0.06   # logo: chiroqda oqarib ketmaydigan qizil
brass = plain('brass', (0.83, 0.60, 0.30), 0.24, 1)
black = plain('black', (0.012, 0.014, 0.015), 0.5)
WARM = (1.0, 0.70, 0.40)
ledM, ledE = emit('led', WARM, 0)
signM, _ = emit('sign', (1.0, 0.80, 0.58), 9)

wallM, nt, b = nodes('wall'); L = nt.links.new
tc = nt.nodes.new('ShaderNodeTexCoord'); n1 = nt.nodes.new('ShaderNodeTexNoise'); n1.inputs['Scale'].default_value = 0.9; n1.inputs['Detail'].default_value = 9; n1.inputs['Roughness'].default_value = 0.62; n1.inputs['Distortion'].default_value = 0.6
n2 = nt.nodes.new('ShaderNodeTexNoise'); n2.inputs['Scale'].default_value = 14; n2.inputs['Detail'].default_value = 8
cr = nt.nodes.new('ShaderNodeValToRGB'); cr.color_ramp.elements[0].position = 0.3; cr.color_ramp.elements[0].color = (0.036, 0.075, 0.082, 1); cr.color_ramp.elements[1].position = 0.72; cr.color_ramp.elements[1].color = (0.075, 0.135, 0.142, 1)
bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.35; bp.inputs['Distance'].default_value = 0.01
L(tc.outputs['Object'], n1.inputs[0]); L(tc.outputs['Object'], n2.inputs[0]); L(n1.outputs[0], cr.inputs[0]); L(cr.outputs[0], b.inputs['Base Color']); L(n2.outputs[0], bp.inputs['Height']); L(bp.outputs[0], b.inputs['Normal']); b.inputs['Roughness'].default_value = 0.85

# ---------- geometriya
def mesh(name, verts, faces, mat):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update(); me.materials.append(mat)
    o = bpy.data.objects.new(name, me); col.objects.link(o); return o
def box(w, h, d, mat, at=(0, 0, 0), parent=None, bevel=0.0025, name='b'):
    x, y, z = w / 2, d / 2, h / 2
    o = mesh(name, [(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)],
             [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], mat)
    if bevel:
        m = o.modifiers.new('bv', 'BEVEL'); m.width = min(bevel, min(w, h, d) / 3); m.segments = 3; m.harden_normals = True
        for p in o.data.polygons: p.use_smooth = True
    o.location = at; o.parent = parent; return o
def empty(at=(0, 0, 0)):
    o = bpy.data.objects.new('e', None); col.objects.link(o); o.location = at; return o
def key(o, path, f, v, interp='QUINT', idx=-1):
    setattr(o, path, v); o.keyframe_insert(path, frame=f)
def ease(o):
    for fc in o.animation_data.action.fcurves:
        for k in fc.keyframe_points: k.interpolation = 'QUINT'; k.easing = 'EASE_OUT'
def part(o, start, frm, spin=(0, 0, 0), dur=24):
    """uy o'rni = hozirgi joyi; start-kadrda `frm` siljishdan uchib keladi"""
    home = o.location.copy(); rot = Vector(o.rotation_euler); frm = Vector(frm)
    if not wide: frm.y *= 0.5                           # telefonda kamera yaqin — detal ekranni to'sib o'tmasin
    key(o, 'location', start, home + Vector(frm)); key(o, 'rotation_euler', start, rot + Vector(spin))
    key(o, 'location', start + dur, home); key(o, 'rotation_euler', start + dur, rot)
    ease(o)
    o.hide_render = True; o.keyframe_insert('hide_render', frame=start - 1); o.hide_render = False; o.keyframe_insert('hide_render', frame=start)
    for c in o.children_recursive:
        c.hide_render = True; c.keyframe_insert('hide_render', frame=start - 1); c.hide_render = False; c.keyframe_insert('hide_render', frame=start)
    return o

wall = box(24, 9, 0.1, wallM, (0, D / 2 + 0.055, 4.5), bevel=0)
floor = box(24, 0.1, 14, floorM, (0, -5, -0.05), bevel=0)
box(24, 0.09, 0.018, plain('skirt', (0.03, 0.055, 0.06), 0.5), (0, D / 2 - 0.004, 0.045), bevel=0.003)

ply = 0.09; inH = H - BASE; mid = BASE + inH / 2
part(box(W - 0.08, ply, D - 0.1, black, (0, 0.03, ply / 2)), 1, (0, -1.6, 0))
if wide: part(box(W, T, D, walnutH, (0, 0, ply + T / 2)), 2, (-2.6, -0.3, 0.1), (0, 0.12, 0))
back = part(box(W - 0.01, H - ply, 0.012, oak, (0, D / 2 - 0.008, (H + ply) / 2)), 3, (0, 0, 2.6))
part(box(T, H - ply, D, walnut, (-W / 2 + T / 2, 0, (H + ply) / 2)), 5, (-2.4, -0.3, 0), (0, 0, 0.7))
part(box(T, H - ply, D, walnut, (W / 2 - T / 2, 0, (H + ply) / 2)), 7, (0, -0.25, 2.5), (0.12, 0, 0))
part(box(W - 2 * T, T, D - 0.03, oakH, (0, 0.01, BASE)), 8, (0, -1.8, 0.05), (0.25, 0, 0))
part(box(T, inH - T, D - 0.03, oak, (SPLIT, 0.01, mid)), 10, (0, -0.2, 2.4))
nW = W / 2 - T - SPLIT - T / 2; nX = SPLIT + T / 2 + nW / 2; step = inH / ROWS
for i in range(1, ROWS): part(box(nW, 0.022, D - 0.05, oakH, (nX, 0.015, BASE + step * i)), 17 - i * 1.5, (0, -1.7, 0.03), (0.3, 0, 0), 18)
lW = SPLIT + W / 2 - 1.5 * T; lX = (SPLIT - W / 2 + T / 2) / 2
LS = BASE + (0.46 if wide else 0.17)
part(box(lW, 0.022, D - 0.08, oakH, (lX, 0.03, LS)), 13, (0, -1.7, 0.05), (0.3, 0, 0), 20)
part(box(W, T, D, walnutH, (0, 0, H - T / 2)), 15, (0, -0.2, 1.3), (0.2, 0, 0), 20)

dw = (SPLIT + W / 2) / 2; fy = -D / 2 - 0.012
def drawer(w, mat, x):
    h = BASE - ply - T - 0.012; g = box(w - 0.006, h, 0.022, mat, (x, fy, ply + T + h / 2 + 0.006), bevel=0.003)
    box(min(w * 0.36, 0.42), 0.012, 0.012, brass, (0, -0.036, h / 2 - 0.075), g, 0.004)
    for s in (-1, 1): box(0.009, 0.009, 0.026, brass, (s * min(w * 0.15, 0.17), -0.022, h / 2 - 0.075), g, 0.002)
    return g
if wide:
    part(drawer(dw * 2, red, SPLIT - dw), 20, (0, -1.5, 0), dur=20)
    part(drawer(W / 2 - SPLIT, walnut, (W / 2 + SPLIT) / 2), 22, (0, -1.5, 0), dur=20)

# forma bo'limi: tepada yoritilgan tokchada logo, o'rtada tekis eshik (ustida login-parol), pastda qizil tortma («Kirish»).
# Boshidan joyida turadi — odam shkaf yig'ilishini kutmay yoza oladi. Koordinatalar index.css `.lg-form`/`.lg-submit` bilan bir xil.
if wide:
    X0, X1 = W / 2 + 0.001, W / 2 + FW; FX = (X0 + X1) / 2; NZ0, NZ1 = BASE + 3 * step + 0.011, H - T
    box(FW - 0.08, ply, D - 0.1, black, (FX, 0.03, ply / 2)); box(FW, T, D, walnutH, (FX, 0, H - T / 2)); box(FW, T, D, walnutH, (FX, 0, ply + T / 2))
    for x in (X0 + T / 2, X1 - T / 2): box(T, H - ply, D, walnut, (x, 0, (H + ply) / 2))
    box(FW - 2 * T, 0.022, D, walnutH, (FX, 0, BASE + 3 * step))
    box(FW - 0.006, 3 * step - 0.011 - 0.006, 0.022, walnut, (FX, fy, BASE + (3 * step - 0.011) / 2), bevel=0.003); drawer(FW, red, FX)
else:
    X0, X1 = -W / 2, W / 2; FX = 0; NZ0, NZ1 = 0.10, BASE - T / 2
    for x in (X0 + T / 2, X1 - T / 2): box(T, BASE + 0.4, D, walnut, (x, 0, BASE / 2 - 0.2 - 0.001))
    box(W - 2 * T, T, D, walnutH, (FX, 0, NZ0 - T / 2)); box(W - 2 * T, T + 0.002, D, walnutH, (FX, -0.001, BASE))
NY = -D / 2 + 0.17; box(X1 - X0 - 2 * T, NZ1 - NZ0, 0.012, oakL, (FX, NY + 0.006, (NZ0 + NZ1) / 2), bevel=0)
box(X1 - X0 - 0.14, 0.004, 0.012, signM, (FX, -D / 2 + 0.03, NZ1 - 0.003), bevel=0)

# logo: haqiqiy yozuv konturi (word.json — bot/miniapp/public/img/melores-logo.png'dan), qizil lak harflar
LW = 1.16 if wide else 1.05; LS1 = LW / 1782; LZ1 = (NZ0 + NZ1) / 2 + (0.014 if wide else -0.012) + (424 + 118) / 2 * LS1
def glyph(polys, start, frm, dep=0.007):
    xs = [x for q in polys for x, _ in q]; ys = [y for q in polys for _, y in q]; gx, gy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    c = bpy.data.curves.new('g', 'CURVE'); c.dimensions = '2D'; c.fill_mode = 'BOTH'; c.extrude = dep; c.bevel_depth = 0.0008; c.bevel_resolution = 2; c.offset = -0.0008; c.materials.append(signR)
    for q in polys:
        sp = c.splines.new('POLY'); sp.points.add(len(q) - 1); sp.use_cyclic_u = True
        for k, (x, y) in enumerate(q): sp.points[k].co = ((x - gx) * LS1, (gy - y) * LS1, 0, 1)
    o = bpy.data.objects.new('g', c); col.objects.link(o); o.rotation_euler = (math.pi / 2, 0, 0); o.location = (FX + (gx - 891) * LS1, NY - dep - 0.001, LZ1 - gy * LS1)
    return part(o, start, frm, (0, 0, 0.9), 15)
word = json.load(open(f'{HERE}/word.json')); outer = [w for w in word if not w['hole']]
def full(w):
    bx = [min(x for x, _ in w['p']), max(x for x, _ in w['p'])]
    return [w['p']] + [h['p'] for h in word if h['hole'] and (h['y'] > 280) == (w['y'] > 280) and bx[0] < h['x'] < bx[1]]
big = [w for w in outer if w['y'] < 280]; small = [w for w in outer if w['y'] > 280]
for i, w in enumerate(big): glyph(full(w), 9 + i * 1.6, (0.1, -1.6, 0.25))
for i, w in enumerate(small): glyph(full(w), 20 + i * 0.35, (0, -1.0, 0), 0.002)
def since(txt, y, size, start):
    c = bpy.data.curves.new('t', 'FONT'); c.body = txt; c.font = bpy.data.fonts.load('C:/Windows/Fonts/times.ttf'); c.size = size; c.align_x = 'CENTER'; c.space_character = 1.22; c.extrude = 0.002; c.offset = 0.0002; c.materials.append(signR)
    o = bpy.data.objects.new('t', c); col.objects.link(o); o.rotation_euler = (math.pi / 2, 0, 0); o.location = (FX, NY - 0.003, LZ1 - y * LS1); bpy.context.view_layer.update(); hw = o.dimensions.x / 2; part(o, start, (0, -0.9, 0), dur=14)
    for s in (-1, 1): ln = LW / 2 - hw - 0.035; part(box(ln, 0.003, 0.004, signR, (FX + s * (LW / 2 - ln / 2), NY - 0.003, LZ1 - (y - 24) * LS1), bevel=0), start + 3, (s * 0.9, -0.2, 0), dur=12)
since('SINCE 2010', 542, 0.052, 28)

def door(side, hx):
    """side -1: oshiq-moshiq chapda; qovurg'ali shpon"""
    pw, ph, n = dw - 0.006, inH - 0.008, 26; r = pw / n / 2
    piv = empty((hx, fy + 0.01, mid)); cx = -side * (pw / 2 + 0.003)
    box(pw, ph, 0.018, walnut, (cx, 0.0, 0), piv, 0.002)
    prof = []
    for i in range(n):
        for k in range(13 if i == n - 1 else 12):
            a = math.pi * k / 12; prof.append((-pw / 2 + r * (2 * i + 1) - r * math.cos(a), -0.009 - r * 0.72 * math.sin(a) ** 0.85 if 0 < k < 12 else -0.009))
    v = [(x, y, z) for z in (-ph / 2 + 0.001, ph / 2 - 0.001) for x, y in prof]; m = len(prof)
    o = mesh('ribs', v, [(i, i + 1, m + i + 1, m + i) for i in range(m - 1)] + [tuple(range(m, 2 * m))[::1], tuple(range(m))[::-1]], walnutF)
    for p in o.data.polygons[:-2]: p.use_smooth = True
    ms = o.modifiers.new('es', 'EDGE_SPLIT'); ms.split_angle = math.radians(50)
    o.location = (cx, 0, 0); o.parent = piv
    hxs = -side * (pw - 0.035)
    box(0.013, 0.62, 0.013, brass, (hxs, -0.058, 0), piv, 0.004)
    for z in (-0.25, 0.25): box(0.009, 0.009, 0.04, brass, (hxs, -0.036, z), piv, 0.002)
    return piv
# eshik ochiq holda oshiq-moshig'iga o'tiradi, keyin sekin yopiladi — ichidagi qizil belgi bir ko'rinib qoladi
dL = part(door(-1, -W / 2), 15, (-0.9, -0.5, 0), dur=12); dR = part(door(1, SPLIT - 0.0), 17, (0.2, -0.9, 0.5), dur=12)
def shut(t): t = max(0, min(1, t)); return 1.75 * (1 - t * t * (3 - 2 * t)) ** 1.25
for d, s, f0 in ((dL, -1, 24), (dR, 1, 26)):
    for fc in [fc for fc in d.animation_data.action.fcurves if fc.data_path == 'rotation_euler']: d.animation_data.action.fcurves.remove(fc)
    for f in range(0, A): d.rotation_euler = (0, 0, s * shut((f - f0) / (A - 1 - f0))); d.keyframe_insert('rotation_euler', frame=f)
OPEN = 1.95
for f in range(A, C + 1):
    l = min(1, (f - A) / (B - A)); o = max(0, min(1, (f - B) / 38)); sw = o * o * (3 - 2 * o); g = l * AJAR + sw * OPEN
    for d, s in ((dL, -1), (dR, 1)):
        d.rotation_euler = (0, 0, s * g); d.keyframe_insert('rotation_euler', frame=f)
for d in (dL, dR):
    for fc in d.animation_data.action.fcurves:
        for k in fc.keyframe_points:
            if k.co[0] >= A or 'rot' in fc.data_path: k.interpolation = 'LINEAR'

# ---------- buyumlar
def load(asset, pick=None):
    with bpy.data.libraries.load(f'{HERE}/mod/{asset}/{asset}.blend') as (s, t): t.objects = [n for n in s.objects if pick is None or n in pick]
    r = []
    for o in t.objects: col.objects.link(o); r.append(o)
    return r
def group(objs, at, scale=1, rot=0):
    g = empty(at); g.scale = (scale,) * 3; g.rotation_euler = (0, 0, rot)
    for o in objs:
        if o.parent is None: o.parent = g; o.matrix_parent_inverse.identity()
    return g
sh = lambda i: BASE + step * i + 0.012
names = [f'book_hardcover_01_cover{n}' for n in ('02', '06', '08', '13', '24', '35')]
if wide:
    v1 = group(load('ceramic_vase_01'), (nX + 0.09, 0.02, sh(2)), 0.78, 0.5)
    books = load('decorative_book_set_01', names); bk = empty((nX - nW / 2 + 0.03, 0.05, sh(1))); x = 0
    for o in books[:6]:
        o.parent = bk; o.matrix_parent_inverse.identity(); o.location = (x + o.dimensions.x / 2, 0, 0); bpy.context.view_layer.update()
        lo = [min(c[k] for c in o.bound_box) for k in range(3)]; o.location = (x - lo[0], 0, -lo[2]); x += o.dimensions.x + 0.001
    for g, s, fr0 in ((v1, 25, (0, -1.5, 0.05)), (bk, 26, (0, -1.5, 0))): part(g, s, fr0, dur=15)
v4 = group(load('ceramic_vase_04'), (nX - (0.12 if wide else 0), 0.0, sh(0) + 0.004), 0.82, 2.6)
p4 = group(load('potted_plant_04'), (nX + (0.10 if wide else 0), -0.02, sh(ROWS - 1)), 0.95, 0.4)
if wide: fp = group(load('potted_plant_02'), (-W / 2 - 0.42, -0.12, 0), 1.15, 0.9)
for g, s, fr0 in ((v4, 27, (0, -1.5, 0)), (p4, 28, (0, -1.5, 0.08))): part(g, s, fr0, dur=15)

# belgi: oltita qizil lak bo'lak (public/mark-red.png konturi, piksel). Orqasida olti qirrali yo'lak — kirganda bo'laklar
# diafragmadek ochiladi va kamera o'rtasidan yorug'likka o'tadi.
MX, MZ, MY = SPLIT - dw, LS + (0.76 if wide else 0.42), D / 2 - 0.016; MD = 0.50 if wide else 0.42
BLADES = [[(368, 260.5), (245.8, 330.2), (121.5, 260.5), (121.5, 317.5), (245.5, 388), (368, 317.8)],
          [(111.6, 182.8), (62, 211.8), (62, 351.8), (186, 423.8), (234.6, 395.2), (111.6, 324.5)],
          [(123.5, 106.5), (0, 178), (0, 317.5), (50.5, 347.5), (50.5, 206), (172.8, 134.8)],
          [(316.9, 79.5), (316.9, 221), (194.2, 292), (243.5, 320), (367.6, 248.5), (367.6, 109)],
          [(0, 107), (0, 165), (122.5, 95.2), (245.8, 164.5), (245.8, 107), (123, 37)],
          [(183.5, 1), (133.5, 29.5), (256.8, 100.8), (256.8, 242.2), (306.7, 213.5), (306.7, 71.5)]]
MS = MD / 368
for k, pts in enumerate(BLADES): glyph([pts], 6 + k * 1.2, (0, -1.4, 0.2))
hexa = lambda R: [(R * math.sin(k * math.pi / 3), R * math.cos(k * math.pi / 3)) for k in range(6)]
def prism(name, pts, y0, y1, mat, caps=True):
    n = len(pts); area2 = sum(pts[k][0] * pts[(k + 1) % n][1] - pts[(k + 1) % n][0] * pts[k][1] for k in range(n))
    if area2 < 0: pts = pts[::-1]
    v = [(x, y0, z) for x, z in pts] + [(x, y1, z) for x, z in pts]; f = [(k, k + n, (k + 1) % n + n, (k + 1) % n) for k in range(n)]
    return mesh(name, v, [fc[::-1] for fc in f] + ([tuple(range(n)), tuple(range(n, 2 * n))[::-1]] if caps else []), mat)
piv = empty((MX, MY, MZ)); MR = MD / 2 / math.cos(math.pi / 6) - 0.022
for k, pts in enumerate(BLADES):
    q = [((x - 184) * MS, (212.5 - y) * MS) for x, y in pts]; cx, cz = sum(a for a, _ in q) / 6, sum(a for _, a in q) / 6
    o = prism('blade', [(a - cx, b2 - cz) for a, b2 in q], -0.024, 0, red); o.location = (cx, 0, cz); o.parent = piv
    m = o.modifiers.new('bv', 'BEVEL'); m.width = 0.0035; m.segments = 3; m.limit_method = 'ANGLE'; m.harden_normals = True
    for p in o.data.polygons: p.use_smooth = True
    d = Vector((cx, 0, cz)).normalized()
    part(o, 10 + k * 1.5, d * 1.1 + Vector((0, -1.7, 0)), (0, 2.6, 0), 17)
    for f, m2 in ((B + 20, 0), (B + 34, 0.10), (B + 52, 0.44)):
        o.location = Vector((cx, 0, cz)) + d * m2; o.keyframe_insert('location', frame=f)
for f, a in ((B + 14, 0), (B + 34, 1.05), (B + 52, 2.3)): piv.rotation_euler = (0, a, 0); piv.keyframe_insert('rotation_euler', frame=f)
cut = prism('cut', hexa(MR), -0.4, 1.0, oak); cut.location = (MX, MY, MZ); cut.hide_render = True; cut.display_type = 'BOUNDS'
for o in (back, wall):
    m = o.modifiers.new('hole', 'BOOLEAN'); m.object = cut; m.solver = 'EXACT'
    if o is wall:
        for f, v in ((0, False), (34, True)): m.show_render = m.show_viewport = v; m.keyframe_insert('show_render', frame=f); m.keyframe_insert('show_viewport', frame=f)
    else:
        o.modifiers.move(1, 0)
TL, RINGS = 3.0, 6             # uzunligi | yorug' halqalar
satinW = tex('satinW', 'walnut_veneer', 0.9, 'h', rough=(0.22, 0.42), tint=(1.0, 0.72, 0.52), val=1.1)
tun = prism('tunnel', hexa(MR + 0.001)[::-1], 0.02, TL, satinW, False); tun.location = (MX, MY, MZ)
endM, endE = emit('end', (1.0, 0.70, 0.40), 0); ringM, ringE = emit('ring', (1.0, 0.55, 0.22), 0)
e = prism('end', hexa(MR + 0.01), TL, TL + 0.01, endM); e.location = (MX, MY, MZ); e.visible_glossy = False   # lak va yog'ochda oq aks bermasin
hall, satin = [], plain('satin', (0.50, 0.004, 0.006), 0.42)
for y in [0.34 + (TL - 0.6) * i / (RINGS - 1) for i in range(RINGS)]:
    rim = prism('rim', hexa(MR + 0.0005)[::-1], y - 0.16, y + 0.004, satin, False); rim.location = (MX, MY, MZ)
    a, b3 = hexa(MR), hexa(MR - 0.0035); v = [(x, y, z) for x, z in a + b3]
    q = bpy.data.lights.new('q', 'POINT'); q.energy, q.color, q.shadow_soft_size = 0.5, (1.0, 0.62, 0.34), 0.05; qo = bpy.data.objects.new('q', q); col.objects.link(qo)
    qo.location = (MX, MY + y - 0.2, MZ); qo.visible_camera = qo.visible_glossy = False; hall.append(q)
    o = mesh('ring', v, [(k, (k + 1) % 6, (k + 1) % 6 + 6, k + 6) for k in range(6)], ringM); o.location = (MX, MY, MZ)
for x in (tun, e): x.hide_render = True; x.keyframe_insert('hide_render', frame=33); x.hide_render = False; x.keyframe_insert('hide_render', frame=34)

# osma chiroq: sut rang shisha shar, jez qalpoq
LX, LY, LZ = (3.05, -0.05, 1.86) if wide else (nX, -D / 2 - 0.16, H + 0.27)
glass, nt, b = nodes('opal'); b.inputs['Base Color'].default_value = (0.86, 0.80, 0.72, 1); b.inputs['Roughness'].default_value = 0.16; b.inputs['Coat Weight'].default_value = 1; b.inputs['Emission Color'].default_value = (1.0, 0.66, 0.36, 1); globeE = b.inputs['Emission Strength']
def solid(op, at, mat, **k):
    op(location=at, **k); o = bpy.context.object; o.data.materials.append(mat)
    for p in o.data.polygons: p.use_smooth = True
    return o
globe = solid(bpy.ops.mesh.primitive_uv_sphere_add, (LX, LY, LZ), glass, radius=0.135, segments=64, ring_count=32); globe.visible_shadow = False
cap = solid(bpy.ops.mesh.primitive_cylinder_add, (LX, LY, LZ + 0.145), brass, radius=0.034, depth=0.05, vertices=48)
cord = solid(bpy.ops.mesh.primitive_cylinder_add, (LX, LY, LZ + 2.2), black, radius=0.0035, depth=4.1, vertices=12)

# ---------- yorug'lik
def area(at, to, sx, sy, power, color, gloss=True):
    l = bpy.data.lights.new('a', 'AREA'); l.shape = 'RECTANGLE'; l.size, l.size_y, l.energy, l.color = sx, sy, power, color
    o = bpy.data.objects.new('a', l); col.objects.link(o); o.location = at; o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat('-Z', 'Y').to_euler(); o.visible_camera = False; o.visible_glossy = gloss; return l
def akey(l, pts, path='energy'):
    for f, v in pts: setattr(l, path, v); l.keyframe_insert(path, frame=f)
    for k in (l.animation_data or l.id_data.animation_data).action.fcurves[-1].keyframe_points: k.interpolation = 'LINEAR'
room = [area((2.7, -3.3, 3.5), (-0.1, 0, 1.1), 1.7, 1.7, 72, (1.0, 0.90, 0.78), False),
        area((-3.8, -1.6, 2.6), (-0.6, 0, 1.2), 0.8, 2.6, 26, (0.55, 0.82, 0.95)),
        area((FX + 0.2, -2.6, NZ1 + 0.5), (FX, NY, (NZ0 + NZ1) / 2), 0.9, 0.3, 5, (1.0, 0.92, 0.82), False)]     # logo old tomondan
if wide: room.append(area((4.6, -3.6, 1.5), (FX, -0.3, 0.7), 0.7, 2.4, 22, (1.0, 0.86, 0.72)))
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.30, 0.45, 0.50, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.10
room.append(area((-2.6, -6.5, 1.0), (-0.2, 0, 0.5), 1.2, 2.2, 5, (1.0, 0.93, 0.85)))
# derazadan tushgan kechki quyosh: panjara va barg soyasi (o'zi kadrda ko'rinmaydi)
sl = bpy.data.lights.new('sun', 'SPOT'); sl.color = (1.0, 0.50, 0.24); sl.spot_size = 0.62; sl.spot_blend = 0.2; sl.shadow_soft_size = 0.05
so = bpy.data.objects.new('sun', sl); col.objects.link(so); SP, ST = Vector((-5.5, -9.0, 4.3)), Vector((-0.62 if wide else -0.40, -D / 2, 1.42 if wide else MZ + 0.06)); so.location = SP; so.rotation_euler = (ST - SP).to_track_quat('-Z', 'Y').to_euler()
fr0 = empty(SP.lerp(ST, 0.55)); fr0.rotation_euler = so.rotation_euler; win = []
def bar(w, h, x, y): o = box(w, 0.02, h, black, (x, y, 0), fr0, 0); win.append(o)
for x in (-0.36, 0, 0.36): bar(0.035, 1.6, x, 0)
for y in (-0.6, -0.2, 0.2, 0.6): bar(0.8, 0.035, 0, y)
for sgn in (-1, 1): bar(6, 12, sgn * 3.36, 0); bar(12, 6, 0, sgn * 3.6)
leaf = group(load('potted_plant_02'), SP.lerp(ST, 0.66) + Vector((0.10, 0.1, -0.95)), 0.95, 2.0)
akey(sl, [(0, 5200), (A, 5200), (B, 2600), (C, 2600)])
for o in win + list(leaf.children_recursive): o.visible_camera = o.visible_glossy = o.visible_diffuse = False
lp = bpy.data.lights.new('lamp', 'POINT'); lp.color = (1.0, 0.57, 0.29); lp.shadow_soft_size = 0.13; lo2 = bpy.data.objects.new('lamp', lp); col.objects.link(lo2); lo2.location = (LX, LY, LZ); lo2.visible_camera = False; lo2.visible_glossy = False
akey(lp, [(0, 0), (A, 0), (A + 2, 10), (A + 3, 6), (A + 5, 22), (B, 30), (C, 30)])
for f, v in ((A, 0), (A + 2, 2.2), (A + 3, 1.4), (A + 5, 4), (B, 5)): globeE.default_value = v; globeE.keyframe_insert('default_value', frame=f)
for q in hall: akey(q, [(0, 0), (A, 0), (B, 0.5), (C, 0.5)])
for sk, pts in ((endE, ((A, 0), (B, 5), (C, 5))), (ringE, ((A, 0), (B, 9), (C, 12)))):
    sk.inputs[1].default_value = 0
    for f, v in pts: sk.inputs[1].default_value = v; sk.inputs[1].keyframe_insert('default_value', frame=f)
beam = area((MX, 0.18, MZ), (MX, -5, MZ - 1.1), 0.5, 1.2 if wide else 0.7, 0, WARM)
room.append(area((FX, -D / 2 + 0.035, NZ1 - 0.012), (FX, NY + 0.02, NZ0), X1 - X0 - 0.14, 0.05, 2.6, (1.0, 0.84, 0.66), False))
top = area((MX, -0.10, H - T - 0.02), (MX, 0.06, 0), dw * 1.7, 0.05, 0, WARM)
low = area((MX, -0.12, LS - 0.02), (MX, 0.05, 0), dw * 1.6, 0.04, 0, WARM)
niche = [area((nX, -D / 2 + 0.07, BASE + step * (i + 1) - (0.05 if i == ROWS - 1 else 0.024)), (nX, 0.06, 0), nW * 0.86, 0.02, 0, WARM) for i in range(ROWS)]
for i in range(ROWS): box(nW * 0.9, 0.004, 0.012, ledM, (nX, -D / 2 + 0.05, BASE + step * (i + 1) - 0.0135 - (0.018 if i == ROWS - 1 else 0)), bevel=0)
for o in [o for o in col.objects if o.data and o.data.name.startswith('b') and o.active_material == ledM]:
    on = 32 + round((o.location.z - BASE) / step - 1) * 2.5
    o.hide_render = True; o.keyframe_insert('hide_render', frame=30); o.hide_render = False; o.keyframe_insert('hide_render', frame=math.ceil(on))
for i, l in enumerate(niche): akey(l, [(0, 0), (31 + i * 2.5, 0), (32 + i * 2.5, 4.6), (33 + i * 2.5, 1.2), (35 + i * 2.5, 3.2), (A, 3.2), (B, 4.2), (C, 4.2)])
ledE.inputs[1].default_value = 0
for f, v in ((31, 0), (32, 9), (A, 9), (B, 12)): ledE.inputs[1].default_value = v; ledE.inputs[1].keyframe_insert('default_value', frame=f)
akey(beam, [(0, 0), (A, 0), (B, 30 if wide else 12), (B + 16, 14 if wide else 8), (C, 6)]); akey(top, [(0, 0), (A, 0), (A + 1, 1), (B, 15 if wide else 6), (C, 15 if wide else 8)]); akey(low, [(0, 0), (A, 0), (B, 4), (C, 5)])

# ---------- kamera
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); col.objects.link(co); S.camera = co
# Kamera to'g'ri qaraydi: shkafning old yuzi kadrda aniq to'rtburchak — forma uning ustiga piksel aniqligida tushadi.
RX, RY = (1920, 1200) if wide else (1000, 1300)
PPM = 365 if wide else 920 / W                         # old yuzda 1 metr necha piksel
CX, CZ = (0.915, 1.145) if wide else (0, NZ0 - T + RY / 2 / PPM)
DIST, EYE = (5.2, 1.25) if wide else (3.2, 1.05)
S.render.resolution_x, S.render.resolution_y = RX, RY
cam.sensor_fit = 'HORIZONTAL'; cam.sensor_width = 36; cam.lens = 36 * DIST / (RX / PPM)
pos0 = Vector((CX, fy - 0.011 - DIST, EYE)); shift0 = (0, (CZ - EYE) / (RX / PPM)); co.rotation_euler = (math.pi / 2, 0, 0)
print('KADRDA', *(f'{n}={(x - CX) * PPM + RX / 2:.1f}' for n, x in (('x0', X0), ('x1', X1))), *(f'{n}={RY / 2 - (z - CZ) * PPM:.1f}' for n, z in (('tepa', H), ('tokcha', NZ0), ('tortma', BASE), ('ost', ply + T))))
for f in range(B, C + 1):
    p = max(0, min(1, (f - B - 6) / (C - B - 6))); p = (p * p * (3 - 2 * p)) ** 1.35
    px = min(1, p * 2.2); px = px * (2 - px); st = pos0; y = st.y + (MY + TL - 0.32 - st.y) * p
    r1 = max(0, min(1, (y - MY + 0.9) / (TL + 0.5))); r1 = r1 * r1 * (3 - 2 * r1)      # yo'lakda 60 gradus buriladi: oltiburchak o'z o'rniga tushadi
    co.location = (st.x + (MX - st.x) * px, y, st.z + (MZ - st.z) * px); cam.shift_y = shift0[1] * (1 - px); co.rotation_euler = (math.pi / 2, r1 * math.pi / 3, 0)
    co.keyframe_insert('location', frame=f); co.keyframe_insert('rotation_euler', frame=f); cam.keyframe_insert('shift_y', frame=f)

# ---------- xato parol (N0..): eshiklar tezlashib yopilib uriladi, osma chiroq tebranib lipillab o'chadi, xona qorayib javonlar
# ikki marta qizil yonadi va so'nadi, so'ng kechki yorug'lik qaytadi. Avval hamma narsa 60-kadr holatiga qaytariladi.
hang = empty((LX, LY, LZ + 4.25))
for o in (globe, cap, cord, lo2): o.parent = hang; o.location -= hang.location
for bag in [b for act in bpy.data.actions for ly in act.layers for st in ly.strips for b in st.channelbags]:   # act.fcurves faqat birinchi slotni beradi
    for fc in bag.fcurves:
        v = fc.evaluate(B)
        for k in fc.keyframe_points:
            if k.co[0] == max(q.co[0] for q in fc.keyframe_points): k.interpolation = 'CONSTANT'
        fc.keyframe_points.insert(N0 - 1, v).interpolation = 'LINEAR'
def lerp(pts, i):
    for (a, u), (b2, v) in zip(pts, pts[1:]):
        if i <= b2: return u + (v - u) * max(0, i - a) / (b2 - a)
    return pts[-1][1]
def deny(put, fn):
    for i in range(-1, NN + 1): put(fn(i), N0 + i)
def prop(o, path):
    def put(v, f): setattr(o, path, v); o.keyframe_insert(path, frame=f)
    return put
def swing(i): return AJAR * (1 - ((max(i, -1) + 1) / 7) ** 2) if i < 6 else lerp([(6, 0), (7, .045), (8, .066), (9, .05), (10, 0), (11, .016), (12, .012), (13, 0)], i)
for d, s, lag in ((dL, -1, 0), (dR, 1, 1)): deny(prop(d, 'rotation_euler'), lambda i: (0, 0, s * swing(i - lag)))
BULB = [(6, 1), (7, .12), (8, .75), (9, .08), (10, .4), (11, .5), (12, .06), (13, .2), (14, .05), (16, 0)]
deny(prop(lp, 'energy'), lambda i: 30 * lerp(BULB, i)); deny(prop(globeE, 'default_value'), lambda i: 5 * lerp(BULB, i))
deny(prop(hang, 'rotation_euler'), lambda i: (0, 0.02 * math.exp(-max(0, i - 6) / 10) * math.sin(max(0, i - 6) * math.tau / 13) * lerp([(24, 1), (31, 0)], i), 0))
DARK = [(6, 1), (9, .16), (19, .16), (31, 1)]
for l in room: e0 = l.energy; deny(prop(l, 'energy'), lambda i: e0 * lerp(DARK, i))
deny(prop(sl, 'energy'), lambda i: lerp([(6, 2600), (9, 260), (19, 260), (31, 5200)], i))
RED = [(6, 0), (7, .3), (8, .9), (9, 1), (11, .7), (13, .3), (14, .3), (16, .9), (17, 1), (19, .7), (22, .25), (25, 0)]
back0, ALARM = [(6, 1), (7, 0), (24, 0), (31, 1)], (1.0, 0.03, 0.015)
def glow(put, putc, warm, end, hot):               # iliq -> qizil (ikki marta) -> yana iliq (44-kadrdagi kuchi)
    deny(put, lambda i: (warm if i < 7 else end) * lerp(back0, i) + hot * lerp(RED, i)); deny(putc, lambda i: ALARM if 6 < i < 25 else WARM)
for l in niche: glow(prop(l, 'energy'), prop(l, 'color'), 4.2, 3.2, 6.5)
glow(prop(ledE.inputs[1], 'default_value'), lambda v, f: prop(ledE.inputs[0], 'default_value')((*v, 1), f), 12, 9, 14)
for l, e0, hot in ((beam, 30 if wide else 12, 60 if wide else 26), (top, 15 if wide else 6, 40), (low, 4, 20)): glow(prop(l, 'energy'), prop(l, 'color'), e0, 0, hot)
for q in hall: deny(prop(q, 'energy'), lambda i: 0.5 * lerp([(6, 1), (8, 0)], i))
for e, e0 in ((endE, 5), (ringE, 9)): deny(prop(e.inputs[1], 'default_value'), lambda i: e0 * lerp([(6, 1), (8, 0)], i))

# ---------- render
p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
for d in p.devices: d.use = d.type == 'OPTIX'
S.render.engine = 'CYCLES'; c = S.cycles; c.device = 'GPU'; c.samples = spp; c.use_adaptive_sampling = True; c.adaptive_threshold = 0.02; c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.denoising_use_gpu = True
c.max_bounces = 7; c.diffuse_bounces = 4; c.glossy_bounces = 3; c.sample_clamp_indirect = 6; c.caustics_reflective = c.caustics_refractive = False; c.seed = 3
if skin:                                               # telefon formasining yog'ochi va tortmasi: python scene.py skin 60 sk 256 200
    S.render.use_border = S.render.use_crop_to_border = True; yy = lambda z: 0.5 + (z - CZ) * PPM / RY
    S.render.border_min_x, S.render.border_max_x = [(x - CX) * PPM / RX + 0.5 for x in (X0, X1)]; S.render.border_min_y, S.render.border_max_y = yy(ply + T), yy(NZ0 - 0.022)
S.render.use_persistent_data = True; S.render.fps = 24; S.render.resolution_percentage = pct; S.render.motion_blur_shutter = 0.5
S.use_nodes = True; ct = S.node_tree; rl = ct.nodes.new('CompositorNodeRLayers'); gl = ct.nodes.new('CompositorNodeGlare'); cp = ct.nodes.new('CompositorNodeComposite')
gl.glare_type = 'BLOOM'; gl.quality = 'HIGH'
for k, v in (('Threshold', 1.6), ('Strength', 0.35), ('Size', 0.55)): gl.inputs[k].default_value = v
for f, v in ((B + 34, 0.35), (B + 50, 1.0), (C, 1.0), (C + 1, 0.35)): gl.inputs['Strength'].default_value = v; gl.inputs['Strength'].keyframe_insert('default_value', frame=f)   # yo'lakda nur kuchliroq yoyiladi
ct.links.new(rl.outputs['Image'], gl.inputs['Image']); ct.links.new(gl.outputs['Image'], cp.inputs[0])
S.view_settings.view_transform = 'AgX'; S.view_settings.look = 'AgX - Medium High Contrast'; S.view_settings.exposure = 0.35
S.render.image_settings.file_format = 'PNG'; S.render.image_settings.color_mode = 'RGB'
os.makedirs(out, exist_ok=True)
fs = range(int(fr.split('-')[0]), int(fr.split('-')[1]) + 1) if '-' in fr else [int(f) for f in fr.split(',')]
import time
for f in fs:
    fn = f'{HERE}/{out}/{f:03d}.png'
    if os.path.exists(fn) and '-' in fr: continue
    t0 = time.time(); S.frame_set(f); S.render.use_motion_blur = f < A or f > B; S.render.motion_blur_shutter = 0.8 if B < f <= C else 0.5
    S.render.filepath = fn; bpy.ops.render.render(write_still=True); print('KADR', f, round(time.time() - t0, 1), flush=True)

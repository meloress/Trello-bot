"""Umumiy holat tepasidagi jonli sex (konveyer): python line.py KADRLAR PAPKA NAMUNA FOIZ — masalan 0-119 ln 48 100. So'ng: pack3d.py line.
5 bekat (Kontrol, Kroy, Raspil, Seh, Ustanovka) teng bo'lakda — components/Orders.jsx ustunlari bilan ustma-ust. 120 kadr, 30 k/s, uzluksiz."""
import sys, time
from kit import *
fr, out = sys.argv[1:3]; spp = int(sys.argv[3]); pct = int(sys.argv[4]) if len(sys.argv) > 4 else 100
N = 120; X = [-4, -2, 0, 2, 4]; BZ = .56   # bekat markazlari | konveyer balandligi
clamp = lambda v: max(0., min(1., v)); sm = lambda v: (lambda c: c * c * (3 - 2 * c))(clamp(v))
bump = lambda t, a, b, c, d: sm((t - a) / (b - a)) * (1 - sm((t - c) / (d - c)))
anim = []                                              # (obyekt, funksiya(t) -> joy, burilish)
WARM = (1, .80, .58)
# ---------- xona
walnutG = wood('walnutG', scale=0.7, val=.72, **WAL)
wallM = plain('wall', (.030, .062, .066), .8); floorM = wood('floor', 'herringbone_parquet', .55, tint=(.50, .38, .30), sat=.85, coat=.3)
box(12, .1, 3.4, wallM, (0, 1.45, 1.7), bv=0); box(12, 6, .1, floorM, (0, -1.4, -.05), bv=0)
for i in range(61): box(.10, .05, .92, walnutD, (-6 + i * .2, 1.37, .46), bv=.008)
box(12, .09, .05, brass, (0, 1.36, .95), bv=.01)
led = plain('led', WARM, .5, emit=9)
box(12, .02, .02, led, (0, 1.33, .915), bv=0)
# ---------- konveyer
box(12, .62, .09, walnutH, (0, -.28, BZ - .17), bv=.02)
for y in (-.60, .04): box(12, .05, .13, dark, (0, y, BZ - .06), bv=.015); box(12, .012, .025, brass, (0, y - .03, BZ - .02), bv=0)
for i in range(100): cyl(.042, .58, steel, (-5.94 + i * .12, -.28, BZ - .045), rot=(90, 0, 0), bv=.005, n=20)
for i in range(13):
    for y in (-.52, -.04): box(.07, .07, BZ - .2, dark, (-6 + i, y, (BZ - .2) / 2), bv=.01)
# ---------- darvozalar (buyum shu yerda almashadi)
for i in range(6):
    g = grp(at=(-5 + 2 * i, -.28, 0)); box(.74, .92, 1.46, walnutG, (0, 0, .73), g, bv=.05); box(.785, .97, .05, brass, (0, 0, 1.30), g, bv=.015); box(.785, .97, .05, brass, (0, 0, .12), g, bv=.015)
    ext(rrect(.40, .62, .07), .03, dark, (0, -.465, .80), g, bv=.01); cyl(.15, .06, brass, (0, -.48, .86), g, (90, 0, 0), .015); q = grp(g, (0, -.52, .86))
    for k in range(3): box(.045, .02, .24, red, (0, 0, 0), q, (0, 60 * k, 0), .006)
    anim.append((q, lambda t: ((0, -.52, .86), (0, 360 * t, 0)))); ball(.085, plain(f'dome{i}', WARM, .3, emit=2.2), (0, 0, 1.48), g)
# ---------- buyumlar
def board(g, m, w=.72, h=.60): return ext(rrect(w, h, .03, 3), .045, m, (0, 0, h / 2), g, (-9, 0, 0), .008)
def item(i): g = grp(); g['i'] = i; return g
def travel(i, dz=0):
    def f(t):
        u = 2 * sm((t - .46) / .54); x = X[i] + (u if u < 1 else u - 2); return ((x, -.30, BZ + dz), (0, 0, 0))
    return f
it = [item(i) for i in range(5)]
for i, g in enumerate(it): anim.append((g, travel(i)))
board(it[0], cream); board(it[1], teal)
q = grp(it[1], (0, 0, .30), (-9, 0, 0))
for w, h, x, z in ((.60, .016, 0, .23), (.60, .016, 0, -.23), (.016, .46, -.30, 0), (.016, .46, .30, 0), (.016, .46, .05, 0), (.34, .016, -.12, .02), (.25, .016, .17, -.08)): box(w, .012, h, cream, (x, -.03, z), q, bv=0)
for k in range(3): box(.70 - k * .05, .40, .045, (walnutH, oakH, walnutH)[k], (0, .02, .025 + k * .05), it[2], bv=.008)
for x in (-.21, .21): ext(rrect(.32, .44, .01, 2), .05, walnut, (x * .85, -.04, .37), it[2], (-6, 0, 0), .006)
def cab(g, lit):
    w, d, h, t = .70, .40, .86, .04; back = plain('bk' + str(lit), (1, .50, .20), .5, emit=.75) if lit else oak
    for s in (-1, 1): box(t, d, h, walnut, (s * (w - t) / 2, 0, h / 2), g, bv=.008)
    for z in (t / 2, h - t / 2): box(w, d, t, walnutH, (0, 0, z), g, bv=.008)
    box(w - .02, .02, h - .02, back, (0, d / 2 - .02, h / 2), g, bv=0); box(t * .8, d - .05, h - .06, walnut, (0, .01, h / 2), g, bv=.005)
    for z in (.30, .56): box(w - .06, d - .06, .025, oakH, (0, .01, z), g, bv=.004)
    return w, d, h
def leaf(g, s, at, rot=(0, 0, 0)):
    q = grp(g, at, rot); box(.335, .03, .84, red, (-s * .1675, 0, 0), q, bv=.01); cyl(.011, .20, brass, (-s * .30, -.035, 0), q, bv=.004); return q
cab(it[3], 0); w, d, h = cab(it[4], 1)
# eshiklarni qo'l tepadan olib tushadi: shkaf hali yo'lda (t > .73) — eshiklar bekat ustida, kadrdan tashqarida; keyin shkaf bilan ketadi
dz = lambda t: 1.05 + (1 - sm((t - .78) / .20)) if t > .73 else (1 - sm((t - .04) / .24)) * 1.05
dx = lambda t: 2 - travel(3)(t)[0][0] if t > .73 else 0
for s in (-1, 1):
    q = leaf(it[3], s, (0, 0, 0)); anim.append((q, lambda t, s=s: ((s * .34 + dx(t), -.22, .43 + dz(t)), (0, 0, 0))))
    q = leaf(it[4], s, (0, 0, 0)); anim.append((q, lambda t, s=s: ((s * .34, -.22, .43), (0, 0, s * 105 * bump(t, .02, .16, .30, .44)))))
# ---------- ishchilar
def person(x, y, s, body, bob, turn=0):
    p = grp(at=(x, y, 0)); p.scale = (s,) * 3
    lathe([(0, 0), (.30, 0), (.34, .05), (.345, .14), (.33, .5), (.29, .85), (.22, 1.05), (.12, 1.14), (0, 1.17)], body, par=p); ball(.225, cream, (0, 0, 1.37), p); torus(.125, .026, brass, (0, 0, 1.15), p)
    cap = lathe([(.0, .245), (.10, .225), (.19, .14), (.232, .02), (.235, 0)], red if body is not red else walnut, (0, 0, 1.40), p); box(.26, .22, .025, red if body is not red else walnut, (0, -.24, 1.41), p, bv=.01)
    anim.append((p, lambda t: ((x, y, .025 * abs(math.sin(math.tau * (t * 2 + bob)))), (0, 0, turn + 9 * math.sin(math.tau * (t + bob))))))
person(-4.42, .62, .84, teal, 0, 20); person(-1.55, .66, .84, red, .2, -18); person(.52, .68, .84, walnut, .45, -16); person(1.52, .66, .84, cream, .6, 14); person(4.50, .62, .84, red, .35, -20)
# ---------- 1. Kontrol: ruletka cho'zilib o'lchaydi
a = grp(at=(-3.86, .50, 0)); box(.62, .42, .92, walnut, (0, 0, .46), a, bv=.03); b = grp(a, (0, -.04, 1.20)); ext(rrect(.52, .50, .15), .28, red, par=b, bv=.04); cyl(.17, .31, brass, par=b, rot=(90, 0, 0), bv=.02); cyl(.12, .33, dark, par=b, rot=(90, 0, 0), bv=.01)
tp = grp(at=(-3.86, -.18, 1.30)); st = box(1, .10, .012, cream, (-.5, 0, 0), tp, bv=0); hook = box(.03, .11, .09, brass, bv=.008)
ln = lambda t: .10 + .62 * bump(t, .02, .18, .32, .46)
for k in range(9): box(.012, .101, .013, dark, (-.05 - k * .115, -.001, .001), tp, bv=0)
def fl(o, f): anim.append((o, f))
tapeS = lambda t: (ln(t), 1, 1)
fl(hook, lambda t: ((-3.86 - ln(t), -.18, 1.27), (0, 0, 0)))
# ---------- 2. Kroy: qalam chizadi
r = grp(); cyl(.045, .52, brass, (0, 0, .36), r, n=6, bv=.004); lathe([(.045, 0), (.010, -.11), (0, -.12)], oak, (0, 0, .10), r, n=20); cyl(.05, .07, red, (0, 0, .64), r, bv=.02)
def pen(t):
    k = bump(t, .0, .08, .36, .48); a = math.tau * clamp(t / .44) * 2
    return ((-2 + k * .24 * math.sin(a) + (1 - k) * .20, -.50 + .1 * (1 - k), BZ + .16 + k * (.10 + .15 * math.cos(a)) + (1 - k) * .72), (14, 28, 0))
fl(r, pen)
sc = grp(at=(-2.42, .72, 0)); box(.66, .06, .46, dark, (0, 0, 1.24), sc, bv=.02); box(.60, .02, .40, plain('scr', (.02, .32, .30), .4, emit=.6), (0, -.035, 1.24), sc, bv=0); box(.06, .05, 1.0, brass, (0, 0, .55), sc, bv=.01)
for w_, h_, x_, z_ in ((.46, .012, 0, .12), (.46, .012, 0, -.12), (.012, .24, -.23, 0), (.012, .24, .23, 0), (.012, .24, .02, 0), (.24, .012, -.10, .02)): box(w_, .01, h_, plain('ln', (.8, 1, .95), .5, emit=1.2), (x_, -.05, 1.24 + z_), sc, bv=0)
# ---------- 3. Raspil: arra
n, pts = 20, []
for i in range(n): t = math.tau * i / n; pts += [(.37 * math.cos(t), .37 * math.sin(t)), (.44 * math.cos(t + .1), .44 * math.sin(t + .1)), (.37 * math.cos(t + .2), .37 * math.sin(t + .2))]
sw = grp(); bl = grp(sw); ext(pts, .025, steel, par=bl, bv=.004); cyl(.14, .07, red, par=bl, rot=(90, 0, 0), bv=.015); cyl(.055, .12, brass, par=bl, rot=(90, 0, 0), bv=.012)
for i in range(5): t = rad(72 * i); cyl(.022, .035, dark, (.25 * math.cos(t), 0, .25 * math.sin(t)), bl, (90, 0, 0), .002)
box(.16, .16, .66, dark, (0, .16, .36), sw, bv=.03); box(.20, .20, .06, brass, (0, .16, .10), sw, bv=.015)
fl(sw, lambda t: ((-.27 + .54 * sm((t - .10) / .26) * (1 - sm((t - .5) / .4)), -.24, BZ + 1.02 - .42 * bump(t, .0, .10, .36, .47)), (0, 0, 0))); fl(bl, lambda t: ((0, 0, 0), (0, -360 * 3 * t, 0)))
box(2 - .78, .14, .10, walnutH, (0, .02, 1.86), bv=.02); box(1.0, .10, .72, walnut, (-.36, .95, .36), bv=.02)
for k in range(5): box(.11, .05, 1.1 - k * .09, (walnut, oak)[k % 2], (-.72 + k * .15, .86, .60), rot=(-8, 0, 0), bv=.006)
# ---------- 4. Seh: qo'l eshik olib keladi
arm = grp(); cyl(.030, 1.4, steel, (0, 0, .86), arm, bv=.004); box(.60, .09, .07, dark, (0, 0, .13), arm, bv=.02); [cyl(.045, .06, brass, (x, -.02, .08), arm, bv=.01) for x in (-.18, .18)]; box(.20, .18, .22, red, (0, .0, .28), arm, bv=.04)
fl(arm, lambda t: ((2, -.52, BZ + .86 + (dz(t) if t < .29 or t > .73 else 1.05 * sm((t - .30) / .2) + sm((t - .52) / .2))), (0, 0, 0)))
rk = grp(at=(2.42, .84, 0)); box(.70, .34, .05, walnutH, (0, 0, .92), rk, bv=.01); box(.70, .34, .05, walnutH, (0, 0, 1.32), rk, bv=.01); [box(.04, .30, 1.34, brass, (x, 0, .67), rk, bv=.008) for x in (-.33, .33)]
for k, (x, m, s) in enumerate(((-.20, red, 1), (0, teal, .8), (.19, cream, 1))): cyl(.075, .20 * s, m, (x, -.03, .945 + .10 * s), rk, bv=.01); cyl(.078, .02, brass, (x, -.03, .95 + .20 * s), rk, bv=.004)
for k in range(3): cyl(.06, .15, (oak, red, brass)[k], (-.20 + k * .19, -.03, 1.42), rk, bv=.01)
# ---------- 5. Ustanovka: tayyor xona
wn = grp(at=(3.62, 1.30, 1.42)); box(.80, .08, .74, cream, (0, 0, 0), wn, bv=.02); box(.70, .02, .64, plain('sky', (.95, .50, .26), .5, emit=1.1), (0, -.045, 0), wn, bv=0); box(.03, .04, .66, cream, (0, -.05, 0), wn, bv=.004); box(.72, .04, .03, cream, (0, -.05, .06), wn, bv=.004)
def load(a, at, s, rot=0):
    with bpy.data.libraries.load(f'{HERE}/mod/{a}/{a}.blend') as (f, t): t.objects = f.objects
    g = grp(at=at, rot=(0, 0, rot)); g.scale = (s,) * 3
    for o in t.objects:
        if o and o.type == 'MESH':
            col.objects.link(o)
            if not o.parent: o.parent = g
    return g
try: load('potted_plant_04', (3.42, .70, .62), 1.7); box(.42, .40, .62, walnut, (3.42, .72, .31), bv=.02)
except Exception as e: print('gul yoq', e)
# ---------- chiroqlar
glow = plain('glow', WARM, .4, emit=12)
for x in X:
    cyl(.006, .5, dark, (x + .02, -.15, 2.40), bv=0, n=10); lathe([(.05, .20), (.07, .17), (.20, .02), (.215, 0), (.20, 0), (.06, .15), (0, .16)], red, (x + .02, -.15, 1.98)); ball(.065, glow, (x + .02, -.15, 2.0))
    l = area((x + .02, -.45, 1.94), (x, -.2, .6), .22, 30, WARM)
area((-3, -6, 5), (0, 0, .6), 5, 300, (1, .94, .86), 3); area((5, -5, 3), (1, 0, .6), 4, 90, (.72, .88, 1), 3); area((0, 1.0, 3.2), (0, .9, 0), 10, 34, WARM, .5)
W = bpy.data.worlds.new('w'); S.world = W; W.use_nodes = True; W.node_tree.nodes['Background'].inputs[0].default_value = (.5, .65, .75, 1); W.node_tree.nodes['Background'].inputs[1].default_value = .10
# ---------- kamera: ortografik (bekatlar bir xil bo'lakka to'g'ri tushadi)
cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = 10; co = bpy.data.objects.new('c', cam); col.objects.link(co); S.camera = co
co.rotation_euler = (rad(90 - 17), 0, 0); co.location = (0, -.3 - 12 * math.cos(rad(17)), 1.14 + 12 * math.sin(rad(17)))
# ---------- harakat
for f in range(-1, N + 2):
    t = (f % N) / N; S.frame_set(f)
    for o, fn in anim:
        p, r = fn(t); o.location = p; o.rotation_euler = [rad(a) for a in r]; o.keyframe_insert('location', frame=f); o.keyframe_insert('rotation_euler', frame=f)
    tp.scale = tapeS(t); tp.keyframe_insert('scale', frame=f)
for a in bpy.data.actions:
    for fc in a.fcurves:
        ks = fc.keyframe_points                        # sakrash (darvoza ichida, kadrdan tashqarida) xira iz qoldirmasin
        for i, k in enumerate(ks): k.interpolation = 'CONSTANT' if fc.data_path == 'location' and i + 1 < len(ks) and abs(ks[i + 1].co[1] - k.co[1]) > .5 else 'LINEAR'
        if fc.data_path == 'rotation_euler':           # 360 -> 0 sakrashi xira bo'lib chiqmasin
            ks = fc.keyframe_points; off = 0
            for i in range(1, len(ks)):
                v = ks[i].co[1] + off; pv = ks[i - 1].co[1]
                while v - pv > math.pi: v -= math.tau; off -= math.tau
                while v - pv < -math.pi: v += math.tau; off += math.tau
                ks[i].co[1] = v
setup(spp, 2100, 504, False, .25, 'None', 6); S.view_settings.view_transform = 'Khronos PBR Neutral'; S.render.resolution_percentage = pct; S.render.use_motion_blur = True; S.render.motion_blur_shutter = .35; S.render.fps = 30
os.makedirs(out, exist_ok=True)
fs = range(*[int(v) + i for i, v in enumerate(fr.split('-'))]) if '-' in fr else [int(v) for v in fr.split(',')]
for f in fs:
    fn = f'{HERE}/{out}/{f:03d}.png'
    if os.path.exists(fn) and '-' in fr: continue
    t0 = time.time(); S.frame_set(f); S.render.use_motion_blur = f != 88  # 88 — buyumlar almashadigan kadr, xiralik iz qoldirardi
    S.render.filepath = fn; bpy.ops.render.render(write_still=True); print('KADR', f, round(time.time() - t0, 1), flush=True)

"""Paneldagi 3D buyumlar (menyu, sahifa boshi, ko'rsatkichlar, bosqichlar). python objects.py NOMLAR|all PAPKA NAMUNA [KADR]
Har buyum 25 kadr: -36..+36 daraja buriladi (12-kadr — to'g'ri turgani). So'ng: python pack3d.py PAPKA ../src/assets/obj"""
import sys, time
from kit import *
names, out = sys.argv[1:3]; spp = int(sys.argv[3]) if len(sys.argv) > 3 else 48; only = int(sys.argv[4]) if len(sys.argv) > 4 else None
N = 25; PX = 208

def person(g, x, y, s, body, head=cream):
    p = grp(g, (x, y, -0.72)); p.scale = (s,) * 3
    lathe([(0, 0), (.36, 0), (.40, .04), (.405, .12), (.385, .34), (.33, .56), (.24, .72), (.13, .80), (0, .83)], body, par=p)
    ball(.245, head, (0, 0, 1.03), p); torus(.135, .028, brass, (0, 0, .80), p); return p
def O_me(g): person(g, 0, 0, 1.18, red)
def O_employees(g): person(g, -.50, .24, .92, walnut); person(g, .50, .24, .92, teal); person(g, 0, -.18, 1.08, red)
def O_overview(g):
    a = grp(g, rot=(90, 0, 0)); cyl(.82, .30, walnut, par=a, bv=.05); torus(.75, .06, brass, (0, 0, .15), a); cyl(.72, .02, cream, (0, 0, .155), a)
    for i, m in enumerate((teal, teal, brass, red)):
        t0 = 215 - i * 63; ext(circ(.60, t0 - 58, t0, 14) + circ(.40, t0, t0 - 58, 14), .05, m, (0, 0, .175), a, (-90, 0, 0), .01)
    n = grp(a, (0, 0, .24), (0, 0, 50)); ext([(-.16, -.05), (-.16, .05), (.52, .012), (.52, -.012)], .05, dark, par=n, rot=(-90, 0, 0), bv=.01); cyl(.12, .12, brass, (0, 0, 0), n, bv=.03)
def O_orders(g):
    for i, m in enumerate((cream, walnut, red)):
        x = -.56 + i * .56; h = .42 + i * .40
        box(.48, .52, h, m, (x, 0, -.74 + h / 2), g, bv=.045); box(.16, .03, .035, brass, (x, -.275, -.74 + h - .15), g, bv=.012)
    ball(.12, brass, (.56, 0, .62), g)
def O_departments(g):
    w, d = 1.36, .74; box(w, d, .62, cream, (0, 0, -.40), g, bv=.03)
    for i in range(3):
        x = -w / 2 + i * w / 3; ext([(x, -.09), (x + w / 3, -.09), (x + w / 3, .02), (x, .30)], d, red, par=g, bv=.02)
    box(.20, .20, .95, walnut, (.50, .12, .28), g, bv=.02); box(.25, .25, .07, brass, (.50, .12, .78), g)
    for x in (-.46, -.12): box(.22, .04, .20, dark, (x, -d / 2 - .005, -.34), g, bv=.015); box(.26, .03, .035, brass, (x, -d / 2 - .015, -.455), g, bv=.01)
    box(.30, .05, .42, walnut, (.36, -d / 2 - .005, -.50), g, bv=.015); box(1.56, .94, .07, walnutH, (0, 0, -.74), g)
def door(g, m, w=.92, h=1.36, d=.10):
    box(w, d, h, m, par=g, bv=.03)
    for s in (1, -1): f = ext(rrect(w - .24, h - .24, .02, 3), .03, m, (0, s * -d / 2, 0), g, bv=.012)
def O_packing(g):
    p = grp(g, rot=(0, -7, 0)); p.scale = (1.12,) * 3; door(p, red)
    for x in (-1, 1):
        for z in (-1, 1): box(.20, .15, .20, card, (x * .385, 0, z * .605), p, bv=.02)
    box(.95, .12, .11, cream, (0, 0, .06), p, bv=.008); cyl(.032, .30, brass, (.33, -.10, -.26), p, bv=.02)
def carton(g, open_=False):
    w, d, h = 1.16, .98, .80; z = -.24
    if not open_:
        box(w, d, h, card, (0, 0, z), g, bv=.02); box(.20, d + .012, h + .012, tape, (0, 0, z), g, bv=.02); box(w * .30, .01, .24, paper, (.33, -d / 2 - .004, z - .16), g, bv=0)
        for i in range(3): box(.20 - i * .05, .01, .025, dark, (.33 - i * .025, -d / 2 - .012, z - .09 - i * .06), g, bv=0)
    else:
        t = .035
        for s in (-1, 1): box(t, d, h, card, (s * (w - t) / 2, 0, z), g, bv=.01); box(w, t, h, card, (0, s * (d - t) / 2, z), g, bv=.01)
        box(w, d, t, card, (0, 0, z - h / 2 + t), g, bv=.01)
        for s in (-1, 1):
            q = grp(g, (s * w / 2, 0, z + h / 2), (0, s * 38, 0)); box(.44, d, t, card, (s * .22, 0, 0), q, bv=.01)
            q = grp(g, (0, s * d / 2, z + h / 2), (-s * 48, 0, 0)); box(w, .40, t, card, (0, s * .20, 0), q, bv=.01)
def O_korpus(g): carton(g)
def O_empty(g): carton(g, True)
def shield(k): return [(x * k, z * k) for x, z in [(0, .86), (.34, .72), (.70, .66), (.70, .10), (.62, -.24), (.40, -.56), (0, -.84), (-.40, -.56), (-.62, -.24), (-.70, .10), (-.70, .66), (-.34, .72)]]
def O_claims(g):
    ext(shield(1), .22, brass, par=g, bv=.05); ext(shield(.86), .29, red, par=g, bv=.04)
    ext([(-.10, .42), (.10, .42), (.065, -.12), (-.065, -.12)], .36, cream, par=g, bv=.025); cyl(.10, .36, cream, (0, 0, -.32), g, (90, 0, 0), .03)
def sheet(g, w, h, m, z=0): return ext(rrect(w, h, .05, 4), .05, m, (0, 0, z), g, bv=.012)
def O_tasks(g):
    for i, a in ((2, -14), (1, 7)): q = grp(g, (0, .14 * i, 0), (0, a, 0)); sheet(q, 1.04, 1.30, (paper, cream, walnut)[i])
    q = grp(g); sheet(q, 1.04, 1.30, paper)
    for i in range(3):
        z = .36 - i * .34; box(.17, .05, .17, (teal, teal, red)[i], (-.33, -.04, z), q, bv=.02); box(.50, .03, .06, dark, (.12, -.03, z), q, bv=.012)
    p = grp(g, (.52, -.20, -.28), (0, 24, 0)); cyl(.075, .84, red, (0, 0, .14), p, n=6, bv=.005); lathe([(.075, 0), (.018, -.19), (0, -.21)], oak, (0, 0, -.28), p, n=24); cyl(.08, .09, brass, (0, 0, .58), p); cyl(.075, .10, cream, (0, 0, .66), p, bv=.03)
def O_checklist(g):
    ext(rrect(1.12, 1.44, .10), .12, walnut, par=g, bv=.03); ext(rrect(.92, 1.18, .03, 3), .04, paper, (0, -.075, -.05), g, bv=.008)
    ext(rrect(.46, .20, .05, 4), .12, brass, (0, -.10, .66), g, bv=.025); torus(.09, .028, brass, (0, -.10, .80), g, (90, 0, 0)); tick(.86, teal, (0, -.16, -.10), g, d=.13, w=.19)
def O_users(g):
    p = grp(g, rot=(0, 38, 0)); q = grp(p, (0, 0, .42)); torus(.30, .085, brass, par=q, rot=(90, 0, 0)); cyl(.045, .0001 + .16, brass, (0, 0, -.40), q)
    cyl(.07, 1.02, brass, (0, 0, -.42), p, bv=.03); torus(.085, .03, brass, (0, 0, .06), p); torus(.085, .03, brass, (0, 0, -.04), p)
    for z, w in ((-.62, .26), (-.82, .34)): box(w, .09, .12, brass, (w / 2 + .02, 0, z), p, bv=.02)
    t = grp(p, (-.24, -.12, .60), (0, -52, 0)); ext(rrect(.44, .70, .10), .09, red, (0, 0, -.40), t, bv=.025); torus(.10, .02, brass, (0, 0, -.02), t, (90, 0, 0))
def gear(g, R, n, m, d, hole, at=(0, 0, 0), rot=0):
    pts = []
    for i in range(n):
        for a, r in ((-.32, R * .80), (-.20, R), (.20, R), (.32, R * .80)): t = math.tau * (i + a) / n; pts.append((r * math.cos(t), r * math.sin(t)))
    q = grp(g, at, (0, rot, 0)); ext(pts, d, m, par=q, bv=.02); torus(hole * 1.5, .04, m, (0, -d / 2, 0), q, (90, 0, 0)); cyl(hole, d + .05, dark, par=q, rot=(90, 0, 0)); return q
def O_settings(g): gear(g, .66, 10, brass, .24, .20, (-.20, 0, .16)); gear(g, .43, 8, walnut, .22, .13, (.50, -.08, -.47), 14)
def O_audit(g):
    a = grp(g, rot=(90, 0, 0)); cyl(.80, .30, walnut, par=a, bv=.05); cyl(.66, .02, cream, (0, 0, .155), a); torus(.68, .05, brass, (0, 0, .15), a)
    for i in range(12): t = i * 30; box(.13 if i % 3 == 0 else .06, .035, .03, dark, (.53 * math.cos(rad(t)), .53 * math.sin(rad(t)), .17), a, (0, 0, t), .006)
    for t, l, m, z in ((150, .32, dark, .20), (62, .46, red, .24)): q = grp(a, (0, 0, z), (0, 0, t)); box(l, .055, .03, m, (l / 2 - .06, 0, 0), q, bv=.012)
    cyl(.07, .14, brass, (0, 0, .21), a, bv=.02)
def O_profile(g):
    ext(rrect(1.36, .94, .11), .09, cream, (0, 0, -.12), g, bv=.025); ext(rrect(1.36, .24, .06, 4), .10, red, (0, -.004, .235), g, bv=.02)
    ext(circ(.20), .05, walnut, (-.38, -.05, -.05), g, bv=.015); ext([(-.27, -.20), (-.20, .02), (-.08, .10), (.08, .10), (.20, .02), (.27, -.20)], .05, walnut, (-.38, -.05, -.32), g, bv=.015)
    for i, w in enumerate((.56, .40, .48)): box(w, .03, .07, (dark, walnut, walnut)[i], (.04 + w / 2, -.055, -.04 - i * .17), g, bv=.015)
    box(.30, .14, .12, brass, (0, 0, .40), g, bv=.025); wire([(-.08, 0, .44), (-.30, .02, .86), (0, .02, 1.02), (.30, .02, .86), (.08, 0, .44)], .035, teal, g)
def O_ontime(g):
    a = grp(g, (0, 0, -.12), (90, 0, 0)); cyl(.70, .26, red, par=a, bv=.06); torus(.60, .05, brass, (0, 0, .12), a); cyl(.57, .02, cream, (0, 0, .13), a)
    for i in range(12): t = i * 30; box(.10 if i % 3 == 0 else .05, .03, .03, dark, (.46 * math.cos(rad(t)), .46 * math.sin(rad(t)), .145), a, (0, 0, t), .005)
    q = grp(a, (0, 0, .18), (0, 0, 56)); box(.46, .05, .03, teal, (.17, 0, 0), q, bv=.012); cyl(.06, .10, brass, (0, 0, .18), a, bv=.02)
    cyl(.09, .20, brass, (0, 0, .64), g); cyl(.15, .15, brass, (0, 0, .78), g, bv=.03)
    for s in (-1, 1): q = grp(g, (0, 0, -.12), (0, s * 40, 0)); cyl(.07, .16, brass, (0, 0, .76), q, bv=.02)
def O_late(g):
    for z in (-.74, .74): cyl(.52, .13, walnut, (0, 0, z), g, bv=.04); torus(.50, .03, brass, (0, 0, z - .07 * (1 if z > 0 else -1)), g)
    for i in range(3): t = rad(90 + 120 * i); cyl(.045, 1.36, brass, (.43 * math.cos(t), .43 * math.sin(t), 0), g)
    lathe([(.0, -.66), (.34, -.66), (.36, -.50), (.28, -.26), (.07, -.05), (.05, 0), (.07, .05), (.28, .26), (.36, .50), (.34, .66), (0, .66)], glass, par=g)
    lathe([(0, -.64), (.31, -.64), (.32, -.52), (.20, -.38), (0, -.26)], red, par=g); lathe([(0, .02), (.05, .07), (.23, .26), (.25, .32), (0, .30)], red, par=g); cyl(.014, .40, red, (0, 0, -.14), g, bv=0)
def star(R, r, n=5): return [(q * math.cos(rad(90 + i * 180 / n)), q * math.sin(rad(90 + i * 180 / n))) for i in range(2 * n) for q in [R if i % 2 == 0 else r]]
def O_ball(g):
    for s in (-1, 1): ext([(s * .02, .0), (s * .34, .0), (s * .58, .92), (s * .24, .92)], .06, red if s > 0 else teal, (0, .03 * s + .04, .02), g, bv=.012)
    a = grp(g, (0, -.05, -.26)); cyl(.56, .16, brass, par=a, rot=(90, 0, 0), bv=.04); torus(.48, .045, brass, (0, -.08, 0), a, (90, 0, 0)); ext(star(.34, .15), .10, red, (0, -.09, 0), a, bv=.02)
def O_trello(g):
    ext(rrect(1.50, 1.20, .10), .12, walnut, par=g, bv=.03)
    for i, (ms, x) in enumerate((((cream, red, cream), -.46), ((cream, cream), 0), ((teal,), .46))):
        for j, m in enumerate(ms): box(.36, .07, .26, m, (x, -.09, .38 - j * .33), g, bv=.03)
def O_good(g):
    cyl(.80, .22, teal, par=g, rot=(90, 0, 0), bv=.07); torus(.70, .04, brass, (0, -.11, 0), g, (90, 0, 0)); tick(1.02, cream, (0, -.15, -.02), g, d=.14, w=.21)
def O_lock(g):
    box(1.10, .46, .84, red, (0, 0, -.32), g, bv=.09); wire([(-.32, 0, .05), (-.32, 0, .42), (-.30, 0, .72), (0, 0, .84), (.30, 0, .72), (.32, 0, .42), (.32, 0, .05)], .085, steel, g)
    cyl(.17, .06, brass, (0, -.23, -.28), g, (90, 0, 0)); cyl(.06, .08, dark, (0, -.24, -.24), g, (90, 0, 0)); box(.06, .08, .18, dark, (0, -.24, -.34), g, bv=.01)
# --- ishlab chiqarish bosqichlari
def O_kontrol(g):
    a = grp(g, (-.14, 0, .04)); ext(rrect(1.06, 1.02, .30), .52, red, par=a, bv=.07); cyl(.34, .56, brass, par=a, rot=(90, 0, 0), bv=.04); cyl(.25, .60, dark, par=a, rot=(90, 0, 0), bv=.03)
    box(.92, .30, .025, cream, (.50, 0, -.40), a, bv=.006); box(.05, .32, .20, brass, (.96, 0, -.45), a, bv=.01)
    for i in range(5): box(.018, .16 if i % 2 else .24, .012, dark, (.48 + i * .10, -.04, -.384), a, bv=0)
def O_kroy(g):
    q = grp(g, (0, .06, 0), (0, -6, 0)); ext(rrect(1.34, 1.04, .02, 3), .05, teal, par=q, bv=.008)
    def line(w, h, x, z): box(w, .02, h, cream, (x, -.035, z), q, bv=0)
    for w, h, x, z in ((1.14, .028, 0, .42), (1.14, .028, 0, -.42), (.028, .84, -.57, 0), (.028, .84, .57, 0), (.028, .84, .08, 0), (.66, .028, -.24, .02), (.50, .028, .33, -.16)): line(w, h, x, z)
    cyl(.10, 1.40, cream, (0, -.02, .56), q, (0, 90, 0), .02)
    p = grp(g, (.40, -.20, -.30), (0, 32, 0)); cyl(.07, .80, brass, (0, 0, .20), p, n=6, bv=.005); lathe([(.07, 0), (.016, -.17), (0, -.19)], oak, (0, 0, -.20), p, n=24); cyl(.075, .12, red, (0, 0, .62), p, bv=.03)
def O_raspil(g):
    n, pts = 20, []
    for i in range(n): t = math.tau * i / n; pts += [(.74 * math.cos(t), .74 * math.sin(t)), (.88 * math.cos(t + .10), .88 * math.sin(t + .10)), (.74 * math.cos(t + .20), .74 * math.sin(t + .20))]
    q = grp(g, (0, 0, .10)); ext(pts, .07, steel, par=q, bv=.01); cyl(.30, .13, red, par=q, rot=(90, 0, 0), bv=.03); cyl(.12, .22, brass, par=q, rot=(90, 0, 0), bv=.03)
    for i in range(5): t = rad(72 * i + 20); cyl(.045, .09, dark, (.50 * math.cos(t), 0, .50 * math.sin(t)), q, (90, 0, 0), .005)
    box(1.70, .52, .20, walnutH, (0, .0, -.70), g, bv=.03)
def cabinet(g, doors=True):
    w, d, h, t = 1.10, .56, 1.42, .06
    for s in (-1, 1): box(t, d, h, walnut, (s * (w - t) / 2, 0, 0), g, bv=.012)
    for z in (-h / 2 + t / 2, h / 2 - t / 2): box(w, d, t, walnutH, (0, 0, z), g, bv=.012)
    box(w - .02, .03, h - .02, oak, (0, d / 2 - .03, 0), g, bv=0); box(t, d - .06, h - .1, walnut, (0, .02, 0), g, bv=.01)
    for z in (-.22, .22): box(.48, d - .08, .04, oakH, (.27, .02, z), g, bv=.008)
def O_seh(g):
    cabinet(g); q = grp(g, (-.55, -.29, 0), (0, 0, -52)); box(.54, .05, 1.38, red, (.27, 0, 0), q, bv=.015); cyl(.022, .30, brass, (.46, -.06, 0), q)
    for z in (.44, 0, -.48): box(.20, .22, .20, (cream, brass, teal)[[.44, 0, -.48].index(z)], (.27, -.02, z), g, bv=.03)
def O_ust(g):
    box(1.02, .74, .84, cream, (.24, 0, .04), g, bv=.05); box(1.03, .75, .12, red, (.24, 0, -.14), g, bv=.03)
    ext([(-.86, -.42), (-.30, -.42), (-.30, .30), (-.56, .30), (-.80, -.02), (-.86, -.08)], .70, red, par=g, bv=.045)
    ext([(-.72, -.02), (-.38, -.02), (-.38, .20), (-.54, .20)], .72, dark, par=g, bv=.015); box(1.66, .60, .10, dark, (-.04, 0, -.44), g)
    for x in (-.54, .42):
        for s in (-1, 1): cyl(.20, .14, dark, (x, s * .33, -.50), g, (90, 0, 0), .04); cyl(.09, .16, brass, (x, s * .33, -.50), g, (90, 0, 0), .02)
    box(.05, .5, .08, brass, (-.88, 0, -.30), g, bv=.02)

ALL = [k[2:] for k in list(globals()) if k.startswith('O_')]
todo = ALL if names == 'all' else names.split(',')
cam = bpy.data.cameras.new('c'); cam.lens = 85; co = bpy.data.objects.new('c', cam); col.objects.link(co); S.camera = co
co.location = (0, -7.4, 1.95); co.rotation_euler = (Vector((0, 0, .0)) - co.location).to_track_quat('-Z', 'Y').to_euler(); cam.sensor_width = 24
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.85, .92, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .55
area((-3.2, -4.2, 4.6), (0, 0, 0), 2.4, 620, (1, .93, .84)); area((4.2, -2.0, 1.6), (0, 0, 0), 2.0, 200, (1, .80, .60)); area((1.0, 4.0, 3.2), (0, 0, .2), 2.4, 420, (.80, .92, 1)); area((0, -5, -2.4), (0, 0, 0), 3, 60, (1, .85, .7))
setup(spp, PX, PX, True, -.12, 'None')
S.view_settings.view_transform = 'Khronos PBR Neutral'
os.makedirs(out, exist_ok=True); t0 = time.time()
for nm in todo:
    before = set(bpy.data.objects); g = grp(rot=(0, 0, 0)); g.scale = (.88,) * 3; globals()['O_' + nm](g)
    for i in ([only] if only is not None else range(N)):
        g.rotation_euler = (0, 0, rad(-20 + (i - 12) * 3)); S.render.filepath = f'{HERE}/{out}/{nm}-{i:02d}.png'
        if not os.path.exists(S.render.filepath): bpy.ops.render.render(write_still=True)
    for o in set(bpy.data.objects) - before: bpy.data.objects.remove(o, do_unlink=True)
    print('TAYYOR', nm, round(time.time() - t0, 1), flush=True)

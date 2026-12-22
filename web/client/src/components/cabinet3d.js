/*
 * Kirish sahifasidagi 3D shkaf (2026-12-22, user: "kirish qismini maksimal darajada chiroyli, kreativ qil").
 * Taxtalar uchib kelib shkafga yig'iladi; login/parol yozilgan sari eshik tirqishidan yorug'lik chiqadi (light 0..1);
 * parol noto'g'ri — qulflangan eshik qaltiraydi (knock); to'g'ri — eshiklar ochiladi, kamera ichkariga kiradi (open).
 * Faqat Login.jsx dinamik import qiladi — three panelning qolgan qismiga yuklanmaydi. WebGL yo'q bo'lsa createCabinet
 * xato beradi, Login 3D'siz ishlayveradi. Hech narsa qimirlamasa kadr chizilmaydi (batareya).
 */
import {
  ACESFilmicToneMapping, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DirectionalLight, DoubleSide, Float32BufferAttribute,
  Group, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry,
  PMREMGenerator, PointLight, MirroredRepeatWrapping, Scene, SphereGeometry, SRGBColorSpace, TextureLoader, Vector3, WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// O'lchamlar (≈ metr): shkaf poldan boshlanadi, markazi x = 0
const W = 2.5, H = 3, D = 0.8, T = 0.05;
const BASE = 0.72; // tortmalar ustki chizig'i
const SPLIT = 0.45; // eshikli qism | ochiq tokchalar
const DOOR = (SPLIT + W / 2) / 2; // bitta eshik eni
const AJAR = 0.34; // parol to'liq yozilganda eshik shuncha (radian) ochiq turadi
const ease = (t) => 1 - (1 - t) ** 4;
const clamp01 = (t) => Math.min(1, Math.max(0, t));

/** Yog'och tolasi: tik cho'zilgan shovqin. */
function woodTexture(dark, light, seed) {
  const w = 512, h = 512;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(w, h);
  const rnd = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453; return s - Math.floor(s); };
  const noise = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), u = MathUtils.smoothstep(x - xi, 0, 1), v = MathUtils.smoothstep(y - yi, 0, 1);
    return MathUtils.lerp(MathUtils.lerp(rnd(xi, yi), rnd(xi + 1, yi), u), MathUtils.lerp(rnd(xi, yi + 1), rnd(xi + 1, yi + 1), u), v);
  };
  const a = new Color(dark).convertLinearToSRGB(), b = new Color(light).convertLinearToSRGB();
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const bend = noise(x / 90, y / 210) * 5;
      const ring = 0.5 + 0.5 * Math.sin((x / 34 + bend) * 2.4);
      const fibre = noise(x / 1.6, y / 70);
      const k = clamp01(0.2 + ring * 0.38 + fibre * 0.42);
      const i = (y * w + x) * 4;
      img.data[i] = 255 * MathUtils.lerp(a.r, b.r, k);
      img.data[i + 1] = 255 * MathUtils.lerp(a.g, b.g, k);
      img.data[i + 2] = 255 * MathUtils.lerp(a.b, b.b, k);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new CanvasTexture(cv);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = MirroredRepeatWrapping; tex.wrapT = MirroredRepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** Pol va devor bitta egilgan sirt — burchak chizig'i yo'q. */
function backdrop(material) {
  const rows = [];
  for (let z = 9; z >= -0.6; z -= 0.6) rows.push([0, z]);
  const R = 1.6;
  for (let i = 1; i <= 16; i += 1) { const a = (i / 16) * Math.PI / 2; rows.push([R - R * Math.cos(a), -0.6 - R * Math.sin(a)]); }
  rows.push([14, -0.6 - R]);
  const pos = [], idx = [];
  rows.forEach(([y, z], i) => {
    pos.push(-16, y, z, 16, y, z);
    if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new Mesh(g, material);
  m.receiveShadow = true;
  return m;
}

export function createCabinet(canvas, { still = false } = {}) {
  const phone = window.innerWidth < 1024;
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, phone ? 1.75 : 2));

  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.16;
  pmrem.dispose();
  const camera = new PerspectiveCamera(26, 1, 0.1, 60);

  // --- materiallar: shpon (to'q yong'oq), ichi och eman, qizil kraska, jez
  const veneerMap = woodTexture('#4a2c1b', '#9a6a43', 1);
  const veneer = new MeshStandardMaterial({ map: veneerMap, roughness: 0.5 });
  const oak = new MeshStandardMaterial({ map: woodTexture('#a07a50', '#d9b88a', 5), roughness: 0.6 });
  const lacquer = new MeshStandardMaterial({ color: '#c00808', roughness: 0.3, envMapIntensity: 2.6 });
  const brass = new MeshStandardMaterial({ color: '#d8b06a', metalness: 1, roughness: 0.28, envMapIntensity: 5 });
  const dark = new MeshStandardMaterial({ color: '#0d1214', roughness: 0.7 });
  const clay = new MeshStandardMaterial({ color: '#d9d3c6', roughness: 0.85 });
  const teal = new MeshStandardMaterial({ color: '#1f6d63', roughness: 0.6 });
  const led = new MeshBasicMaterial({ color: '#000' });
  const wall = new MeshStandardMaterial({ color: '#35454a', roughness: 0.95, side: DoubleSide });
  scene.add(backdrop(wall));

  // --- yig'iladigan qismlar: uy o'rni + qayerdan uchib keladi + navbati
  const parts = [];
  const part = (obj, home, from, order, spin = [0, 0, 0]) => {
    obj.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    scene.add(obj);
    parts.push({ obj, home: new Vector3(...home), from: new Vector3(...from), spin, delay: order * 0.085 });
    return obj;
  };
  const board = (w, h, d, mat) => {
    const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(0.012, Math.min(w, h, d) / 3));
    const uv = g.attributes.uv; // tola hamma taxtada bir xil yiriklikda
    for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * Math.max(w, 0.3), uv.getY(i) * Math.max(h, d) * 0.45);
    return new Mesh(g, mat);
  };

  const inH = H - BASE;
  const midY = BASE + inH / 2;
  part(board(W - 0.12, 0.1, D - 0.12, dark), [0, 0.05, -0.02], [0, 0, 1.6], 0);
  part(board(W, T, D, veneer), [0, 0.1 + T / 2, 0], [0, 0.9, 1.1], 1, [0.5, 0, 0]);
  part(board(W, H - 0.1, 0.02, oak), [0, (H + 0.1) / 2, -D / 2 + 0.02], [0, 0.5, -1.2], 2);
  part(board(T, H - 0.1, D, veneer), [-W / 2 + T / 2, (H + 0.1) / 2, 0], [-1.5, 0.3, 0.2], 3, [0, 0.6, 0.1]);
  part(board(T, H - 0.1, D, veneer), [W / 2 - T / 2, (H + 0.1) / 2, 0], [1.5, 0.3, 0.2], 4, [0, -0.6, -0.1]);
  part(board(W - T * 2, T, D - 0.04, oak), [0, BASE, 0], [0, 0.4, 1.7], 5, [0.4, 0, 0]);
  part(board(T, inH, D - 0.04, oak), [SPLIT, midY, 0], [0, 2.1, 0.2], 6);
  const nicheW = W / 2 - T - SPLIT - T / 2;
  const nicheX = SPLIT + T / 2 + nicheW / 2;
  const step = inH / 4;
  [1, 2, 3].forEach((i) => part(board(nicheW, 0.035, D - 0.08, oak), [nicheX, BASE + step * i, 0], [0.9, 0.2 * i, 1.1], 7 + i, [0, 0, -0.4]));
  part(board(SPLIT + W / 2 - T, 0.035, D - 0.14, oak), [(SPLIT - W / 2 + T / 2) / 2, BASE + 0.62, -0.03], [-1.7, 0.2, 0.9], 8, [0, 0, 0.4]);
  part(board(W, T, D, veneer), [0, H - T / 2, 0], [0, 1.3, 0.3], 11, [-0.4, 0, 0]);

  // tortmalar: chapdagisi qizil kraska
  const drawer = (w, mat) => {
    const g = new Group();
    g.add(board(w, BASE - 0.1 - T - 0.02, 0.04, mat));
    const h = board(Math.min(w * 0.4, 0.5), 0.018, 0.03, brass);
    h.position.set(0, 0.17, 0.035);
    g.add(h);
    return g;
  };
  const drawerY = (0.1 + T + BASE) / 2 - 0.01;
  part(drawer(DOOR * 2 - 0.012, lacquer), [SPLIT - DOOR, drawerY, D / 2 + 0.02], [-0.4, 0, 2.2], 13);
  part(drawer(W / 2 - SPLIT - 0.012, veneer), [(W / 2 + SPLIT) / 2, drawerY, D / 2 + 0.02], [0.5, 0, 2.2], 14);

  // eshiklar: tik ariqchali shpon (reyka), oshiq-moshiq tashqi chetida
  const door = (side) => {
    const g = new Group();
    const dw = DOOR - 0.008, dh = inH - 0.012, n = 17, r = dw / n / 2;
    const cx = -side * dw / 2; // guruh markazi — oshiq-moshiq
    const slab = board(dw, dh, 0.035, veneer);
    slab.position.x = cx;
    const ribs = mergeGeometries(Array.from({ length: n }, (_, i) => {
      const c = new CylinderGeometry(r, r, dh - 0.01, 10, 1, true, -Math.PI / 2, Math.PI);
      const uv = c.attributes.uv;
      for (let k = 0; k < uv.count; k += 1) uv.setX(k, (i + uv.getX(k)) / n + (side > 0 ? 0.37 : 0));
      c.scale(1, 1, 0.75);
      c.translate(cx - dw / 2 + r * (2 * i + 1), 0, 0.017);
      return c;
    }));
    g.add(slab, new Mesh(ribs, veneer));
    const bar = board(0.02, 0.62, 0.02, brass);
    bar.position.set(-side * (dw - 0.055), 0, 0.075);
    const feet = [-0.25, 0.25].map((y) => { const f = board(0.014, 0.014, 0.05, brass); f.position.set(bar.position.x, y, 0.05); return f; });
    g.add(bar, ...feet);
    return g;
  };
  const doorZ = D / 2 + 0.018;
  const doorL = part(door(-1), [-W / 2, midY, doorZ], [-1.1, 0, 1.9], 16);
  const doorR = part(door(1), [SPLIT, midY, doorZ], [0.5, 0, 2.5], 17);

  // ichkarida: orqa devorda yorug' Melores belgisi
  const markMat = new MeshBasicMaterial({ transparent: true, opacity: 0, toneMapped: false });
  const mark = new Mesh(new PlaneGeometry(0.74, 0.85), markMat);
  mark.position.set(SPLIT - DOOR, BASE + 1.42, -D / 2 + 0.05);
  scene.add(mark);
  new TextureLoader().load('/mark-red.png', (t) => { t.colorSpace = SRGBColorSpace; markMat.map = t; markMat.needsUpdate = true; dirty = true; });

  // tokchadagi buyumlar
  const items = new Group();
  const shelfY = (i) => BASE + step * i + 0.02;
  const put = (mesh, x, y, z = 0.05) => { mesh.position.set(nicheX + x, y, z); items.add(mesh); return mesh; };
  [[0.05, 0.36, teal], [0.045, 0.32, clay], [0.06, 0.38, lacquer], [0.04, 0.3, clay]].reduce((x, [w, h, m]) => {
    put(board(w, h, 0.26, m), x + w / 2, shelfY(1) + h / 2); return x + w + 0.006;
  }, -0.27);
  const vase = put(new Mesh(new SphereGeometry(0.13, 32, 24), clay), 0.08, shelfY(2) + 0.12); vase.scale.y = 0.95;
  put(new Mesh(new CylinderGeometry(0.035, 0.05, 0.12, 24), clay), 0.08, shelfY(2) + 0.27);
  put(board(0.4, 0.05, 0.28, teal), 0, shelfY(3) + 0.025);
  put(board(0.34, 0.045, 0.25, clay), -0.01, shelfY(3) + 0.073);
  put(board(0.26, 0.24, 0.26, veneer), -0.06, BASE + 0.15);
  part(items, [0, 0, 0], [0.1, 0.9, 1.5], 15);

  // --- yorug'lik
  const key = new DirectionalLight('#ffeedb', 1.75);
  key.position.set(3.6, 5.2, 6.2); // o'ngdan: soya formaga emas, chapga tushadi
  key.target.position.set(0, 1.3, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(phone ? 1024 : 2048, phone ? 1024 : 2048);
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 16 });
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 9;
  const rim = new DirectionalLight('#7fc4cf', 0.7);
  rim.position.set(-5, 3, 1.5);
  const inside = new PointLight('#ffbe78', 0, 9, 1.6);
  inside.position.set(SPLIT - DOOR, H - 0.35, 0.12);
  inside.castShadow = true;
  inside.shadow.mapSize.set(phone ? 512 : 1024, phone ? 512 : 1024);
  inside.shadow.bias = -0.003; inside.shadow.radius = 4; inside.shadow.camera.near = 0.05;
  scene.add(key, key.target, rim, inside);
  const niches = [0, 1, 2, 3].map((i) => {
    const strip = new Mesh(new PlaneGeometry(nicheW - 0.06, 0.018), led);
    const y = BASE + step * (i + 1) - 0.03;
    strip.rotation.x = Math.PI / 2; strip.position.set(nicheX, y, 0.3);
    const l = new PointLight('#ffbe78', 0, 0.85, 1.2);
    l.position.set(nicheX, y - 0.07, 0.16);
    scene.add(strip, l);
    return l;
  });

  // --- holat
  let light = 0, lightTo = 0, knockAt = -9, openAt = 0, builtAt = null, dirty = true, raf = 0;
  const look = { x: 0, y: 0, tx: 0, ty: 0 };
  const base = { dist: 10, w: 1, h: 1, x: 0, y: 0 };
  let slow = 0, frames = 0, last = 0;
  const clock = () => performance.now() / 1000;

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // shkaf turadigan joy: katta ekranda formadan chapda, telefonda formaning tepasida
    const wide = w >= 1024;
    const box = wide ? { w: w - Math.min(w * 0.42, 600), h, cx: 0, cy: 0 } : { w, h: h * 0.46, cx: 0, cy: 0 };
    box.cx = box.w / 2; box.cy = wide ? h * 0.52 : h * 0.27;
    const perUnit = Math.min((box.h * (wide ? 0.7 : 0.8)) / H, (box.w * (wide ? 0.72 : 0.62)) / W); // 1 birlik necha piksel
    base.dist = h / perUnit / (2 * Math.tan(MathUtils.degToRad(camera.fov / 2)));
    Object.assign(base, { w, h, x: w / 2 - box.cx, y: h / 2 - box.cy });
    dirty = true;
  };
  const watcher = new ResizeObserver(resize);
  watcher.observe(canvas);

  const aim = new Vector3(), inner = new Vector3(SPLIT - DOOR, BASE + 1.42, 0.35);
  const frame = () => {
    raf = requestAnimationFrame(frame);
    if (document.hidden) return;
    const now = clock();
    if (builtAt === null) builtAt = still ? -99 : now + 0.45; // avval sochilgan holi ko'rinadi, keyin yig'iladi
    const t = now - builtAt;
    const building = t < 3;
    const knocking = now - knockAt < 0.9;
    const opening = openAt > 0;
    light = still ? lightTo : light + (lightTo - light) * 0.09;
    look.x += (look.tx - look.x) * 0.06; look.y += (look.ty - look.y) * 0.06;
    const lit = Math.abs(lightTo - light) > 0.002;
    const moved = Math.abs(look.tx - look.x) + Math.abs(look.ty - look.y) > 0.001;
    if (!(dirty || building || knocking || opening || lit || moved)) return;

    // Kuchsiz telefon: yig'ilish sekin chizilsa, bir marta aniqlikni tushiramiz
    if (building) {
      frames += 1;
      if (frames > 5 && now - last > 0.04) slow += 1;
      if (slow === 12) { renderer.setPixelRatio(1); resize(); }
      last = now;
    }

    parts.forEach((p) => {
      const k = 1 - ease(clamp01((t - p.delay) / 1.05));
      p.obj.position.copy(p.home).addScaledVector(p.from, k);
      p.obj.rotation.set(p.spin[0] * k, p.spin[1] * k, p.spin[2] * k);
    });
    const built = clamp01((t - 2.3) / 0.7);
    const o = opening ? clamp01((now - openAt) / 1.15) : 0;
    const swing = o * o * (3 - 2 * o);
    const kt = now - knockAt;
    const rattle = knocking ? Math.sin(kt * 46) * Math.exp(-kt * 5.5) * 0.035 : 0;
    const gap = Math.max(0, light * AJAR * built + rattle) + swing * 1.95;
    doorL.rotation.y -= gap;
    doorR.rotation.y += Math.max(0, light * AJAR * built - rattle) + swing * 1.95;

    const glow = (0.12 + light * 0.88) * built + swing * 1.6;
    inside.intensity = glow * 15;
    markMat.opacity = Math.min(1, glow);
    niches.forEach((l) => { l.intensity = built * (0.35 + light * 0.25); });
    led.color.set('#ffd9a6').multiplyScalar(built * (1.1 + light * 0.6));
    renderer.toneMappingExposure = 1.05 + swing * 0.5;

    const dive = opening ? clamp01((now - openAt - 0.35) / 1.15) ** 2 : 0;
    camera.setViewOffset(base.w, base.h, base.x * (1 - dive), base.y * (1 - dive), base.w, base.h);
    const yaw = (0.3 + look.x * 0.13) * (1 - swing), pitch = 0.1 - look.y * 0.05;
    camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(base.dist);
    aim.set(0, H / 2, 0);
    camera.position.add(aim);
    if (dive) { camera.position.lerp(inner, dive * 0.86); aim.lerp(inner, Math.min(1, dive * 1.6)).setZ(aim.z - dive); }
    camera.lookAt(aim);

    if (dirty || building || knocking || opening || lit) renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    dirty = false;
  };
  resize();
  frame();

  const point = (e) => { look.tx = (e.clientX / window.innerWidth) * 2 - 1; look.ty = (e.clientY / window.innerHeight) * 2 - 1; };
  if (!still && window.matchMedia('(hover: hover)').matches) window.addEventListener('pointermove', point, { passive: true });

  return {
    /** 0..1 — ichkaridagi chiroq va eshik tirqishi */
    light(v) { lightTo = clamp01(v); dirty = true; },
    knock() { if (!still) knockAt = clock(); },
    open() { openAt = clock(); lightTo = 1; },
    destroy() {
      cancelAnimationFrame(raf);
      watcher.disconnect();
      window.removeEventListener('pointermove', point);
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

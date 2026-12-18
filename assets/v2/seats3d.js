// The founding room: 100 chairs on Leo's paper. Scroll pulls the camera back from the first taken chair
// while the rest drop into rows. Chairs lift under the pointer. A new sale turns a chair and tags it.
// It only draws while something moves.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const N = 100;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const lerp = THREE.MathUtils.lerp;
const smooth = (t) => t * t * (3 - 2 * t);
const outBack = (t) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;

function chairShell() {
  const seat = new RoundedBoxGeometry(0.5, 0.07, 0.48, 3, 0.034);
  seat.translate(0, 0.46, 0);
  const back = new RoundedBoxGeometry(0.5, 0.36, 0.06, 3, 0.03);
  // Bend the back rest a little so it holds you.
  const p = back.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + p.getX(i) ** 2 * 0.55);
  back.computeVertexNormals();
  back.rotateX(-0.16);
  back.translate(0, 0.83, -0.25);
  return mergeGeometries([seat, back]);
}
function chairFrame() {
  const parts = [];
  const bar = (x1, y1, z1, x2, y2, z2, r = 0.017) => {
    const a = new THREE.Vector3(x1, y1, z1);
    const b = new THREE.Vector3(x2, y2, z2);
    const g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), 7);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
    g.translate((x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2);
    parts.push(g);
  };
  for (const s of [-1, 1]) {
    bar(s * 0.24, 0, 0.25, s * 0.19, 0.44, 0.17);
    bar(s * 0.24, 0, -0.27, s * 0.19, 0.44, -0.18);
    bar(s * 0.17, 0.44, -0.2, s * 0.17, 0.8, -0.27);
  }
  return mergeGeometries(parts);
}
async function tagTexture() {
  try { await document.fonts.load('400 92px Kalam', 'taken'); } catch (_) { /* falls back to a system hand */ }
  const c = document.createElement('canvas');
  c.width = 384; c.height = 208;
  const x = c.getContext('2d');
  x.fillStyle = '#fffaf0';
  x.beginPath(); x.roundRect ? x.roundRect(4, 4, 376, 200, 20) : x.rect(4, 4, 376, 200); x.fill();
  x.fillStyle = '#c1121f';
  x.font = '400 108px Kalam, cursive';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('taken', 192, 116);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export async function mountRoom({ canvas, stage, order }) {
  const small = window.innerWidth < 700;
  const dpr = window.devicePixelRatio || 1;
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(dpr, small ? 1.5 : 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 120);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd9cfc0, 2.1));
  const sun = new THREE.DirectionalLight(0xfff4e4, 2.4);
  sun.position.set(-7, 11, 4.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -8.5, right: 8.5, top: 8.5, bottom: -8.5, near: 1, far: 32 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 4;
  scene.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.ShadowMaterial({ color: 0x3a2d1c, opacity: 0.24 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const shell = new THREE.InstancedMesh(chairShell(), new THREE.MeshStandardMaterial({ roughness: 0.55 }), N);
  const frame = new THREE.InstancedMesh(chairFrame(), new THREE.MeshStandardMaterial({ color: 0x2a2630, roughness: 0.5 }), N);
  const tagGeo = new THREE.PlaneGeometry(0.34, 0.184);
  tagGeo.rotateZ(0.09);
  tagGeo.rotateX(-0.16);
  tagGeo.translate(0.01, 0.83, -0.175);
  const tag = new THREE.InstancedMesh(tagGeo, new THREE.MeshBasicMaterial({ map: await tagTexture(), alphaTest: 0.5, side: THREE.DoubleSide }), N);
  shell.castShadow = frame.castShadow = true;
  shell.receiveShadow = true;
  for (const m of [shell, frame, tag]) { m.frustumCulled = false; scene.add(m); }

  // The room: 10 rows of 10, gently curved, all facing the visitor.
  const first = order[0];
  const chairs = Array.from({ length: N }, (_, i) => {
    const col = i % 10;
    const row = Math.floor(i / 10);
    const x = (col - 4.5) * 0.98;
    return { x, z: (row - 4.5) * 1.08 + x * x * 0.045 - 0.4, ry: -x * 0.07, lift: 0, taken: 0, goal: 0, wobble: (i * 37 % 100) / 100 - 0.5 };
  });
  const home = chairs[first];
  let far = 0;
  chairs.forEach((c) => { c.d = Math.hypot(c.x - home.x, c.z - home.z); far = Math.max(far, c.d); });
  chairs.forEach((c) => { c.d = clamp01(c.d / far + c.wobble * 0.06); });

  const FREE = new THREE.Color('#2459e0');
  const FREE_HI = new THREE.Color('#5f8dff');
  const TAKEN = new THREE.Color('#1b1921');
  const color = new THREE.Color();
  const dummy = new THREE.Object3D();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);

  let goalP = 0;
  let p = 0;
  let dirty = true;
  let raf = 0;
  let visible = true;
  let last = 0;

  function place() {
    const q = clamp01((p - 0.1) / 0.62);
    chairs.forEach((c, i) => {
      // The first chair is already there; the rest land in a ring that spreads out from it.
      const t = i === first ? 1 : clamp01((q - c.d * 0.68) / 0.32);
      if (t <= 0) { shell.setMatrixAt(i, zero); frame.setMatrixAt(i, zero); tag.setMatrixAt(i, zero); return; }
      const land = outBack(t);
      const turn = smooth(c.taken);
      const hop = c.taken > 0 && c.taken < 1 ? Math.sin(c.taken * Math.PI) * 0.7 : 0;
      dummy.position.set(c.x, (1 - land) * 2.6 + c.lift * 0.42 + hop, c.z);
      dummy.rotation.set((1 - t) * 0.5 * c.wobble, c.ry + (1 - t) * c.wobble * 1.6 + turn * Math.PI * 2, 0);
      dummy.scale.setScalar(smooth(clamp01(t * 2.4)));
      dummy.updateMatrix();
      shell.setMatrixAt(i, dummy.matrix);
      frame.setMatrixAt(i, dummy.matrix);
      color.copy(FREE).lerp(FREE_HI, c.lift).lerp(TAKEN, turn);
      shell.setColorAt(i, color);
      dummy.scale.multiplyScalar(clamp01((c.taken - 0.6) / 0.4));
      dummy.updateMatrix();
      tag.setMatrixAt(i, c.taken > 0.6 ? dummy.matrix : zero);
    });
    for (const m of [shell, frame, tag]) m.instanceMatrix.needsUpdate = true;
    shell.instanceColor.needsUpdate = true;
  }

  const look = new THREE.Vector3();
  let w = 1;
  let h = 1;
  let wordsEnd = 0.45;
  function shoot() {
    const portrait = w / h < 0.9;
    const k = smooth(clamp01(p / 0.74));
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    // How far back the whole room fits into its part of the screen.
    const fitW = 6.1 / (tan * (w / h) * (portrait ? 0.96 : 0.53));
    const free = 1 - wordsEnd; // portrait: the part of the stage under the words
    const fitH = portrait ? 7 / (tan * free * 0.94) : 4.5 / (tan * 0.86);
    const wide = Math.max(fitW, fitH);
    const near = portrait ? 5.4 : 4.3;
    const dist = near * (wide / near) ** k; // even zoom, not a lurch at the end
    const az = lerp(0.5, portrait ? 0.16 : -0.22, k);
    const el = lerp(0.2, portrait ? 0.74 : 0.6, k);
    look.set(lerp(home.x, 0, k), lerp(0.56, 0.2, k), lerp(home.z, 0, k));
    camera.position.set(look.x + Math.sin(az) * Math.cos(el) * dist, look.y + Math.sin(el) * dist, look.z + Math.cos(az) * Math.cos(el) * dist);
    camera.lookAt(look);
    // Leave room for the words: left on wide screens, top on phones.
    camera.setViewOffset(w, h, portrait ? 0 : -w * 0.2, portrait ? -h * lerp(0.14, (wordsEnd + free * 0.5) - 0.5, k) : -h * 0.01, w, h);
  }

  function resize() {
    w = stage.clientWidth;
    h = stage.clientHeight;
    if (!w || !h) return;
    const words = stage.querySelector('.seats-count');
    wordsEnd = Math.min(0.7, (words.offsetTop + words.offsetHeight) / h + 0.02);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    wake();
  }

  // Pointer: chairs lift in a soft hill under the cursor; a tap sends one ripple through the room.
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.4);
  const at = new THREE.Vector3(99, 0, 99);
  let hover = false;
  let ripple = -1;
  const ripAt = new THREE.Vector3();
  function aim(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.ray.intersectPlane(ground, at);
  }
  stage.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && p > 0.6) { hover = Boolean(aim(e)); wake(); } }, { passive: true });
  stage.addEventListener('pointerleave', () => { hover = false; wake(); });
  stage.addEventListener('click', (e) => {
    if (p < 0.6 || e.target.closest('button, a') || !aim(e)) return;
    ripAt.copy(at); ripple = 0; wake();
  });

  function tick(now) {
    raf = 0;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    let moving = false;
    const dp = goalP - p;
    if (Math.abs(dp) > 0.0004) { p += dp * (1 - Math.exp(-dt * 7)); moving = true; } else p = goalP;
    if (ripple >= 0) { ripple += dt * 8.5; moving = true; if (ripple > 15) ripple = -1; }
    chairs.forEach((c) => {
      let target = hover && p > 0.6 ? Math.exp(-((c.x - at.x) ** 2 + (c.z - at.z) ** 2) / 1.5) : 0;
      if (ripple >= 0) {
        const d = Math.hypot(c.x - ripAt.x, c.z - ripAt.z) - ripple;
        target = Math.max(target, Math.exp(-d * d * 1.6) * 0.85);
      }
      if (Math.abs(target - c.lift) > 0.003) { c.lift += (target - c.lift) * (1 - Math.exp(-dt * 11)); moving = true; } else c.lift = target;
      if (c.taken !== c.goal) { c.taken = c.goal > c.taken ? Math.min(c.goal, c.taken + dt / 1.3) : c.goal; moving = true; }
    });
    if (moving || dirty) { dirty = false; place(); shoot(); renderer.render(scene, camera); }
    if (moving && visible && !document.hidden) raf = requestAnimationFrame(tick);
  }
  function wake() {
    dirty = true;
    if (!raf && visible) { last = performance.now(); raf = requestAnimationFrame(tick); }
  }

  new ResizeObserver(resize).observe(stage);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) wake(); }, { rootMargin: '10% 0px' }).observe(stage);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  canvas.addEventListener('webglcontextrestored', wake);
  resize();
  place(); shoot(); renderer.render(scene, camera);

  return {
    resize,
    setProgress(v) { if (Math.abs(v - goalP) > 0.0001) { goalP = v; wake(); } },
    setTaken(count, animate) {
      order.forEach((i, n) => { const c = chairs[i]; c.goal = n < count ? 1 : 0; if (!animate) c.taken = c.goal; });
      wake();
    }
  };
}

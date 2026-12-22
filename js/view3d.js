// 3D 장면: 카메라 영상 배경 + 3D 무기, 드론, 이펙트, 빛 번짐(bloom)
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';

const D2R = Math.PI / 180;
const rnd = (a, b) => a + Math.random() * (b - a);

const canvas = document.getElementById('gl');
const video = document.getElementById('cam');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setClearColor(0x000000, 0); // AR에서 카메라 영상이 비쳐 보이도록 투명하게
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 400);
camera.rotation.order = 'YXZ';
scene.add(camera);
const camFx = new THREE.Group(); camera.add(camFx); // 화면에 붙어 움직이는 총알

// 금속 반사용 환경광
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.add(new THREE.HemisphereLight(0xdfefff, 0x202830, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(2, 5, 3); scene.add(sun);

// 카메라가 없을 때 보이는 가상 훈련장
const arena = new THREE.Group();
{
  const grid = new THREE.GridHelper(200, 100, 0x3f98a8, 0x24525a); grid.position.y = -1.6; arena.add(grid);
  const skyGeo = new THREE.SphereGeometry(180, 32, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {}, vertexShader: 'varying vec3 p;void main(){p=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying vec3 p;void main(){float h=p.y;vec3 a=vec3(.002,.006,.01),b=vec3(.012,.045,.055),c=vec3(.003,.007,.008);vec3 col=h>0.?mix(b,a,pow(h,.6)):mix(b,c,pow(-h,.4));gl_FragColor=vec4(col,1.);}',
  });
  arena.add(new THREE.Mesh(skyGeo, skyMat));
  // 멀리 떠 있는 기둥들
  const pm = new THREE.MeshStandardMaterial({ color: 0x1b2a2e, metalness: .6, roughness: .4 });
  const em = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x34d1ff).multiplyScalar(2.2) });
  for (let i = 0; i < 14; i++) {
    const a = i / 14 * Math.PI * 2, r = rnd(28, 45), h = rnd(4, 14);
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.6, h, 1.6), pm); m.position.set(Math.sin(a) * r, h / 2 - 1.6, -Math.cos(a) * r); arena.add(m);
    const s = new THREE.Mesh(new THREE.BoxGeometry(1.65, .12, 1.65), em); s.position.copy(m.position); s.position.y = h - 1.8; arena.add(s);
  }
  scene.add(arena);
}

// 카메라 영상 텍스처 (화면 비율에 맞춰 잘라 꽉 채움)
let vtex = null;
function fitVideo() {
  if (!vtex || !video.videoWidth) return;
  const ia = video.videoWidth / video.videoHeight, sa = W / H;
  let rx = 1, ry = 1;
  if (sa > ia) ry = ia / sa; else rx = sa / ia;
  rx /= zoom; ry /= zoom; // 조준 배율만큼 카메라 영상도 확대
  vtex.repeat.set(rx, ry); vtex.offset.set((1 - rx) / 2, (1 - ry) / 2);
}

let scopeZ = 1;
let W = 1, H = 1, zoom = 1, zoomT = 1, baseFov = 62, adsK = 0, adsKind = null;
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .75, 0.45, 1.0);
composer.addPass(bloom);
composer.addPass(new OutputPass());
function applyZoom() { camera.fov = 2 * Math.atan(Math.tan(baseFov * D2R / 2) / zoom) / D2R; camera.updateProjectionMatrix(); fitVideo(); }
function resize() {
  if (renderer.xr.isPresenting) return; // AR 중에는 크기를 AR이 정해요
  W = innerWidth; H = innerHeight;
  const pr = Math.min(devicePixelRatio || 1, 1.75);
  renderer.setPixelRatio(pr); renderer.setSize(W, H, false);
  composer.setPixelRatio(pr); composer.setSize(W, H);
  bloom.resolution.set(W / 2, H / 2);
  camera.aspect = W / H;
  // 휴대폰 카메라의 세로 화각과 비슷하게
  baseFov = W < H ? 64 : 44; applyZoom();
  fitVideo();
}
addEventListener('resize', resize); resize();

// ---------- 휴대폰 회전 (3축 전체) ----------
const ori = { a: 0, b: 90, g: 0, has: false, screen: 0 };
const qOri = new THREE.Quaternion(), qTarget = new THREE.Quaternion();
const zee = new THREE.Vector3(0, 0, 1), euler = new THREE.Euler(), q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(-Math.sqrt(.5), 0, 0, Math.sqrt(.5));
addEventListener('deviceorientation', e => {
  if (e.alpha == null) return;
  ori.a = e.webkitCompassHeading != null ? 360 - e.webkitCompassHeading : e.alpha; ori.b = e.beta || 0; ori.g = e.gamma || 0; ori.has = true;
});
const scrAngle = () => (screen.orientation?.angle ?? window.orientation ?? 0) * D2R;
function orientQuat(out) {
  euler.set(ori.b * D2R, ori.a * D2R, -ori.g * D2R, 'YXZ');
  out.setFromEuler(euler); out.multiply(q1); out.multiply(q0.setFromAxisAngle(zee, -scrAngle()));
  return out;
}

// ---------- 재질 ----------
const glow = (hex, k = 3) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), toneMapped: false });
const metal = (hex, r = .32, m = .85) => new THREE.MeshStandardMaterial({ color: hex, metalness: m, roughness: r });
const M = { dark: metal(0x1d2428, .35), gun: metal(0x3a444a, .3), light: metal(0xb8c2c8, .25), grip: metal(0x15191b, .7, .2), white: metal(0xe8ecee, .3, .4) };
const RB = (w, h, d, r = .01) => new RoundedBoxGeometry(w, h, d, 2, r);
const cyl = (r1, r2, h, s = 16) => new THREE.CylinderGeometry(r1, r2, h, s);
function mesh(g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); return o; }

// ---------- 실제 총기 모델 (Quaternius Ultimate Gun Pack, CC0) ----------
const MODEL_IDS = ['pulse', 'burst', 'heavy', 'carbine', 'scout', 'smg', 'pistol', 'revolver', 'shotgun', 'sniper', 'rail'];
const MODEL_LEN = { AR: .62, SMG: .44, 권총: .27, 산탄: .7, 저격: .86 };
const MODELS = {};
const MATS = {
  Wood: [0x7a4a2a, .7, .05], DarkWood: [0x4a2c18, .7, .05], Black: [0x1c1d20, .5, .3], Black2: [0x141517, .5, .3],
  DarkMetal: [0x2c3236, .32, .85], Metal: [0x5d656b, .28, .9], LightMetal: [0x9ba4aa, .25, .9], Grey: [0x6a7074, .45, .5],
  Green: [0x4b5a3a, .6, .2], MainDark: [0x2b3034, .35, .7], Main: [0xd5dade, .3, .6], MainLight: null, Glass: null,
};
function prepModel(obj, w) {
  const len = MODEL_LEN[w.cat] || .6, cache = {};
  obj.traverse(m => {
    if (!m.isMesh) return;
    const conv = mt => {
      const key = mt.name;
      if (cache[key]) return cache[key];
      const d = MATS[key];
      let out;
      if (key === 'MainLight' || key === 'Glass') out = glow(w.color, key === 'Glass' ? 1.6 : 2.2);
      else if (d) out = metal(d[0], d[1], d[2]);
      else out = metal(0x3a4046, .35, .8);
      return cache[key] = out;
    };
    m.material = Array.isArray(m.material) ? m.material.map(conv) : conv(m.material);
  });
  const box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const k = len / size.x;
  const inner = new THREE.Group(); obj.position.sub(c); inner.add(obj);
  inner.scale.setScalar(k); inner.rotation.y = Math.PI / 2; // 총구(+X)를 앞(-Z)으로
  const g = new THREE.Group(); inner.position.z = -len * .42; g.add(inner);
  g.userData.len = len; g.userData.h = size.y * k; g.userData.wd = size.z * k;
  return g;
}
const modelsReady = Promise.all(MODEL_IDS.map(id => new FBXLoader().loadAsync('models/' + id + '.fbx')
  .then(o => { MODELS[id] = prepModel(o, WMAP[id]); }).catch(() => { })))
  .then(() => { if (held && MODELS[heldId]) { const w = held.userData.w; heldId = ''; View3D.setWeapon(w); } });


// ---------- 재장전 소품 (탄창·탄피·실린더 등): 실제 총의 장전 순서대로 움직여요 ----------
const RL_KIND = { pulse: 'mag', burst: 'mag', heavy: 'mag', carbine: 'mag', scout: 'mag', smg: 'mag', pistol: 'pistol', revolver: 'revolver', shotgun: 'pump', sniper: 'bolt', rail: 'cell', minigun: 'box', launcher: 'tube', xbow: 'xbow', flame: 'tank', freeze: 'tank', tesla: 'tank' };
// 모델 안 탄창 자리 (모델 길이 대비: x는 총구 쪽 +, y는 위 +)
const MAG_AT = { pulse: [-.12, -.08, .23], burst: [-.12, -.08, .23], heavy: [-.12, -.08, .23], carbine: [-.12, -.08, .23], scout: [-.12, -.08, .2], smg: [.01, -.15, .3], pistol: [-.33, -.14, .25] };
function addReloadRig(g, w, len, h, wd) {
  const kind = RL_KIND[w.id]; if (!kind) return;
  const P = {}, G = glow(w.color, 2.4), at = (xm, ym) => new THREE.Vector3(0, ym * len, -len * .42 - xm * len);
  const hide = o => { o.visible = false; g.add(o); return o; };
  if (kind === 'mag' || kind === 'pistol') {
    const [xm, ym, hm] = MAG_AT[w.id] || [-.12, -.08, .23], base = at(xm, ym), mh = hm * len;
    const mk = () => { const o = new THREE.Group(); o.add(mesh(RB(kind === 'pistol' ? .018 : .022, mh, kind === 'pistol' ? .028 : .036, .004), M.dark)); o.add(mesh(RB(.024, .006, .03, .002), G, 0, mh / 2 - .004, 0)); o.rotation.x = kind === 'pistol' ? -.25 : .12; return hide(o); };
    P.old = mk(); P.nw = mk(); P.base = base;
  } else if (kind === 'revolver') {
    // 실린더: 모델 위에 덧씌운 6발 실린더. 쏠 때마다 한 칸(60도)씩 돌아요
    const piv = new THREE.Group(), cz = -len * .31, cy = len * .093, r = len * .078, cl = len * .17;
    piv.position.set(0, cy - r * 1.1, cz); g.add(piv);
    const cylG = new THREE.Group(); cylG.position.set(0, r * 1.1, 0); piv.add(cylG);
    const body = mesh(cyl(r * 1.16, r * 1.16, cl, 18), M.gun); body.rotation.x = Math.PI / 2; cylG.add(body);
    const bullets = [];
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2 + Math.PI / 6;
      const fl = mesh(RB(r * .32, r * .32, cl * .8, .002), M.dark, Math.cos(a) * r * 1.12, Math.sin(a) * r * 1.12, 0); fl.rotation.z = a; cylG.add(fl); // 홈
      const b = mesh(cyl(r * .2, r * .2, cl * .06, 10), G.clone(), Math.cos(a - Math.PI / 6) * r * .55, Math.sin(a - Math.PI / 6) * r * .55, cl / 2 + .001); b.rotation.x = Math.PI / 2; cylG.add(b); const ba = a - Math.PI / 6, st = mesh(RB(r * .14, r * .14, cl * .75, .001), b.material, Math.cos(ba) * r * 1.17, Math.sin(ba) * r * 1.17, 0); st.rotation.z = ba; cylG.add(st); bullets.push(b); // 뒤에서 보이는 탄 + 옆면의 빛 줄(쏘면 꺼져요)
    }
    cylG.add(mesh(cyl(r * .2, r * .2, cl * 1.05, 10), M.light, 0, 0, 0, Math.PI / 2));
    P.piv = piv; P.cyl = cylG; P.bullets = bullets; P.ang = 0; P.angT = 0; P.shots = 0; P.lit = G.color.clone();
    const sl = new THREE.Group(); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; sl.add(mesh(cyl(r * .2, r * .2, cl * .7, 8), G, Math.cos(a) * r * .55, Math.sin(a) * r * .55, 0, Math.PI / 2)); } sl.add(mesh(cyl(r * .8, r * .8, .012, 16), M.dark, 0, 0, cl * .4, Math.PI / 2));
    P.loader = hide(sl);
  } else if (kind === 'pump') {
    P.shell = hide(mesh(cyl(.009, .009, .035, 10), new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: .5 }), 0, 0, 0, Math.PI / 2));
    P.port = at(-.07, -.035);
  } else if (kind === 'bolt') {
    const b = new THREE.Group(); b.add(mesh(cyl(.004, .004, .045), M.light, .022, 0, 0, 0, 0, Math.PI / 2)); b.add(mesh(new THREE.SphereGeometry(.009, 10, 8), M.dark, .045, 0, 0));
    b.position.copy(at(-.12, .035)); b.position.x = wd / 2; P.bolt = hide(b); P.bolt0 = b.position.clone();
    P.clip = hide(mesh(RB(.012, .03, .05, .003), G));
  } else if (kind === 'cell') {
    const mk = () => hide(mesh(cyl(.016, .016, .08, 12), G, 0, 0, 0, Math.PI / 2)); P.old = mk(); P.nw = mk(); P.base = at(-.25, .0);
  } else if (kind === 'box') {
    const mk = () => { const o = new THREE.Group(); o.add(mesh(RB(.09, .09, .12, .01), M.gun)); o.add(mesh(RB(.092, .012, .122, .003), G, 0, .03, 0)); return hide(o); }; P.old = mk(); P.nw = mk(); P.base = new THREE.Vector3(.1, -.02, -.05);
  } else if (kind === 'tube') {
    P.round = hide(mesh(new THREE.SphereGeometry(.035, 14, 10), G));
  } else if (kind === 'xbow') {
    P.bolt = hide(mesh(cyl(.005, .005, .3, 6), G, 0, .03, -.25, Math.PI / 2));
  } else if (kind === 'tank') {
    const mk = () => { const o = new THREE.Group(); o.add(mesh(cyl(.03, .03, .1, 14), M.gun, 0, 0, 0, Math.PI / 2)); o.add(mesh(cyl(.032, .032, .015, 14), G, 0, 0, 0, Math.PI / 2)); return hide(o); }; P.old = mk(); P.nw = mk(); P.base = new THREE.Vector3(0, -.04, .06);
  }
  g.userData.rl = { kind, P };
}

// ---------- 무기 모델 (손에 든 모습) ----------
function starShape(n, R, r) { const s = new THREE.Shape(); for (let i = 0; i <= n * 2; i++) { const a = i / (n * 2) * Math.PI * 2, rr = i % 2 ? r : R; const x = Math.cos(a) * rr, y = Math.sin(a) * rr; i ? s.lineTo(x, y) : s.moveTo(x, y); } return s; }
function buildWeapon(w) {
  const g = new THREE.Group(), c = w.color, G = glow(c, 2.6), G2 = glow(c, 5);
  const muzzle = new THREE.Object3D(); g.add(muzzle);
  if (MODELS[w.id]) {
    const m = MODELS[w.id].clone(), len = m.userData.len, wd = m.userData.wd;
    g.add(m);
    const front = -len * .92;
    g.add(mesh(new THREE.TorusGeometry(.016, .004, 8, 20), G2, 0, .012, front));
    [-1, 1].forEach(sx => g.add(mesh(RB(.003, .006, len * .45, .001), G, sx * (wd / 2 + .002), .0, -len * .45)));
    if (w.id === 'rail') for (let i = 0; i < 3; i++) { const t = mesh(new THREE.TorusGeometry(.024, .006, 8, 20), G, 0, .012, front + .04 + i * .05); t.name = 'coil'; g.add(t); }
    muzzle.position.set(0, .012, front - .02);
    g.userData = { muzzle, w }; addReloadRig(g, w, len, m.userData.h, wd);
    return g;
  }
  const rifle = (len, h, barrelLen) => {
    g.add(mesh(RB(.07, h, len, .012), M.gun, 0, 0, -len / 2));
    [-1, 1].forEach(sx => g.add(mesh(RB(.004, .012, len * .75, .002), G, sx * .036, h * .15, -len / 2)));
    g.add(mesh(RB(.03, .006, len * .5, .002), G, 0, h / 2 + .002, -len * .45));
    g.add(mesh(cyl(.016, .016, barrelLen), M.dark, 0, .01, -len - barrelLen / 2, Math.PI / 2));
    g.add(mesh(cyl(.022, .022, .03), G2, 0, .01, -len - barrelLen + .01, Math.PI / 2));
    g.add(mesh(RB(.05, .12, .05, .01), M.grip, 0, -h / 2 - .05, -.06, -.3));
    muzzle.position.set(0, .01, -len - barrelLen - .02);
  };
  switch (w.cat) {
    case 'AR': {
      rifle(.42, .085, .16);
      g.add(mesh(RB(.045, .13, .06, .008), M.dark, 0, -.1, -.22, .25));
      g.add(mesh(RB(.05, .035, .14, .01), M.dark, 0, .07, -.2));
      g.add(mesh(cyl(.012, .012, .02), G2, 0, .07, -.27, Math.PI / 2));
      if (w.id === 'scout') g.add(mesh(cyl(.025, .025, .16), M.dark, 0, .09, -.22, Math.PI / 2));
      if (w.id === 'heavy') g.add(mesh(RB(.09, .05, .2, .01), M.gun, 0, -.02, -.5));
      break;
    }
    case 'SMG': rifle(.28, .08, .06); g.add(mesh(RB(.04, .16, .05, .008), M.dark, 0, -.11, -.16)); break;
    case '권총': {
      const one = x => { const p = new THREE.Group(); p.add(mesh(RB(.045, .07, .2, .01), M.light, 0, 0, -.1)); p.add(mesh(RB(.048, .012, .16, .004), G, 0, .035, -.1)); p.add(mesh(RB(.04, .11, .045, .01), M.grip, 0, -.07, -.02, -.25)); if (w.id === 'revolver') p.add(mesh(cyl(.03, .03, .05, 6), M.gun, 0, 0, -.06, Math.PI / 2)); p.position.x = x; return p; };
      g.add(one(0)); if (w.id === 'pistol') { const b = one(-.36); b.name = 'left'; g.add(b); }
      muzzle.position.set(0, 0, -.22); break;
    }
    case '산탄': rifle(.4, .1, .12); g.add(mesh(cyl(.03, .03, .12), M.dark, 0, -.035, -.46, Math.PI / 2)); g.add(mesh(cyl(.026, .03, .03), G2, 0, .01, -.53, Math.PI / 2)); break;
    case '저격': {
      rifle(.5, .08, w.id === 'rail' ? .26 : .3);
      g.add(mesh(cyl(.03, .03, .22), M.dark, 0, .085, -.25, Math.PI / 2));
      g.add(mesh(cyl(.034, .034, .01), G, 0, .085, -.36, Math.PI / 2));
      if (w.id === 'rail') for (let i = 0; i < 4; i++) { const t = mesh(new THREE.TorusGeometry(.03, .008, 8, 20), G, 0, .01, -.56 - i * .055); t.name = 'coil'; g.add(t); }
      break;
    }
    case '중화기': {
      if (w.id === 'minigun') {
        const spin = new THREE.Group(); spin.name = 'spin'; spin.position.set(0, 0, -.32);
        for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; spin.add(mesh(cyl(.012, .012, .5), M.dark, Math.cos(a) * .035, Math.sin(a) * .035, 0, Math.PI / 2)); }
        spin.add(mesh(cyl(.05, .05, .04), G, 0, 0, -.2, Math.PI / 2));
        g.add(spin); g.add(mesh(RB(.13, .13, .22, .02), M.gun, 0, 0, -.05));
        g.add(mesh(RB(.05, .12, .05, .01), M.grip, 0, -.12, .0, -.3));
        muzzle.position.set(0, 0, -.6);
      } else {
        g.add(mesh(cyl(.06, .06, .55, 20), M.gun, 0, .02, -.28, Math.PI / 2));
        g.add(mesh(cyl(.066, .066, .03, 20), G, 0, .02, -.54, Math.PI / 2));
        g.add(mesh(new THREE.SphereGeometry(.04, 16, 12), G2, 0, .02, -.5));
        g.add(mesh(RB(.05, .12, .05, .01), M.grip, 0, -.1, -.15, -.3));
        muzzle.position.set(0, .02, -.58);
      }
      break;
    }
    case '근접': {
      const G2b = glow(c, 2.2);
      const blade = (len, rad) => { const b = new THREE.Group(); b.add(mesh(cyl(.02, .022, .22), M.light, 0, 0, 0)); b.add(mesh(cyl(.024, .024, .03), M.dark, 0, .1, 0)); const bl = mesh(cyl(rad, rad, len, 12), G2b, 0, .11 + len / 2, 0); bl.name = 'blade'; b.add(bl); b.add(mesh(cyl(rad * 2.2, rad * 2.2, len, 12), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .25, depthWrite: false }), 0, .11 + len / 2, 0)); return b; };
      if (w.id === 'saber' || w.id === 'twin') {
        const b = blade(.62, .009); b.rotation.set(-.75, 0, .4); g.add(b); const tp = new THREE.Object3D(); tp.position.set(0, .73, 0); b.add(tp); g.userData.tip = tp;
        if (w.id === 'twin') { const b2 = blade(.55, .009); b2.rotation.set(-.9, 0, -.25); b2.position.x = -.4; b2.name = 'left'; g.add(b2); }
      } else if (w.id === 'spear') { const s = new THREE.Group(); s.add(mesh(cyl(.014, .014, 1.1), M.light, 0, 0, 0)); s.add(mesh(new THREE.ConeGeometry(.035, .22, 4), G2, 0, .66, 0)); s.rotation.set(-1.25, 0, .1); s.position.z = -.1; g.add(s); const tp = new THREE.Object3D(); tp.position.set(0, .77, 0); s.add(tp); g.userData.tip = tp; }
      else if (w.id === 'hammer') { const s = new THREE.Group(); s.add(mesh(cyl(.018, .018, .6), M.light, 0, 0, 0)); s.add(mesh(RB(.24, .13, .13, .02), M.gun, 0, .32, 0)); s.add(mesh(RB(.25, .03, .135, .01), G2, 0, .32, 0)); s.rotation.set(-.5, 0, .35); g.add(s); }
      else { // 채찍
        // 손잡이만 무기에 붙이고, 끈은 공간에서 물리(밧줄 시뮬레이션)로 움직여요
        const s = new THREE.Group(); s.add(mesh(cyl(.02, .024, .24), M.grip, 0, 0, 0)); s.add(mesh(cyl(.026, .026, .025), M.dark, 0, .12, 0)); s.add(mesh(cyl(.012, .02, .06), G2, 0, .15, 0));
        const anchor = new THREE.Object3D(); anchor.position.set(0, .18, 0); s.add(anchor);
        s.rotation.set(-.8, 0, .3); g.add(s);
        g.userData.whip = { anchor, s, color: c }; g.userData.tip = anchor;
      }
      muzzle.position.set(0, .2, -.5); break;
    }
    case '투척': {
      const o = throwModel(w); o.name = 'held'; o.position.set(0, 0, -.12); g.add(o);
      g.add(mesh(RB(.09, .05, .12, .02), M.grip, 0, -.05, .02)); // 장갑
      muzzle.position.set(0, 0, -.2); break;
    }
    case '활': {
      if (w.id === 'bow') {
        // 리커브 활: 손잡이(라이저) + 위아래 날개 + 시위 + 화살. 시위를 당기면 날개가 휘고 화살이 뒤로 와요
        const RZ = -.46, b = new THREE.Group(); b.name = 'bowRig'; g.add(b);
        b.add(mesh(RB(.03, .16, .045, .012), M.grip, 0, 0, RZ)); // 손잡이
        b.add(mesh(RB(.012, .02, .03, .004), G, 0, .03, RZ - .02)); // 화살 받침
        const limbs = [1, -1].map(sy => {
          const piv = new THREE.Group(); piv.position.set(0, sy * .07, RZ); b.add(piv);
          const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, sy * .12, -.015), new THREE.Vector3(0, sy * .24, .03), new THREE.Vector3(0, sy * .29, .1), new THREE.Vector3(0, sy * .3, .14)]);
          piv.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, .012, 8), M.gun)); // 어두운 날개
          const edge = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, .0035, 5), G); edge.position.z = -.011; piv.add(edge); // 바깥쪽 가는 빛 줄
          const tip = new THREE.Object3D(); tip.position.set(0, sy * .3, .14); piv.add(tip);
          return { piv, tip, sy };
        });
        const strMat = new THREE.MeshBasicMaterial({ color: 0xe8f4ff });
        const strs = [0, 1].map(() => { const m = new THREE.Mesh(cyl(.0016, .0016, 1, 5), strMat); b.add(m); return m; });
        const arrow = new THREE.Group(); arrow.name = 'bowArrow'; b.add(arrow);
        arrow.add(mesh(cyl(.004, .004, .62, 8), M.light, 0, 0, -.31, Math.PI / 2));
        arrow.add(mesh(new THREE.ConeGeometry(.011, .045, 8), G2, 0, 0, -.64, -Math.PI / 2));
        [0, 1, 2].forEach(i => { const f = mesh(new THREE.BoxGeometry(.001, .018, .06), M.light, 0, 0, -.04); f.rotation.z = i * Math.PI * 2 / 3; arrow.add(f); });
        g.userData.bow = { limbs, strs, arrow, b, RZ };
        b.rotation.set(0, 0, -.38); // 위쪽이 오른쪽으로 기운 1인칭 자세
      } else {
        g.add(mesh(RB(.06, .06, .4, .01), M.gun, 0, 0, -.2));
        g.add(mesh(new THREE.TorusGeometry(.2, .012, 8, 30, Math.PI), M.light, 0, 0, -.36, -Math.PI / 2, 0, 0));
        const arrow = mesh(cyl(.006, .006, .35), G2, 0, .04, -.25, Math.PI / 2); arrow.name = 'arrow'; g.add(arrow);
        g.add(mesh(RB(.05, .12, .05, .01), M.grip, 0, -.08, -.05, -.3));
      }
      muzzle.position.set(0, 0, -.5); break;
    }
    default: { // 특수 빔
      g.add(mesh(RB(.1, .1, .3, .02), M.gun, 0, 0, -.15));
      g.add(mesh(cyl(.05, .035, .14, 20), M.dark, 0, 0, -.37, Math.PI / 2));
      for (let i = 0; i < 3; i++) g.add(mesh(new THREE.TorusGeometry(.055 - i * .006, .007, 8, 24), G, 0, 0, -.32 - i * .04));
      g.add(mesh(RB(.05, .12, .05, .01), M.grip, 0, -.1, -.05, -.3));
      g.add(mesh(cyl(.035, .035, .16, 16), glow(c, 1.4), 0, .08, -.1, Math.PI / 2));
      muzzle.position.set(0, 0, -.46);
    }
  }
  g.userData = { ...g.userData, muzzle, w }; addReloadRig(g, w, .5, .1, .07);
  if (g.userData.tip) { g.updateMatrixWorld(true); const v = g.userData.tip.getWorldPosition(new THREE.Vector3()); g.userData.tipLen = v.length(); g.userData.tipDir = v.normalize(); } // 손잡이→끝 방향
  return g;
}
function throwModel(w) {
  const c = w.color;
  if (w.id === 'shuriken') { const m = mesh(new THREE.ExtrudeGeometry(starShape(4, .07, .02), { depth: .006, bevelEnabled: false }), M.light); m.add(mesh(cyl(.012, .012, .008), glow(c, 4), 0, 0, .004, Math.PI / 2)); return m; }
  if (w.id === 'kunai') { const k = new THREE.Group(); k.add(mesh(new THREE.ConeGeometry(.02, .14, 4), M.light, 0, .07, 0)); k.add(mesh(cyl(.008, .008, .08), M.grip, 0, -.04, 0)); k.add(mesh(new THREE.TorusGeometry(.014, .004, 6, 12), glow(c, 4), 0, -.09, 0)); k.rotation.x = -Math.PI / 2; return k; }
  if (w.id === 'disc') { const d = new THREE.Group(); d.add(mesh(cyl(.08, .08, .015, 28), M.dark)); d.add(mesh(new THREE.TorusGeometry(.08, .01, 8, 28), glow(c, 4), 0, 0, 0, Math.PI / 2)); d.add(mesh(new THREE.BoxGeometry(.13, .017, .012), glow(c, 2.5))); return d; } // 가로로 누운 원반
  const s = new THREE.Group(); s.add(mesh(new THREE.SphereGeometry(.06, 20, 14), glow(c, 4))); s.add(mesh(new THREE.SphereGeometry(.1, 20, 14), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .3, depthWrite: false }))); return s;
}

// ---------- 드론 모델 ----------
function buildDrone(d) {
  const g = new THREE.Group(), c = d.c;
  const eyeMat = glow(c, 3);
  if (d.k === 'B') {
    g.add(mesh(cyl(1.1, 1.6, .5, 40), M.gun));
    g.add(mesh(cyl(.6, 1.1, .5, 40), M.dark, 0, .5, 0));
    g.add(mesh(new THREE.SphereGeometry(.5, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), metal(0x445055, .2), 0, .74, 0));
    const ring = mesh(new THREE.TorusGeometry(1.9, .06, 10, 64), eyeMat, 0, 0, 0, Math.PI / 2); ring.name = 'ring'; g.add(ring);
    for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; g.add(mesh(new THREE.SphereGeometry(.08, 10, 8), eyeMat, Math.cos(a) * 1.45, -.15, Math.sin(a) * 1.45)); }
    const core = mesh(new THREE.SphereGeometry(.35, 24, 16), eyeMat, 0, -.35, 0); core.name = 'eye'; g.add(core);
    g.scale.setScalar(d.size / 2.2 * 1.1);
  } else {
    const s = d.size;
    const body = d.k === 't' ? mesh(RB(s * 1.1, s * .7, s * 1.1, s * .12), M.gun) : d.k === 'f' ? mesh(new THREE.ConeGeometry(s * .45, s * 1.3, 6), M.light, 0, 0, 0, Math.PI / 2) : mesh(new THREE.IcosahedronGeometry(s * .5, 1), M.gun);
    g.add(body);
    if (d.k === 't') { g.add(mesh(RB(s * 1.2, s * .12, s * 1.2, s * .04), M.dark, 0, s * .38, 0)); }
    const eye = mesh(new THREE.SphereGeometry(s * .18, 16, 12), eyeMat, 0, -s * .02, s * (d.k === 'f' ? .1 : .45)); eye.name = 'eye'; g.add(eye);
    g.add(mesh(new THREE.TorusGeometry(s * .22, s * .03, 8, 20), M.dark, 0, -s * .02, s * (d.k === 'f' ? .1 : .44)));
    const rotors = [];
    for (let i = 0; i < 4; i++) {
      const a = (i + .5) / 4 * Math.PI * 2, x = Math.cos(a) * s * .75, z = Math.sin(a) * s * .75;
      g.add(mesh(RB(s * .7, s * .06, s * .08, s * .02), M.dark, x / 2, s * .1, z / 2, 0, -a, 0));
      g.add(mesh(cyl(s * .06, s * .06, s * .12), M.dark, x, s * .14, z));
      const r = mesh(cyl(s * .32, s * .32, s * .01, 24), new THREE.MeshBasicMaterial({ color: 0xc8d0d4, transparent: true, opacity: .28, depthWrite: false }), x, s * .2, z);
      g.add(r); rotors.push(r);
      g.add(mesh(new THREE.SphereGeometry(s * .035, 8, 6), glow(c, 4), x, s * .08, z));
    }
    g.userData.rotors = rotors;
  }
  g.userData.eyeMat = eyeMat; g.userData.base = new THREE.Color(c).multiplyScalar(3);
  return g;
}

// ---------- 이펙트 ----------
const fx = [];
// AR(카메라 합성)에서는 더하기 혼합과 빛 번짐이 없어 총알이 안 보여요: 보통 혼합 + 밝은 색으로 그려요
const PLAIN = /[?&]plain/.test(location.search); // 시험용: AR과 같은 방식으로 그리기
const fxBlend = () => xrOn || PLAIN ? THREE.NormalBlending : THREE.AdditiveBlending;
const fxCol = (c, k) => xrOn || PLAIN ? new THREE.Color(c).lerp(new THREE.Color('#fff'), .25) : new THREE.Color(c).multiplyScalar(k);
const fxW = w => xrOn || PLAIN ? w * 1.4 : w;
const sparkTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, '#fff'); gr.addColorStop(.3, '#fffa'); gr.addColorStop(1, '#fff0'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
function burst(pos, color, n = 40, speed = 6, size = .25, life = 700) {
  const geo = new THREE.BufferGeometry(), p = new Float32Array(n * 3), v = [];
  for (let i = 0; i < n; i++) { p.set([pos.x, pos.y, pos.z], i * 3); const d = new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(.3, 1) * speed); v.push(d); }
  geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const mat = new THREE.PointsMaterial({ color: fxCol(color, 3), size, map: sparkTex, transparent: true, depthWrite: false, blending: fxBlend(), sizeAttenuation: true });
  const pts = new THREE.Points(geo, mat); scene.add(pts);
  fx.push({ o: pts, t: performance.now(), life, upd(k, dt) { const a = geo.attributes.position; for (let i = 0; i < n; i++) { v[i].y -= 4 * dt; a.array[i * 3] += v[i].x * dt; a.array[i * 3 + 1] += v[i].y * dt; a.array[i * 3 + 2] += v[i].z * dt; v[i].multiplyScalar(.97); } a.needsUpdate = true; mat.opacity = 1 - k; } });
}
function flash(pos, color, r = 1, life = 350) {
  if (xrOn || PLAIN) { r *= .55; life = Math.min(life, 140); }
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: fxCol(color, 4), transparent: true, depthWrite: false, blending: fxBlend() }));
  m.position.copy(pos); scene.add(m);
  fx.push({ o: m, t: performance.now(), life, upd(k) { m.scale.setScalar(r * (.3 + k * 1.4)); m.material.opacity = 1 - k; } });
}
const beamGeo = cyl(1, 1, 1, 8); beamGeo.translate(0, .5, 0); beamGeo.rotateX(Math.PI / 2); // lookAt은 +Z가 목표를 향해요
// 날아가는 총알: 빛나는 꼬리 + 밝은 머리
const headMat = c => new THREE.SpriteMaterial({ map: sparkTex, color: fxCol(c, 5), transparent: true, depthWrite: false, blending: fxBlend() });
let tracerN = 0;
const ballGeo = new THREE.SphereGeometry(1, 12, 8);
// 부메랑 원반: 가로로 누워 돌면서 날아가, 맞히거나 벽에 부딪히면 휘어서 내 손으로 돌아와요
function throwDisc(w, dist, ms) {
  camera.updateMatrixWorld();
  const from = muzzleWorld(new THREE.Vector3()), fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion); right.y = 0; right.normalize();
  const to = aimPoint(Math.min(dist || 12, 40), new THREE.Vector3());
  const out = Math.max(250, ms || from.distanceTo(to) / 12 * 1000), back = out * 1.1, total = out + 120 + back;
  const o = throwModel(w); o.scale.setScalar(1.4); scene.add(o);
  discOut = performance.now() + total; throwHide = 1;
  const p = new THREE.Vector3(), hitP = to.clone(), side = Math.min(1.2, from.distanceTo(to) * .12);
  let bounced = false;
  fx.push({ o, t: performance.now(), life: total, upd(k) {
    const ms2 = k * total;
    if (ms2 < out) { const u = ms2 / out; p.lerpVectors(from, hitP, u).addScaledVector(right, Math.sin(u * Math.PI) * side * .5); }
    else if (ms2 < out + 120) { p.copy(hitP); if (!bounced) { bounced = true; burst(hitP, w.color, 14, 2.5, .08, 350); flash(hitP, w.color, .12, 160); } } // 부딪힘
    else { const u = (ms2 - out - 120) / back, hand = muzzleWorld(new THREE.Vector3()); p.lerpVectors(hitP, hand, u * u * (3 - 2 * u)).addScaledVector(right, -Math.sin(u * Math.PI) * side); }
    o.position.copy(p);
    o.rotation.set(0, o.rotation.y + .55, 0); // 누운 채로 팽이처럼 회전
    if (k > .97) discOut = 0; // 손에 잡힘
  } });
  void fwd;
}
// 활·석궁: 진짜 화살이 날아가요 (살짝 포물선, 빛 꼬리)
function shootArrow(w, dist) {
  bowShotT = performance.now(); kick = w.id === 'xbow' ? .6 : .15;
  camera.updateMatrixWorld();
  const to = aimPoint(Math.min(dist || 40, 60), new THREE.Vector3());
  const nocked = held?.userData.bow?.arrow, from = nocked ? nocked.localToWorld(new THREE.Vector3(0, 0, -.3)) : aimPoint(.5, new THREE.Vector3()).lerp(muzzleWorld(new THREE.Vector3()), .5); // 활에 걸려 있던 바로 그 자리에서 출발
  const a = new THREE.Group();
  a.add(mesh(cyl(.004, .004, .62, 8), new THREE.MeshBasicMaterial({ color: 0xdfe8ee }), 0, 0, -.31, Math.PI / 2));
  a.add(mesh(new THREE.ConeGeometry(.012, .05, 8), new THREE.MeshBasicMaterial({ color: fxCol(w.color, 3) }), 0, 0, -.64, -Math.PI / 2));
  scene.add(a);
  const d = from.distanceTo(to), life = Math.max(180, d / 45 * 1000), drop = Math.min(.6, d * .012), p = new THREE.Vector3(), q = new THREE.Vector3();
  fx.push({ o: a, t: performance.now(), life, upd(k) {
    p.lerpVectors(from, to, k); p.y += Math.sin(k * Math.PI) * drop * .5 - k * k * drop * .2;
    q.lerpVectors(from, to, Math.min(1, k + .02)); q.y += Math.sin(Math.min(1, k + .02) * Math.PI) * drop * .5 - (k + .02) ** 2 * drop * .2;
    a.position.copy(p); if (q.distanceToSquared(p) > 1e-8) { a.lookAt(q); a.rotateY(Math.PI); }
  } });
}
function tracer(from, to, color, width, speed = 70, parent = scene) {
  tracerN++;
  width = fxW(width);
  const dist = from.distanceTo(to), life = xrOn || PLAIN ? Math.min(1100, Math.max(350, dist / 35 * 1000)) : Math.min(320, Math.max(90, dist / speed * 1000)), len = Math.min(2.5, dist * .3);
  const dir = to.clone().sub(from).normalize();
  const tail = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: fxCol(color, 4), transparent: true, depthWrite: false, blending: fxBlend() }));
  const head = new THREE.Sprite(headMat(color)); head.scale.setScalar(width * 9);
  const g = new THREE.Group(); g.add(tail); g.add(head); parent.add(g);
  let ball = null;
  if (xrOn || PLAIN) { ball = new THREE.Mesh(ballGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).lerp(new THREE.Color('#fff'), .45) })); ball.scale.setScalar(width * .55); g.add(ball); }
  const p = new THREE.Vector3(), q = new THREE.Vector3(), qd = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  fx.push({ o: g, t: performance.now(), life, upd(k) {
    p.copy(from).addScaledVector(dir, dist * k);
    const l = Math.min(len, dist * k); q.copy(p).addScaledVector(dir, -l);
    tail.position.copy(q); tail.quaternion.copy(qd); tail.scale.set(width, width, Math.max(.001, l));
    head.position.copy(p); head.scale.setScalar(width * (xrOn || PLAIN ? 1.6 + 1.4 * Math.min(1, dist * k / 3) : 2 + 7 * Math.min(1, dist * k / 3)));
    if (ball) ball.position.copy(p);
  } });
}
function bolt(from, to, color, width = .012, life = 120, parent = scene) {
  width = fxW(width); if (xrOn) life *= 1.5;
  const m = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: fxCol(color, 4), transparent: true, depthWrite: false, blending: fxBlend() }));
  parent.add(m); m.position.copy(from); m.lookAt(parent === scene ? to : to.clone().applyMatrix4(parent.matrixWorld)); m.scale.set(width, width, from.distanceTo(to));
  fx.push({ o: m, t: performance.now(), life, upd(k) { m.material.opacity = 1 - k; m.scale.x = m.scale.y = width * (1 - k * .7); } });
}

// ---------- 상태 ----------
let padX = 0, padY = 0, padOn = false, padSX = 0, padSY = 0, padVX = 0, padVY = 0;
let bowShotT = -1e9;
let discOut = 0;
// 채찍 끈: 점 18개를 막대 길이로 묶은 밧줄. 손잡이를 흔들면 끝이 늦게 따라와 휘청여요
const WHIP_N = 18, WHIP_L = 1.5 / (WHIP_N - 1);
let rope = null;
function ropeFree() { if (rope) { rope.group.removeFromParent(); rope = null; } }
function ropeMake(color) {
  ropeFree(); const group = new THREE.Group(); scene.add(group);
  const mat = glow(color, 2.6), segs = [];
  for (let i = 0; i < WHIP_N - 1; i++) { const r0 = .0065 - i * .00025; const m = new THREE.Mesh(cyl(r0, r0, 1, 6), mat); m.frustumCulled = false; group.add(m); segs.push(m); }
  const tip = new THREE.Sprite(headMat(color)); tip.scale.setScalar(.06); group.add(tip);
  rope = { group, segs, tip, p: [], q: [], init: false, crackT: 0 }; return rope;
}
let held = null, heldId = '', kick = 0, swing = 0, swingDir = 1, throwHide = 0, reloadT = 0, reloadDur = 1, chargeK = 0, spinV = 0, beamOn = false, beamMesh = null, last = performance.now();
const droneMeshes = new Map();
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();
let manualYaw = 0, manualPitch = 0, useGyro = false, active = false, mode = 'solo', camVideo = false;
// ---------- WebXR AR (안드로이드 ARCore): 실제 화각과 위치·회전을 추적 ----------
let canvasHome = null, canvasNext = null;
const tags = new Map();
let xrOk = false, xrOn = false, xrSession = null, xrFrameCb = null;
let xrWhy = !window.isSecureContext ? 'https가 아님' : !navigator.xr ? '이 브라우저는 WebXR 미지원' : '확인 중';
navigator.xr?.isSessionSupported?.('immersive-ar').then(v => { xrOk = !!v; xrWhy = v ? '사용 가능' : '이 기기/브라우저는 AR 미지원'; }).catch(e => { xrWhy = '확인 실패: ' + (e?.name || e); });

function dirFrom(yaw, pitch, dist) { const y = yaw * D2R, p = pitch * D2R; return new THREE.Vector3(Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)).multiplyScalar(dist).add(xrOn ? xrOrigin : ZERO); }
const ZERO = new THREE.Vector3(), xrOrigin = new THREE.Vector3();
function muzzleWorld(out) { if (held) held.userData.muzzle.getWorldPosition(out); else out.set(0, -.3, -.5).applyQuaternion(camera.quaternion).add(camera.position); return out; }
function aimPoint(dist, out) { return out.set(0, 0, -dist).applyQuaternion(camera.quaternion).add(camera.position); }


// ---------- 맞은 자국: 실제 벽·바닥(AR 센서로 잰 표면)에 무기별 자국을 붙여 공간에 남겨요 ----------
const MARK_MAX = 120, marks = [], markTexC = {};
const MARK_OF = w => w.id === 'shotgun' ? 'shot' : w.id === 'launcher' ? 'scorch' : w.id === 'flame' ? 'soot' : w.id === 'freeze' ? 'frost' : w.id === 'tesla' ? 'burn'
  : w.id === 'whip' ? 'lash' : w.fire === 'melee' ? 'slash' : w.id === 'disc' ? 'gouge' : w.fire === 'throw' || w.id === 'bow' || w.id === 'xbow' ? 'crack' : (w.dmg >= 40 || w.fire === 'charge') ? 'crater' : 'hole';
const MARK_SIZE = { hole: [.06, .06], shot: [.34, .34], crater: [.16, .16], scorch: [.8, .8], soot: [.4, .4], frost: [.45, .45], burn: [.5, .5], slash: [.55, .12], lash: [.45, .07], gouge: [.22, .07], crack: [.14, .14] };
const MARK_COOL = { hole: 900, shot: 900, crater: 2600, scorch: 2500, soot: 1800, frost: 1, burn: 1500, slash: 2200, lash: 900, gouge: 1200, crack: 600 };
function markTex(kind, hot) {
  const key = kind + (hot ? 'H' : ''); if (markTexC[key]) return markTexC[key];
  const long = kind === 'slash' || kind === 'lash' || kind === 'gouge', Wc = 256, Hc = long ? 64 : 256, cv = document.createElement('canvas'); cv.width = Wc; cv.height = Hc;
  const c = cv.getContext('2d'), cx = Wc / 2, cy = Hc / 2, R = Math.min(Wc, Hc) / 2;
  const rg = (x, y, r0, r1, stops) => { const g = c.createRadialGradient(x, y, r0, x, y, r1); stops.forEach(([o, col]) => g.addColorStop(o, col)); return g; };
  const hole = (x, y, r) => { // 총알 구멍: 그을린 테두리 + 깨진 가장자리 + 가운데 검은 구멍
    if (hot) { c.fillStyle = rg(x, y, r * .3, r * 1.6, [[0, '#fff'], [.4, '#fffa'], [1, '#fff0']]); c.beginPath(); c.arc(x, y, r * 1.6, 0, 7); c.fill(); return; }
    c.fillStyle = rg(x, y, r * .4, r * 2.2, [[0, 'rgba(20,16,12,.75)'], [.5, 'rgba(40,34,28,.35)'], [1, 'rgba(40,34,28,0)']]); c.beginPath(); c.arc(x, y, r * 2.2, 0, 7); c.fill();
    c.strokeStyle = 'rgba(15,12,10,.6)'; c.lineWidth = Math.max(1, r * .12); for (let i = 0; i < 6; i++) { const a = Math.random() * 6.28, l = r * (1.2 + Math.random() * 1.2); c.beginPath(); c.moveTo(x + Math.cos(a) * r * .8, y + Math.sin(a) * r * .8); c.lineTo(x + Math.cos(a + .2) * l, y + Math.sin(a + .2) * l); c.stroke(); }
    c.fillStyle = 'rgba(5,4,3,.95)'; c.beginPath(); for (let i = 0; i <= 10; i++) { const a = i / 10 * 6.28, rr = r * (.8 + Math.random() * .3); c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } c.fill();
  };
  const splat = (r, inner, outer) => { c.fillStyle = rg(cx, cy, 0, r, [[0, inner], [.55, outer], [1, 'rgba(0,0,0,0)']]); for (let i = 0; i < 14; i++) { const a = Math.random() * 6.28, d = Math.random() * r * .55, rr = r * (.25 + Math.random() * .3); c.beginPath(); c.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, rr, 0, 7); c.fill(); } };
  if (kind === 'hole') hole(cx, cy, R * .28);
  else if (kind === 'crack') { hole(cx, cy, R * .14); if (!hot) { c.strokeStyle = 'rgba(20,16,12,.55)'; c.lineWidth = 2; for (let i = 0; i < 7; i++) { let x = cx, y = cy, a = Math.random() * 6.28; c.beginPath(); c.moveTo(x, y); for (let k = 0; k < 4; k++) { a += (Math.random() - .5) * .9; x += Math.cos(a) * R * .2; y += Math.sin(a) * R * .2; c.lineTo(x, y); } c.stroke(); } } }
  else if (kind === 'shot') { for (let i = 0; i < 9; i++) { const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * R * .72; hole(cx + Math.cos(a) * d, cy + Math.sin(a) * d, R * (.045 + Math.random() * .02)); } }
  else if (kind === 'crater') { if (hot) { c.fillStyle = rg(cx, cy, R * .1, R * .9, [[0, '#fff'], [.5, '#fffc'], [1, '#fff0']]); c.fillRect(0, 0, Wc, Hc); } else { splat(R * .95, 'rgba(10,8,6,.85)', 'rgba(30,24,18,.45)'); hole(cx, cy, R * .22); } }
  else if (kind === 'scorch') { if (hot) { c.fillStyle = rg(cx, cy, 0, R, [[0, '#fff'], [.6, '#fff8'], [1, '#fff0']]); c.fillRect(0, 0, Wc, Hc); } else { splat(R, 'rgba(8,6,4,.9)', 'rgba(25,20,15,.5)'); c.strokeStyle = 'rgba(10,8,6,.5)'; c.lineWidth = 3; for (let i = 0; i < 18; i++) { const a = i / 18 * 6.28 + Math.random() * .2, l = R * (.6 + Math.random() * .38); c.beginPath(); c.moveTo(cx + Math.cos(a) * R * .3, cy + Math.sin(a) * R * .3); c.lineTo(cx + Math.cos(a) * l, cy + Math.sin(a) * l); c.stroke(); } } }
  else if (kind === 'soot') { if (hot) { for (let i = 0; i < 12; i++) { const x = cx + (Math.random() - .5) * R, y = cy + (Math.random() - .5) * R; c.fillStyle = rg(x, y, 0, R * .25, [[0, '#fff'], [1, '#fff0']]); c.beginPath(); c.arc(x, y, R * .25, 0, 7); c.fill(); } } else splat(R * .95, 'rgba(12,10,8,.7)', 'rgba(30,26,22,.35)'); }
  else if (kind === 'frost') { // 서리: 가운데 얼음 + 바깥으로 뻗는 얼음 결정
    c.fillStyle = rg(cx, cy, 0, R * .5, [[0, 'rgba(235,250,255,.85)'], [1, 'rgba(200,240,255,0)']]); c.beginPath(); c.arc(cx, cy, R * .5, 0, 7); c.fill();
    c.strokeStyle = 'rgba(230,248,255,.85)'; c.lineCap = 'round';
    const br = (x, y, a, l, wd, dep) => { if (dep > 3 || l < 4) return; const x2 = x + Math.cos(a) * l, y2 = y + Math.sin(a) * l; c.lineWidth = wd; c.beginPath(); c.moveTo(x, y); c.lineTo(x2, y2); c.stroke(); for (let k = 1; k <= 3; k++) { const t = k / 4, bx = x + (x2 - x) * t, by = y + (y2 - y) * t; br(bx, by, a + .9, l * .35, wd * .6, dep + 1); br(bx, by, a - .9, l * .35, wd * .6, dep + 1); } };
    for (let i = 0; i < 6; i++) br(cx, cy, i / 6 * 6.28 + Math.random() * .3, R * (.6 + Math.random() * .3), 3, 0);
  }
  else if (kind === 'burn') { // 번개 탄 자국: 나뭇가지처럼 갈라진 그을음 (리히텐베르크 무늬)
    c.strokeStyle = hot ? '#fff' : 'rgba(15,10,20,.75)'; c.lineCap = 'round';
    const br = (x, y, a, l, wd, dep) => { if (dep > 5 || wd < .4) return; let px = x, py = y; c.lineWidth = wd; c.beginPath(); c.moveTo(px, py); const n = 5; for (let k = 0; k < n; k++) { a += (Math.random() - .5) * .8; px += Math.cos(a) * l / n; py += Math.sin(a) * l / n; c.lineTo(px, py); } c.stroke(); const m = 1 + (Math.random() < .6); for (let k = 0; k < m; k++) br(px, py, a + (Math.random() - .5) * 1.4, l * .7, wd * .62, dep + 1); };
    for (let i = 0; i < 5; i++) br(cx, cy, i / 5 * 6.28 + Math.random(), R * .32, 4, 0);
    if (!hot) { c.fillStyle = rg(cx, cy, 0, R * .2, [[0, 'rgba(10,8,14,.9)'], [1, 'rgba(10,8,14,0)']]); c.beginPath(); c.arc(cx, cy, R * .2, 0, 7); c.fill(); }
  }
  else { // 베인 자국 (광선검·창), 채찍 자국, 원반 긁힌 자국: 가운데가 깊고 양끝이 가늘어요
    const g = c.createLinearGradient(0, 0, Wc, 0); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(.15, hot ? '#fff' : 'rgba(12,9,7,.8)'); g.addColorStop(.85, hot ? '#fff' : 'rgba(12,9,7,.8)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.beginPath(); c.moveTo(0, cy); c.quadraticCurveTo(cx, cy - Hc * .42, Wc, cy); c.quadraticCurveTo(cx, cy + Hc * .42, 0, cy); c.fill();
    if (!hot && kind !== 'lash') { c.fillStyle = 'rgba(30,24,18,.35)'; c.fillRect(Wc * .1, cy - Hc * .45, Wc * .8, Hc * .9); }
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return markTexC[key] = t;
}
let hitP = null, hitN = null;
// 화면 가운데가 가리키는 실제 표면: 위치, 바깥쪽 방향(법선), 거리
function surfaceHit() {
  camera.updateMatrixWorld(); const cp = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld), dir = new THREE.Vector3(0, 0, -1).transformDirection(camera.matrixWorld);
  if (xrOn) {
    const si = View3D.surfaceInfo(); if (!si.d) return null;
    if (hitP && performance.now() - hitT < 400 && Math.abs(hitD - si.d) < si.d * .35) return { p: hitP.clone(), n: hitN.clone(), d: hitD, dir };
    const p = cp.clone().addScaledVector(dir, si.d);
    // 깊이 지도로 표면 기울기 구하기: 조준점 주변 네 점을 공간에 찍어 두 방향의 차이를 외적
    let n = null; const pt = (sx, sy) => { const d = View3D.depthIn(sx - .03, sy - .03, sx + .03, sy + .03); if (!d) return null; const r = new THREE.Vector3(sx * 2 - 1, 1 - sy * 2, .5).unproject(camera).sub(cp).normalize(); return cp.clone().addScaledVector(r, d / Math.max(.3, -r.dot(new THREE.Vector3(0, 0, 1).transformDirection(camera.matrixWorld)))); };
    const L = pt(.42, .5), Rr = pt(.58, .5), U = pt(.5, .42), D = pt(.5, .58);
    if (L && Rr && U && D) { n = new THREE.Vector3().crossVectors(Rr.sub(L), U.sub(D)).normalize(); if (n.dot(dir) > 0) n.negate(); if (!isFinite(n.x) || n.dot(dir) > -.2) n = null; }
    return { p, n: n || dir.clone().negate(), d: si.d, dir };
  }
  if (dir.y < -.04) { const t = (-1.6 - cp.y) / dir.y; if (t < 40) return { p: cp.clone().addScaledVector(dir, t), n: new THREE.Vector3(0, 1, 0), d: t, dir }; } // 화면 모드: 바닥
  return null;
}
function addMark(kind, s, color, rot = Math.random() * 6.28) {
  const [w, h] = MARK_SIZE[kind], geo = new THREE.PlaneGeometry(w, h), g = new THREE.Group();
  g.position.copy(s.p).addScaledVector(s.n, .003 + marks.length * .00002); g.lookAt(tmpV.copy(g.position).add(s.n)); g.rotateZ(rot);
  const dark = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: markTex(kind, false), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, toneMapped: false }));
  g.add(dark);
  let hot = null; if (MARK_COOL[kind] > 1) { hot = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: markTex(kind, true), color: fxCol(color, 2.4), transparent: true, depthWrite: false, blending: fxBlend(), polygonOffset: true, polygonOffsetFactor: -3, toneMapped: false })); hot.position.z = .001; g.add(hot); }
  scene.add(g); marks.push({ g, hot, t0: performance.now(), cool: MARK_COOL[kind] });
  while (marks.length > MARK_MAX) { const m = marks.shift(); m.g.removeFromParent(); m.g.traverse(o => o.material?.dispose?.()); }
}
function addStuck(w, s) { // 표창·쿠나이·화살은 벽에 꽂힌 채로 남아요
  const g = new THREE.Group(); let o;
  if (w.id === 'bow' || w.id === 'xbow') { o = new THREE.Group(); o.add(mesh(cyl(.004, .004, w.id === 'xbow' ? .36 : .62, 8), new THREE.MeshBasicMaterial({ color: 0xdfe8ee }), 0, 0, w.id === 'xbow' ? -.18 : -.31, Math.PI / 2)); for (let i = 0; i < 3; i++) { const f = mesh(new THREE.PlaneGeometry(.05, .02), new THREE.MeshBasicMaterial({ color: fxCol(w.color, 2), side: THREE.DoubleSide }), 0, 0, -.02); f.rotation.z = i * 2.09; f.rotation.y = Math.PI / 2; o.add(f); }
    g.add(o); g.position.copy(s.p).addScaledVector(s.dir, -(w.id === 'xbow' ? .32 : .58)); g.lookAt(tmpV.copy(g.position).addScaledVector(s.dir, -1)); }
  else { o = throwModel(w); if (w.id === 'shuriken') o.rotation.x = Math.PI / 2; g.add(o); g.position.copy(s.p).addScaledVector(s.n, w.id === 'kunai' ? .05 : .035); g.lookAt(tmpV.copy(g.position).add(s.n)); g.rotateZ(Math.random() * 6.28); }
  scene.add(g); marks.push({ g, hot: null, t0: performance.now(), cool: 1 });
  while (marks.length > MARK_MAX) { const m = marks.shift(); m.g.removeFromParent(); }
}
function updateMarks(now) { for (const m of marks) if (m.hot) { const k = (now - m.t0) / m.cool; if (k >= 1) { m.hot.visible = false; m.hot = null; } else m.hot.material.opacity = 1 - k * k; } }
let beamMarkT = 0;

// ---------- AR 스코프 확대: 휴대폰 카메라 영상(camera-access)과 3D를 배율만큼 키워 스코프 원 안에 그려요 ----------
const SCOPE_R = { scope: .46, rail: .46, acog: .34, xbow: .3 };
const camTex = new THREE.Texture();
let scopeGl = false, scopeOv = -1, scopeLum = -1, xrBinding = null, scopeRT = null, camRT = null, scopeErr = '', scopeMode = (() => { try { return localStorage.getItem('przm.scope') || 'test'; } catch { return 'test'; } })();
// 카메라 영상이 안 오는 프레임이 있어서, 받을 때마다 복사해 두고 그 복사본을 써요 (깜빡임 방지)
const copyMat = new THREE.ShaderMaterial({ uniforms: { src: { value: camTex } }, vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'uniform sampler2D src;varying vec2 vUv;void main(){gl_FragColor=vec4(texture2D(src,vUv).rgb,1.);}', depthTest: false, depthWrite: false });
const copyScene = new THREE.Scene(); { const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), copyMat); q.frustumCulled = false; copyScene.add(q); }
const zc = new THREE.PerspectiveCamera(); zc.matrixAutoUpdate = false; zc.matrixWorldAutoUpdate = false;
const scopeMat = new THREE.ShaderMaterial({
  uniforms: { cam: { value: null }, ov: { value: null }, z: { value: 4 }, asp: { value: new THREE.Vector2(1, 1) }, R: { value: .4 } },
  vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader: `uniform sampler2D cam;uniform sampler2D ov;uniform float z;uniform vec2 asp;uniform float R;varying vec2 vUv;
    void main(){vec2 p=(vUv-.5)*asp;if(length(p)>R)discard;
      vec3 c=texture2D(cam,.5+(vUv-.5)/z).rgb;vec4 o=texture2D(ov,vUv);
      gl_FragColor=vec4(pow(o.rgb,vec3(1./2.2))+c*(1.-o.a),1.);}`,
  depthTest: false, depthWrite: false,
});
const scopeScene = new THREE.Scene(), scopeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
{ const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), scopeMat); q.frustumCulled = false; scopeScene.add(q); }
// 이번 AR 프레임의 카메라 영상(GL 텍스처)과 시점 정보를 한 번만 받아요
function xrCamInfo() {
  const frame = renderer.xr.getFrame(), ref = renderer.xr.getReferenceSpace();
  const view = frame?.getViewerPose(ref)?.views?.[0];
  if (!view) return null;
  let glTex = null;
  if (view.camera && typeof XRWebGLBinding !== 'undefined') {
    try { xrBinding ||= new XRWebGLBinding(xrSession, renderer.getContext()); glTex = xrBinding.getCameraImage(view.camera); } catch { }
  }
  return { frame, view, glTex };
}
// 상대 인식용: 카메라 영상을 작은 그림으로 내려받아요 (사람 인식 모델이 읽어요)
const grabCanvas = document.createElement('canvas'), grabCtx = grabCanvas.getContext('2d', { willReadFrequently: true });
let grabRT = null, grabBuf = null, grabImg = null, grabT = 0, grabOk = null, grabN = 0;
function grabXR(info) {
  if (!info.glTex || performance.now() - grabT < 110) return;
  const vw = info.view.camera.width, vh = info.view.camera.height, gw = 320, gh = Math.round(320 * vh / vw);
  if (!grabRT || grabRT.width !== gw || grabRT.height !== gh) { grabRT?.dispose(); grabRT = new THREE.WebGLRenderTarget(gw, gh); grabBuf = new Uint8Array(gw * gh * 4); grabCanvas.width = gw; grabCanvas.height = gh; grabImg = grabCtx.createImageData(gw, gh); }
  const target = renderer.getRenderTarget(), wasAuto = renderer.autoClear;
  renderer.xr.enabled = false;
  try {
    const pr = renderer.properties.get(camTex); pr.__webglTexture = info.glTex; pr.__webglInit = true;
    renderer.setRenderTarget(grabRT); renderer.autoClear = true; renderer.render(copyScene, scopeCam);
    renderer.readRenderTargetPixels(grabRT, 0, 0, gw, gh, grabBuf);
  } finally { renderer.xr.enabled = true; renderer.autoClear = wasAuto; renderer.setRenderTarget(target); }
  const row = gw * 4, d = grabImg.data; let sum = 0;
  for (let y = 0; y < gh; y++) d.set(grabBuf.subarray((gh - 1 - y) * row, (gh - y) * row), y * row); // 위아래 뒤집기
  for (let i = 0; i < d.length; i += 4 * 97) sum += d[i] + d[i + 1] + d[i + 2];
  grabCtx.putImageData(grabImg, 0, 0); grabT = performance.now(); grabN++;
  if (sum > 50) grabOk = true; else if (grabN > 25 && grabOk === null) grabOk = false;
}
// 실제 거리: ARCore 깊이 정보를 24x32 칸으로 요약해 둬요
const DGX = 24, DGY = 32, depthGrid = new Float32Array(DGX * DGY);
let depthT = 0, depthOn = false;
let hitSrc = null, hitD = 0, hitT = 0; const surfBuf = []; // 최근 거리 측정값 (흔들림을 줄이려고 중간값을 써요)
function hitXR(info) {
  if (!hitSrc) return;
  try {
    const r = info.frame.getHitTestResults(hitSrc); if (!r.length) return;
    const p = r[0].getPose(renderer.xr.getReferenceSpace())?.transform.position, c = info.view.transform.position; if (!p) return;
    const d = Math.hypot(p.x - c.x, p.y - c.y, p.z - c.z); hitD = hitT && performance.now() - hitT < 300 ? hitD * .5 + d * .5 : d; hitT = performance.now();
    const o = r[0].getPose(renderer.xr.getReferenceSpace()).transform.orientation; hitP = new THREE.Vector3(p.x, p.y, p.z); hitN = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(o.x, o.y, o.z, o.w)).normalize();
  } catch { }
}
function depthXR(info) {
  if (!depthOn || performance.now() - depthT < 150) return;
  let di = null; try { di = info.frame.getDepthInformation(info.view); } catch { depthOn = false; return; }
  if (!di) return;
  for (let j = 0; j < DGY; j++) for (let i = 0; i < DGX; i++) { let v = 0; try { v = di.getDepthInMeters((i + .5) / DGX, (j + .5) / DGY); } catch { } depthGrid[j * DGX + i] = v; }
  depthT = performance.now();
}
function scopeXR(info) {
  if (scopeMode === 'off') return; // 확대 끔: 그냥 카메라 화면
  if (!info?.view?.camera) { scopeErr = '이 휴대폰은 AR 확대 미지원'; return; }
  const view = info.view, glTex = info.glTex; scopeGl = !!glTex;
  const target = renderer.getRenderTarget(), vw = view.camera.width, vh = view.camera.height;
  if (!scopeRT || scopeRT.width !== vw || scopeRT.height !== vh) { scopeRT?.dispose(); scopeRT = new THREE.WebGLRenderTarget(vw, vh); camRT?.dispose(); camRT = new THREE.WebGLRenderTarget(vw, vh); camRT.n = 0; }
  // 같은 자리, 같은 방향에서 화각만 배율만큼 좁힌 카메라
  const sub = renderer.xr.getCamera().cameras[0];
  zc.matrixWorld.copy(sub.matrixWorld); zc.matrixWorldInverse.copy(sub.matrixWorldInverse); zc.projectionMatrix.copy(sub.projectionMatrix);
  const e = zc.projectionMatrix.elements; for (const i of [0, 4, 8, 12, 1, 5, 9, 13]) e[i] *= scopeZ;
  { const n = .6, f = 500; e[10] = -(f + n) / (f - n); e[14] = -2 * f * n / (f - n); } // 스코프 속에는 손에 든 무기·채찍 끈 같은 가까운 물건이 비치지 않게 (0.6m 안쪽은 잘라요)
  zc.projectionMatrixInverse.copy(zc.projectionMatrix).invert();
  const wasAuto = renderer.autoClear;
  renderer.xr.enabled = false;
  try {
    if (glTex) { const pr = renderer.properties.get(camTex); pr.__webglTexture = glTex; pr.__webglInit = true; }
    if (glTex && scopeMode !== 'direct') {
      renderer.setRenderTarget(camRT); renderer.autoClear = true; renderer.render(copyScene, scopeCam); camRT.n++;
      if ((scopeMode === 'test' && camRT.n === 20) || (scopeMode === 'copy' && camRT.n % 60 === 0)) { // 복사본이 새까만지 검사해요 (휴대폰마다 달라요). 복사 중에도 가끔 다시 봐요
        const px = new Uint8Array(4); let sum = 0;
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { renderer.readRenderTargetPixels(camRT, Math.floor(vw * (i + 1) / 4), Math.floor(vh * (j + 1) / 4), 1, 1, px); sum += px[0] + px[1] + px[2]; }
        scopeMode = sum > 40 ? 'copy' : 'direct';
      }
    }
    const camSrc = scopeMode === 'direct' ? (glTex ? camTex : null) : camRT.n ? camRT.texture : null;
    if (!camSrc) return;
    renderer.setRenderTarget(scopeRT); renderer.autoClear = true; renderer.render(scene, zc);
    if (camRT.n % 60 === 5) { const px = new Uint8Array(4); renderer.readRenderTargetPixels(scopeRT, vw >> 1, vh >> 1, 1, 1, px); scopeOv = px[3]; renderer.readRenderTargetPixels(camRT, vw >> 1, vh >> 1, 1, 1, px); scopeLum = px[0] + px[1] + px[2]; }
    renderer.setRenderTarget(target); renderer.autoClear = false;
    scopeMat.uniforms.ov.value = scopeRT.texture; scopeMat.uniforms.cam.value = camSrc; scopeMat.uniforms.z.value = scopeZ;
    scopeMat.uniforms.asp.value.set(W / H, 1); scopeMat.uniforms.R.value = SCOPE_R[adsKind] * Math.min(W, H) / H;
    renderer.render(scopeScene, scopeCam);
    scopeErr = '';
  } catch (err) { scopeErr = String(err?.message || err); }
  finally { renderer.xr.enabled = true; renderer.autoClear = wasAuto; renderer.setRenderTarget(target); }
}


// 재장전 동작: rp는 0~1 진행도. 무기 종류마다 실제 순서를 따라 총 자세와 소품을 움직여요
const ss = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const bump = (a, b, x) => x < a || x > b ? 0 : Math.sin((x - a) / (b - a) * Math.PI);
function reloadAnim(rl, rp, now, dt) {
  const P = rl.P, pos = held.position, rot = held.rotation, on = rp >= 0, x = on ? rp : 1;
  const hold = (a, b, c, d) => ss(a, b, x) * (1 - ss(c, d, x)); // a~b에 들어가서 c~d에 돌아와요
  { const pr = on ? hold(0, .12, .86, 1) : 0; pos.x -= pr * .08; pos.y += pr * .045; pos.z += pr * .04; rot.y += pr * .4; } // 장전할 때는 총을 화면 가운데로 끌어와 옆면을 보여요
  switch (rl.kind) {
    case 'mag': case 'pistol': { // 탄창 빼기 → 새 탄창 꽂기(톡) → 장전 손잡이/슬라이드
      const pist = rl.kind === 'pistol', t = on ? hold(0, .12, .86, 1) : 0;
      rot.z -= t * (pist ? .35 : .5); rot.x += t * .18; pos.y -= t * .03; pos.x -= t * .02;
      const drop = ss(.1, .34, x), ins = ss(.38, .6, x), dir = new THREE.Vector3(0, -1, pist ? -.25 : .12).normalize();
      P.old.visible = on && x > .08 && x < .36; P.old.position.copy(P.base).addScaledVector(dir, drop * .3); P.old.rotation.z = drop * .6;
      P.nw.visible = on && x > .34 && x < .62; P.nw.position.copy(P.base).addScaledVector(dir, (1 - ins) * .22);
      const clk = bump(.58, .66, x); rot.x += clk * .12; pos.y += clk * .012;
      if (pist) { const sl = bump(.72, .8, x); pos.z += sl * .03; rot.x += sl * .15; } // 슬라이드 놓기
      else { const ch = bump(.68, .84, x); pos.z += ch * .035; rot.z += ch * .25; rot.y -= ch * .1; } // 장전 손잡이 당기기
      break;
    }
    case 'revolver': { // 실린더 열기 → 총구 위로 탄피 털기 → 스피드로더 → 닫고 한 바퀴
      const open = on ? hold(0, .14, .76, .88) : 0;
      rot.z += open * .75; pos.x -= open * .03; P.piv.rotation.z = open * 1.25;
      const ej = bump(.16, .38, x); rot.x += ej * .9; pos.y += ej * .02;
      if (on && x > .26 && !P.ejected) { P.ejected = true; P.bullets.forEach(b => { b.visible = false; casing(b.getWorldPosition(new THREE.Vector3())); }); }
      const ld = bump(.4, .66, x); rot.x -= ld * .35;
      P.loader.visible = on && x > .4 && x < .64; if (P.loader.visible) { P.loader.position.copy(P.cyl.getWorldPosition(new THREE.Vector3())); P.piv.parent.worldToLocal(P.loader.position); P.loader.position.z += (1 - ss(.42, .56, x)) * .12; P.loader.rotation.z = P.piv.rotation.z; P.loader.position.x += Math.sin(-P.piv.rotation.z) * 0; }
      if (on && x > .56) { P.bullets.forEach(b => { b.visible = true; b.material.color.copy(P.lit); }); P.shots = 0; }
      if (on && x > .78 && x < .92) P.angT += dt * 18; // 닫으면서 휙 돌리기
      if (!on) { P.ejected = false; P.bullets.forEach(b => b.visible = true); }
      break;
    }
    case 'pump': { // 총을 옆으로 눕혀 아래 장전구에 한 발씩 → 펌프질
      const t = on ? hold(0, .12, .78, .88) : 0; rot.z -= t * .9; rot.x += t * .15; pos.y -= t * .02;
      const n = 4, k = on && x > .14 && x < .74 ? (x - .14) / .6 * n : -1, i = Math.floor(k), f = k - i;
      P.shell.visible = k >= 0; if (k >= 0) { P.shell.position.copy(P.port); P.shell.position.y -= (1 - ss(0, .7, f)) * .035; P.shell.position.z -= ss(.6, 1, f) * .04; pos.y += bump(.65, .95, f) * .006; }
      const pm = bump(.84, .97, x); pos.z += pm * .05; rot.x -= pm * .06;
      break;
    }
    case 'bolt': { // 노리쇠 들어 당기기 → 클립 꾹꾹 → 밀고 내리기
      const t = on ? hold(0, .1, .86, .97) : 0; rot.z -= t * .3; rot.x += t * .08;
      P.bolt.visible = on; if (on) { const up = ss(.08, .16, x) * (1 - ss(.74, .8, x)), back = ss(.16, .26, x) * (1 - ss(.64, .72, x)); P.bolt.position.copy(P.bolt0); P.bolt.position.z += back * .06; P.bolt.rotation.z = up * 1.3; P.bolt.position.y += up * .01; }
      P.clip.visible = on && x > .3 && x < .6; if (P.clip.visible) { P.clip.position.copy(P.bolt0); P.clip.position.x = 0; P.clip.position.z += .03; P.clip.position.y += .05 - ss(.34, .56, x) * .045; }
      const push = bump(.38, .47, x) + bump(.48, .57, x); pos.y -= push * .012;
      break;
    }
    case 'cell': { // 전지 배출(뒤로) → 새 전지 → 코일 차례로 켜짐
      const t = on ? hold(0, .12, .85, 1) : 0; rot.z += t * .4; rot.x += t * .1;
      P.old.visible = on && x > .1 && x < .38; P.old.position.copy(P.base); P.old.position.z += ss(.12, .36, x) * .25; P.old.position.y -= ss(.2, .36, x) * .15;
      P.nw.visible = on && x > .4 && x < .66; P.nw.position.copy(P.base); P.nw.position.z += (1 - ss(.42, .64, x)) * .2;
      const clk = bump(.62, .7, x); pos.z -= clk * .015;
      held.children.forEach(ch => { if (ch.name === 'coil' && on) ch.material.color.setScalar(x < .66 ? .3 : 1 + Math.max(0, Math.sin((x - .66) * 30)) * 1.5); });
      break;
    }
    case 'box': { // 미니건(7초): 내려서 탄통 떼기 → 새 탄통 → 탄띠 걸고 총열 손으로 돌리기
      const t = on ? hold(0, .08, .9, 1) : 0; pos.y += t * .02; rot.x += t * .2; rot.z += t * .2; pos.x -= t * .04;
      P.old.visible = on && x > .08 && x < .32; P.old.position.copy(P.base); P.old.position.y -= ss(.12, .3, x) * .35; P.old.position.x += ss(.12, .3, x) * .05; P.old.rotation.z = -ss(.12, .3, x) * .8;
      P.nw.visible = on && x > .36; P.nw.position.copy(P.base); P.nw.position.y -= (1 - ss(.38, .58, x)) * .3; P.nw.visible = on && x > .36 && x < .9;
      pos.y += bump(.56, .62, x) * .012;
      const sp = held.getObjectByName('spin'); if (sp && on && x > .64 && x < .84) sp.rotation.z += dt * 9;
      break;
    }
    case 'tube': { // 총구를 내리고 앞으로 탄 넣기
      const t = on ? hold(0, .15, .8, .95) : 0; rot.x -= t * .7; pos.y -= t * .04;
      P.round.visible = on && x > .25 && x < .62; if (P.round.visible) P.round.position.set(0, .02, -.75 + ss(.28, .6, x) * .25);
      pos.z += bump(.56, .64, x) * .02;
      break;
    }
    case 'xbow': { // 총구를 바닥 쪽으로 → 시위 당겨 걸기 → 화살 얹기
      const t = on ? hold(0, .14, .82, .96) : 0; rot.x += t * .25; rot.z += t * .3; pos.y += t * .02;
      const cock = bump(.2, .55, x); pos.z += cock * .06; rot.x += cock * .1;
      P.bolt.visible = on && x > .58 && x < .82; if (P.bolt.visible) P.bolt.position.y = .03 + (1 - ss(.6, .76, x)) * .05;
      break;
    }
    case 'tank': { // 연료통 돌려 빼기 → 새 통 → 압력 빼기(김)
      const t = on ? hold(0, .12, .84, .98) : 0; rot.z -= t * .45; rot.x += t * .12;
      P.old.visible = on && x > .12 && x < .42; P.old.position.copy(P.base); P.old.rotation.z = ss(.12, .26, x) * 2; P.old.position.x += ss(.24, .4, x) * .15; P.old.position.y -= ss(.3, .42, x) * .15;
      P.nw.visible = on && x > .44 && x < .72; P.nw.position.copy(P.base); P.nw.position.x += (1 - ss(.46, .62, x)) * .15; P.nw.rotation.z = (1 - ss(.6, .72, x)) * -2;
      if (on && x > .76 && !P.vent) { P.vent = true; burst(muzzleWorld(new THREE.Vector3()), held.userData.w.color, 14, 1.2, .04, 500); }
      if (!on) P.vent = false;
      break;
    }
  }
  if (rl.kind === 'revolver') { P.ang += (P.angT - P.ang) * Math.min(1, dt * 14); P.cyl.rotation.z = P.ang; }
}
function casing(p) { // 떨어지는 탄피
  const o = mesh(cyl(.005, .005, .02, 8), new THREE.MeshStandardMaterial({ color: 0xd4a640, metalness: .9, roughness: .3 })); o.position.copy(p); scene.add(o);
  const v = new THREE.Vector3(rnd(-.3, .3), rnd(-.2, .4), rnd(-.2, .2)), t0 = performance.now();
  fx.push({ o, t: t0, life: 900, upd(k) { const s = k * .9; o.position.set(p.x + v.x * s, p.y + v.y * s - 4.9 * s * s, p.z + v.z * s); o.rotation.x += .3; o.rotation.z += .2; } });
}

const View3D = {
  ready: true,
  get gyro() { return useGyro; },
  get yaw() { const f = tmpV.set(0, 0, -1).applyQuaternion(camera.quaternion); return (Math.atan2(f.x, -f.z) / D2R + 360) % 360; },
  get pitch() { const f = tmpV.set(0, 0, -1).applyQuaternion(camera.quaternion); return Math.asin(Math.max(-1, Math.min(1, f.y))) / D2R; },
  start(m) {
    mode = m; active = true; canvas.style.display = 'block'; resize();
    if (!vtex && video.srcObject) { vtex = new THREE.VideoTexture(video); vtex.colorSpace = THREE.SRGBColorSpace; }
    camVideo = !!video.srcObject;
    scene.background = camVideo && !xrOn ? vtex : null; arena.visible = !camVideo && !xrOn; fitVideo();
    video.addEventListener('loadedmetadata', fitVideo);
    useGyro = false; ori.has = false;
  },
  stop() { ropeFree(); View3D.clearMarks(); [flamePool, mistPool].forEach(P => P?.age.fill(1e9)); beamTo = 0; for (const [, t] of tags) scene.remove(t.o); tags.clear(); zoom = zoomT = 1; adsKind = null; adsK = 0; if (xrSession) { try { xrSession.end(); } catch { } } active = false; canvas.style.display = 'none'; for (const [, o] of droneMeshes) scene.remove(o); droneMeshes.clear(); fx.splice(0).forEach(f => f.o.removeFromParent()); if (vtex) { vtex.dispose(); vtex = null; } },
  get xrOk() { return xrOk; },
  get xrWhy() { return xrWhy; },
  xrErr: '',
  get xr() { return xrOn; },
  // 휴대폰(카메라)의 공간 위치와 바라보는 방향(라디안). AR에서는 실제로 걸어 다닌 위치예요
  camPose() { camera.updateMatrixWorld(); const p = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld), f = new THREE.Vector3(0, 0, -1).transformDirection(camera.matrixWorld); return { x: p.x, y: p.y, z: p.z, yaw: Math.atan2(-f.x, -f.z), f: [f.x, f.y, f.z] }; },
  toScreen(x, y, z) { camera.updateMatrixWorld(); const v = new THREE.Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse); const behind = v.z > -.05; v.applyMatrix4(camera.projectionMatrix); const sx = (v.x + 1) / 2 * W, sy = (1 - v.y) / 2 * H; return { x: behind ? W - sx : sx, y: behind ? H - sy : sy, behind, vis: !behind && sx > 0 && sx < W && sy > 0 && sy < H }; },
  get fov() { return camera.fov; },
  get scopeErr() { return scopeErr; },
  get scopeMode() { return scopeMode; },
  get scopeDbg() { return `${scopeMode} · 영상 ${scopeGl ? 'O' : 'X'} · 프레임 ${camRT?.n || 0} · 덮개 ${scopeOv} · 밝기 ${scopeLum}${scopeErr ? ' · ' + scopeErr : ''}`; },
  // 확대 화면이 까맣게 나오는 휴대폰을 위해 방식을 손으로 바꿔요: 복사 → 직접 → 확대 끔
  cycleScope() { scopeMode = { test: 'direct', copy: 'direct', direct: 'off', off: 'copy' }[scopeMode] || 'copy'; if (camRT) camRT.n = 0; try { localStorage.setItem('przm.scope', scopeMode); } catch { } return scopeMode; },
  grabOn: false,
  get grab() { return grabT && performance.now() - grabT < 400 ? grabCanvas : null; },
  get grabOk() { return grabOk; },
  get depthOn() { return depthOn; },
  // 화면 비율 좌표(0~1) 상자 안의 실제 거리 중간값 (m). 깊이 정보가 없으면 null
  depthIn(x0, y0, x1, y1) {
    if (!depthOn || performance.now() - depthT > 600) return null;
    const v = [];
    for (let j = Math.max(0, Math.floor(y0 * DGY)); j <= Math.min(DGY - 1, Math.floor(y1 * DGY)); j++) for (let i = Math.max(0, Math.floor(x0 * DGX)); i <= Math.min(DGX - 1, Math.floor(x1 * DGX)); i++) { const d = depthGrid[j * DGX + i]; if (d > .2) v.push(d); }
    if (v.length < 2) return null;
    v.sort((a, b) => a - b); return v[Math.floor(v.length * .35)]; // 가까운 쪽(사람) 위주
  },
  // 근접무기 끝(채찍은 끈 끝)의 화면 위치
  tipScreen() {
    if (!held?.userData.tip) return null;
    const v = rope?.init ? rope.p[WHIP_N - 1].clone() : held.userData.tip.getWorldPosition(new THREE.Vector3());
    camera.updateMatrixWorld(); v.project(camera); if (v.z > 1) return null;
    return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H };
  },
  surfaceInfo() { const t = performance.now(), r = surfBuf.filter(x => t - x.t < 700); if (r.length >= 3) { const ds = r.map(x => x.d).sort((a, b) => a - b), dep = r.filter(x => x.src === 'depth').length; return { d: ds[Math.floor(ds.length / 2)], src: (dep >= r.length / 2 ? '깊이 센서' : '벽 감지') + ` ${r.length}회 측정` }; } return { d: null, src: depthOn ? '깊이 센서 대기' : hitSrc ? '벽 찾는 중' : '센서 없음' }; },
  // 화면 가운데 실제 표면까지 거리(m): 깊이 지도 → 히트 테스트 순서. 모르면 null
  surfaceD() { return View3D.surfaceInfo().d; },
  endXR() { if (xrSession) try { xrSession.end(); } catch { } },
  // 버튼을 누른 바로 그 순간에 불러야 해요 (브라우저 규칙)
  startXR(onFrame, onEnd) {
    if (!xrOk) return Promise.resolve(false);
    const root = document.getElementById('s-game');
    grabOk = null; grabN = 0; grabT = 0; depthT = 0;
    return navigator.xr.requestSession('immersive-ar', { requiredFeatures: ['local'], optionalFeatures: ['dom-overlay', 'camera-access', 'depth-sensing', 'hit-test'], domOverlay: { root }, depthSensing: { usagePreference: ['cpu-optimized'], dataFormatPreference: ['luminance-alpha', 'float32'] } })
      .then(async ses => {
        // 깊이 정보는 우리가 직접 읽어요. three.js가 GPU 방식으로 읽으려다 멈추지 않게 목록에서 숨겨요
        const feats = ses.enabledFeatures || [];
        depthOn = feats.includes('depth-sensing') && ses.depthUsage === 'cpu-optimized';
        if (feats.includes('depth-sensing')) Object.defineProperty(ses, 'enabledFeatures', { get: () => feats.filter(f => f !== 'depth-sensing') });
        renderer.xr.enabled = true; renderer.xr.setReferenceSpaceType('local');
        await renderer.xr.setSession(ses);
        xrSession = ses; xrOn = true; xrFrameCb = onFrame; root.classList.add('xr');
        // 거리 센서 2: 화면 가운데 광선이 실제 벽·바닥에 닿는 점 (ARCore 히트 테스트)
        hitSrc = null; hitT = 0; if (feats.includes('hit-test')) ses.requestReferenceSpace('viewer').then(vs => ses.requestHitTestSource({ space: vs })).then(src => { hitSrc = src; }).catch(() => { });
        // 공식 AR 예제와 같은 구성: 3D 캔버스는 화면 오버레이 밖(body)에 두고 숨기지 않아요
        canvasHome = canvas.parentNode; canvasNext = canvas.nextSibling; document.body.appendChild(canvas); canvas.style.display = 'block';
        scene.background = null; arena.visible = false;
        renderer.setAnimationLoop(t => xrFrameCb?.(t));
        xrBinding = null;
        ses.addEventListener('end', () => { try { hitSrc?.cancel(); } catch { } hitSrc = null; xrOn = false; xrBinding = null; xrSession = null; renderer.setAnimationLoop(null); renderer.xr.enabled = false; root.classList.remove('xr'); if (canvasHome) { canvasHome.insertBefore(canvas, canvasNext); canvasHome = null; } canvas.style.display = active ? 'block' : 'none'; onEnd?.(); });
        return true;
      }).catch(e => { View3D.xrErr = (e?.name || '') + ' ' + (e?.message || e); return false; });
  },
  distTo(yaw, pitch, dist) { return dirFrom(yaw, pitch, dist).distanceTo(camera.position); },
  snapCam() { camera.updateMatrixWorld(); return { q: camera.quaternion.clone(), p: camera.position.clone(), fov: camera.fov, W, H }; },
  // 상대 머리 위 무기: 화면 위치 + 실제 크기(키 1.7m 또는 어깨 폭)로 거리를 재서 공간에 고정
  tagWeapon(id, w, sx, sy, size, snap) {
    const th = Math.tan(snap.fov * D2R / 2), pxPerM1 = snap.H / (2 * th); // 1m 거리에서 1m가 차지하는 화면 픽셀
    const dist = THREE.MathUtils.clamp(size.d ? size.d : size.h ? size.hm * pxPerM1 / size.h : size.wm * pxPerM1 / size.w, .8, 25);
    const nx = (sx / snap.W) * 2 - 1, ny = 1 - (sy / snap.H) * 2;
    const dir = new THREE.Vector3(nx * th * snap.W / snap.H, ny * th, -1).normalize().applyQuaternion(snap.q);
    const head = snap.p.clone().addScaledVector(dir, dist / Math.max(.3, -new THREE.Vector3(nx * th * snap.W / snap.H, ny * th, -1).normalize().z));
    const target = head.add(new THREE.Vector3(0, Math.max(.26, 100 * dist / pxPerM1), 0)); // 이름표(약 55px) 위로 비켜서
    let t = tags.get(id);
    if (!t || t.wid !== w.id) {
      if (t) scene.remove(t.o);
      const o = new THREE.Group(), gun = buildWeapon(w);
      const box = new THREE.Box3().setFromObject(gun), sz = box.getSize(new THREE.Vector3()), len = Math.max(sz.x, sz.y, sz.z) || 1;
      gun.scale.setScalar(.4 / len); box.getCenter(sz); gun.position.copy(sz.multiplyScalar(-.4 / len));
      const pivot = new THREE.Group(); pivot.add(gun); o.add(pivot);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(.15, .006, 8, 40), new THREE.MeshBasicMaterial({ color: fxCol(w.color, 2.5), transparent: true, opacity: .8 })); ring.rotation.x = Math.PI / 2; ring.position.y = -.1; o.add(ring);
      o.position.copy(target); scene.add(o);
      t = { o, pivot, wid: w.id, tgt: target.clone(), seen: performance.now(), n: 0 };
      tags.set(id, t);
    }
    // 흔들림 줄이기: 새 측정값과 지난 목표를 섞되, 크게 벗어나면(사람이 움직임) 바로 따라가요
    const jump = t.tgt.distanceTo(target);
    t.tgt.lerp(target, jump > .9 ? 1 : t.n < 3 ? .6 : .35); t.n++;
    t.seen = performance.now();
  },
  get zoom() { return xrOn ? 1 : zoom; },
  aim(kind, z) { adsKind = kind; scopeZ = z || 1; zoomT = xrOn ? 1 : z || 1; },
  setLook(yaw, pitch) { manualYaw = yaw; manualPitch = pitch; },
  setWeapon(w) {
    if (heldId === w.id) return;
    if (held) camera.remove(held);
    ropeFree();
    held = buildWeapon(w); heldId = w.id; held.scale.setScalar(.62); camera.add(held);
    held.traverse(o => { if (o.isMesh) o.renderOrder = 10; });
    swing = 0; kick = 0; throwHide = 0;
  },
  project(yaw, pitch, dist, size) {
    const p = dirFrom(yaw, pitch, dist);
    const v = tmpV2.copy(p).applyMatrix4(camera.matrixWorldInverse);
    if (v.z > -0.05) { const f = tmpV.set(0, 0, -1).applyQuaternion(camera.quaternion); const dy = ((Math.atan2(p.x, -p.z) - Math.atan2(f.x, -f.z)) / D2R + 540) % 360 - 180; return { x: 0, y: 0, r: 0, vis: false, dy }; }
    const s = p.clone().project(camera);
    const x = (s.x + 1) / 2 * W, y = (1 - s.y) / 2 * H;
    const r = size / -v.z / Math.tan(camera.fov * D2R / 2) * H / 2;
    const f = tmpV.set(0, 0, -1).applyQuaternion(camera.quaternion), dy = ((Math.atan2(p.x, -p.z) - Math.atan2(f.x, -f.z)) / D2R + 540) % 360 - 180;
    return { x, y, r, vis: x > -r && x < W + r && y > -r && y < H + r, dy };
  },
  fire(w, dist) {
    if (w.id === 'bow' || w.id === 'xbow') return shootArrow(w, dist);
    kick = 1;
    const rv = held?.userData.rl; if (rv?.kind === 'revolver') { const P = rv.P; P.bullets[P.shots % 6].material.color.set(0x2a2218); P.shots++; P.angT += Math.PI / 3; } // 쏜 칸은 빈 탄피로 어두워지고 실린더가 한 칸(60도) 돌아요
    camera.updateMatrixWorld(); const to = aimPoint(Math.min(dist || 40, 60), new THREE.Vector3()); // 쏜 순간의 방향으로 공간에 고정
    // 총구 끝에서 출발해 쏜 순간의 조준점으로: 두 점 모두 공간에 고정되니 화면을 돌려도 휘지 않아요
    held?.updateMatrixWorld(true); const from = muzzleWorld(new THREE.Vector3());
    const big = w.dmg >= 40 || w.fire === 'charge';
    tracer(from, to, w.color, big ? .035 : .018, big ? 160 : 120);
    if (w.id === 'shotgun') for (let i = 0; i < 5; i++) tracer(from, to.clone().add(new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(.6)), w.color, .012, 100);
    if (big) bolt(from, to, w.color, .01, 160);
    flash(muzzleWorld(new THREE.Vector3()), w.color, big ? .035 : .022, 70);
  },
  // 빗나간 탄이 실제 표면에 남기는 자국 (명중한 경우엔 부르지 않아요)
  mark(w) {
    const s = surfaceHit(); if (!s) return;
    const melee = w.fire === 'melee', maxD = melee ? (w.id === 'whip' ? 2.2 : 1.6) : w.range + 1; if (s.d > maxD) return;
    const kind = MARK_OF(w), stuck = ['shuriken', 'kunai', 'bow', 'xbow'].includes(w.id);
    const delay = w.fire === 'throw' ? (w.id === 'disc' ? Math.max(250, s.d / w.speed * 1000) : s.d / w.speed * 1000) : w.id === 'bow' || w.id === 'xbow' ? Math.max(180, s.d / 45 * 1000) : 0;
    const rot = melee ? Math.atan2(-padVY, padVX) || (swingDir > 0 ? .3 : -.3) : undefined;
    const go = () => { addMark(kind, s, w.color, rot); if (stuck) addStuck(w, s); };
    delay ? setTimeout(go, delay) : go();
  },
  markBeam(w) { const t = performance.now(); if (t - beamMarkT < (w.id === 'flame' ? 160 : 260)) return; beamMarkT = t; const s = surfaceHit(); if (s && s.d <= w.range + .5) { s.p.add(new THREE.Vector3(rnd(-.06, .06), rnd(-.06, .06), rnd(-.06, .06))); addMark(MARK_OF(w), s, w.color); } },
  get markN() { return marks.length; },
  clearMarks() { marks.splice(0).forEach(m => m.g.removeFromParent()); },
  melee(w, dir) { if (!padOn) swing = 1; swingDir = dir ? Math.sign(dir) || 1 : -swingDir; }, // 컨트롤러를 쓰는 중엔 정해진 휘두르기 동작 없이 손 움직임만
  pad(x, y, on, sens = 1) { padX = x * sens; padY = y * sens; padOn = on; },
  throwIt(w, dist, ms) {
    if (w.id === 'disc') return throwDisc(w, dist, ms);
    throwHide = 1;
    const o = throwModel(w); o.scale.setScalar(1.4); scene.add(o);
    camera.updateMatrixWorld(); const from = muzzleWorld(new THREE.Vector3()), to = aimPoint(Math.min(dist || 12, 40), new THREE.Vector3());
    fx.push({ o, t: performance.now(), life: ms, upd(k) { o.position.lerpVectors(from, to, k); o.position.y += Math.sin(k * Math.PI) * .15; o.rotation.z += .5; o.rotation.y += w.id === 'disc' ? .3 : 0; } });
  },
  impact(dist, color) { const p = aimPoint(dist, new THREE.Vector3()); burst(p, color, 18, 3, .12, 400); flash(p, color, .25, 200); },
  beam(on, w) { beamOn = on; if (beamOn && w) beamColor = w; if (!on) beamTo = 0; },
  beamHit(d) { beamTo = d || 0; },
  reload(ms) { reloadT = performance.now(); reloadDur = ms; },
  charge(k) { chargeK = k; },
  spin(k) { spinV = k; },
  explode(d) { const p = dirFrom(d.yaw, d.pitch, d.dist); burst(p, d.c, d.k === 'B' ? 160 : 60, d.k === 'B' ? 14 : 7, d.k === 'B' ? .5 : .22, 900); burst(p, '#ffd23d', 30, 4, .15, 600); flash(p, d.c, d.k === 'B' ? 4 : 1.1, 450); },
  droneShot(d) { const p = dirFrom(d.yaw, d.pitch, d.dist), to = tmpV.set(rnd(-.3, .3), -.2, -.3).applyQuaternion(camera.quaternion).add(camera.position).clone(); bolt(p, to, '#ff2a2a', .04, 220); },
  syncDrones(list, t) {
    const alive = new Set();
    for (const d of list) {
      if (d.dead) continue;
      alive.add(d);
      let o = droneMeshes.get(d);
      if (!o) { o = buildDrone(d); scene.add(o); droneMeshes.set(d, o); }
      o.position.copy(dirFrom(d.yaw, d.pitch, d.dist));
      o.lookAt(camera.position); if (d.k === 'B') o.rotation.set(0, o.rotation.y, 0);
      o.position.y += Math.sin(t / 400 + d.spin) * .05;
      o.userData.rotors?.forEach(r => r.rotation.y += .9);
      o.getObjectByName('ring')?.rotateZ(.01);
      const e = o.userData.eyeMat;
      if (d.charge) e.color.setRGB(4 + Math.sin(t / 50) * 2, .2, .2); else if (t < d.frz) e.color.setRGB(.6, 2.2, 3); else e.color.copy(o.userData.base);
    }
    for (const [d, o] of droneMeshes) if (!alive.has(d)) { scene.remove(o); droneMeshes.delete(d); }
  },
  render(t) {
    if (!active) return;
    const now = performance.now(), dt = Math.min(.05, (now - last) / 1000); last = now;
    // 조준 배율
    adsK += ((adsKind ? 1 : 0) - adsK) * Math.min(1, dt * 14);
    if (!xrOn && Math.abs(zoomT - zoom) > .001) { zoom += (zoomT - zoom) * Math.min(1, dt * 12); if (Math.abs(zoomT - zoom) < .002) zoom = zoomT; applyZoom(); }
    // 시점
    if (xrOn) { useGyro = true; camera.updateMatrixWorld(true); } // AR이 카메라 위치·회전을 직접 줘요
    else if (ori.has) { useGyro = true; orientQuat(qTarget); qOri.slerp(qTarget, .5); camera.quaternion.copy(qOri); }
    else { camera.rotation.set(manualPitch * D2R, -manualYaw * D2R, 0, 'YXZ'); }
    if (!xrOn) camera.updateMatrixWorld();
    // 무기 애니메이션
    if (held) {
      const w = held.userData.w, bob = held.userData.whip ? 0 : Math.sin(now / 420) * .006, melee = w.fire === 'melee';
      kick = Math.max(0, kick - dt * 9); swing = Math.max(0, swing - dt * 3.2); throwHide = Math.max(0, throwHide - dt * 2.2);
      const rp = reloadT && now - reloadT < reloadDur ? (now - reloadT) / reloadDur : -1;
      const sm = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
      const rl = !melee && held.userData.rl;
      const rk = rp < 0 || rl ? 0 : sm(0, .22, rp) * (1 - sm(.78, 1, rp)); // 내렸다가 올리기 (전용 동작이 없는 무기)
      const clack = rp < 0 || rl ? 0 : Math.sin(Math.min(1, Math.max(0, (rp - .42) / .14)) * Math.PI); // 탄창 끼우는 순간 톡
      const portrait = W < H;
      const pistol = w.cat === '권총'; // 권총은 작아서 화면 안쪽으로 당겨 들어요 (리볼버 실린더가 보이게)
      held.position.set(pistol ? (portrait ? .065 : .14) : portrait ? .12 : .24, (pistol ? (portrait ? -.105 : -.1) : portrait ? -.17 : -.14) + bob - rk * .1 - throwHide * .15, (pistol ? -.3 : -.38) + kick * .04);
      held.rotation.set(kick * .12 + rk * .28 + clack * .06, (w.id === 'revolver' ? -.32 : .04) - rk * .15, rk * .55); // 리볼버는 살짝 돌려 실린더 옆면이 보여요
      held.position.y += clack * .018; held.position.x -= rk * .03;
      if (rl) reloadAnim(rl, rp, now, dt);
      if (melee) {
        // 컨트롤러 위치를 그대로 무기 자세로: 스프링으로 부드럽게 따라가서 떨리지 않아요
        const sk = 420, sc = 2 * Math.sqrt(sk), hdt = Math.min(dt, .025);
        padVX += (((padOn ? padX : 0) - padSX) * sk - padVX * sc) * hdt; padSX += padVX * hdt;
        padVY += (((padOn ? padY : 0) - padSY) * sk - padVY * sc) * hdt; padSY += padVY * hdt;
        const X = Math.max(-1.3, Math.min(1.3, padSX)), Y = Math.max(-1.3, Math.min(1.3, padSY)), s = padOn ? 0 : Math.sin(swing * Math.PI);
        // 무기 끝이 컨트롤러가 가리키는 곳을 따라가요: 손은 화면 오른쪽 아래, 끝은 컨트롤러 위치에 해당하는 화면 지점
        const ud = held.userData, whip = !!ud.whip;
        if (ud.tipDir) {
          // 컨트롤러 위치 → 화면의 한 점. 무기 끝이 그 점 위로 오도록 손목 방향을 정해요
          const L = ud.tipLen * held.scale.x, th = Math.tan(camera.fov * D2R / 2), sx = X * .85, sy = -Y * .85 + (whip ? .25 : .2);
          const grip = tmpV.set(.06 + X * .02, -.16 - Y * .01, -.3);
          const zt = -(.3 + L * .75), T = tmpV2.set(sx * th * camera.aspect * -zt, sy * th * -zt, zt);
          if (whip) { // 채찍: 손잡이(봉) 끝이 컨트롤러가 가리키는 화면 지점에 오도록 손 전체가 따라가요
            const zt2 = -.6, E = tmpV2.set(sx * .75 * th * camera.aspect * -zt2, (sy * .75 - .1) * th * -zt2, zt2), sh = new THREE.Vector3(.14, -.4, -.1);
            const d = E.clone().sub(sh).normalize(); grip.copy(E).addScaledVector(d, -L);
            held.position.copy(grip); held.quaternion.setFromUnitVectors(ud.tipDir, d);
          } else { held.position.copy(grip); held.quaternion.setFromUnitVectors(ud.tipDir, T.sub(grip).normalize()); }
        } else {
          held.rotation.set(-.12 - Y * .95 - s * .9, X * .5 + swingDir * s * .6, -X * .7 + swingDir * s * .5);
          held.position.x += -X * .03 - .05 - swingDir * s * .12; held.position.y += -Y * .06 - .02;
        }
      }
      if (adsK > .001 && !melee && w.fire !== 'beam' && w.id !== 'minigun') { // 조준 (화염·냉기·번개·미니건은 허리 높이 그대로): 총을 화면 가운데로 올려 눈높이에 맞춰요
        const tx = 0, ty = -.093 + bob * .3 - rk * .1, tz = -.3 + kick * .025;
        held.position.x += (tx - held.position.x) * adsK; held.position.y += (ty - held.position.y) * adsK; held.position.z += (tz - held.position.z) * adsK;
        held.rotation.x *= 1 - adsK * .6; held.rotation.y *= 1 - adsK; held.rotation.z *= 1 - adsK * .7;
      }
      held.visible = !(adsK > .85 && SCOPE_R[adsKind]);
      const sp = held.getObjectByName('spin'); if (sp) sp.rotation.z += spinV * .6;
      held.children.forEach(ch => { if (ch.name === 'coil' && rp < 0) ch.material.color.setScalar(1 + chargeK * 5); });
      const ar = held.getObjectByName('arrow'); if (ar) { ar.position.z = -.25 + chargeK * .12; ar.visible = now - bowShotT > 450 && !(reloadT && now - reloadT < reloadDur); } // 재장전이 끝나야 새 화살
      const bw = held.userData.bow;
      if (bw) { // 활: 당긴 정도(k)만큼 날개가 휘고 시위가 화살 끝을 잡고 뒤로
        const since = now - bowShotT, rel = since < 380 ? Math.exp(-since / 70) * Math.cos(since / 22) : 0; // 놓은 뒤 시위 떨림
        const k = Math.max(0, chargeK), flex = k * .22 - rel * .05;
        // 활 자세: 팔을 쭉 뻗어 손잡이가 화면 가운데 약간 오른쪽 아래, 위 날개가 화면 위로 빠져요
        const bob2 = Math.sin(now / 420) * .004;
        held.position.set(.03 - adsK * .02, -.06 + bob2 + adsK * .015 - rk * .12, -.17 - k * .015);
        held.rotation.set(kick * .05 + rk * .5, 0, -k * .04 + rk * .3);
        bw.limbs.forEach(l => l.piv.rotation.x = l.sy * flex);
        held.updateMatrixWorld(true);
        const tl = bw.limbs.map(l => bw.b.worldToLocal(l.tip.getWorldPosition(new THREE.Vector3())));
        // 쉬면 시위가 일자, 당기면 화살 끝이 내 얼굴 앞(화면 아래 가운데)까지 와요
        const braceW = bw.b.localToWorld(new THREE.Vector3(0, .03, (tl[0].z + tl[1].z) / 2 - rel * .03));
        const drawW = new THREE.Vector3(0, -.075, -.085).applyMatrix4(camera.matrixWorld);
        const np = bw.b.worldToLocal(braceW.lerp(drawW, k));
        bw.strs.forEach((m, i) => { const tp = tl[i]; m.position.copy(tp).add(np).multiplyScalar(.5); m.scale.set(1, tp.distanceTo(np), 1); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), np.clone().sub(tp).normalize()); });
        bw.arrow.position.copy(np); bw.arrow.visible = (since > 450 && !(reloadT && now - reloadT < reloadDur)) || k > 0;
        { const rest = bw.b.localToWorld(new THREE.Vector3(0, .03, bw.RZ)), nw = bw.b.localToWorld(np.clone()); if (rest.distanceToSquared(nw) > 1e-6) { bw.arrow.lookAt(k > .05 ? rest : aimPoint(30, new THREE.Vector3())); bw.arrow.rotateY(Math.PI); } } // 화살은 활 손잡이의 화살 받침을 지나요
      }
      const blade = held.getObjectByName('blade'); if (blade) blade.scale.x = blade.scale.z = 1 + Math.sin(now / 30) * .08;
      const wp = held.userData.whip;
      if (wp) {
        held.updateMatrixWorld(true);
        const R = rope || ropeMake(wp.color), a = wp.anchor.getWorldPosition(new THREE.Vector3());
        const dir = new THREE.Vector3(0, 1, 0).transformDirection(wp.s.matrixWorld); // 손잡이가 가리키는 방향
        if (!R.init) { for (let i = 0; i < WHIP_N; i++) { const v = a.clone().addScaledVector(dir, i * WHIP_L * .3).add(new THREE.Vector3(0, -i * WHIP_L * .9, 0)); R.p[i] = v; R.q[i] = v.clone(); } R.init = true; }
        // 위치 기반 물리(Verlet): 손잡이만 끈을 끌고, 가만히 있으면 중력으로 늘어져 멈춰요
        const sub = 4, h = Math.min(dt, .033) / sub, grav = -9.8 * h * h, damp = .985;
        for (let st = 0; st < sub; st++) {
          const vmax = 30 * h; // 한 마디가 한 번에 너무 멀리 튀지 않게 (초속 30m 제한)
          for (let i = 1; i < WHIP_N; i++) { const p = R.p[i], q = R.q[i]; let vx = (p.x - q.x) * damp, vy = (p.y - q.y) * damp, vz = (p.z - q.z) * damp; const vl = Math.hypot(vx, vy, vz); if (vl > vmax) { const k = vmax / vl; vx *= k; vy *= k; vz *= k; } q.copy(p); p.x += vx; p.y += vy + grav; p.z += vz; }
          R.p[0].copy(a); R.q[0].copy(a);
          for (let it = 0; it < 10; it++) {
            R.p[1].lerp(tmpV.copy(a).addScaledVector(dir, WHIP_L), .8); // 손잡이에 붙은 첫 마디는 손잡이 방향 그대로
            // 굽힘 강성: 두 칸 떨어진 마디끼리 거리를 유지해 손잡이 쪽은 뻣뻣하고 끝은 부드러워요
            for (let i = 0; i < WHIP_N - 2; i++) {
              const kb = .35 * Math.pow(1 - i / WHIP_N, 2) + .02, p0 = R.p[i], p2 = R.p[i + 2], d = tmpV2.subVectors(p2, p0), len = d.length() || 1e-6, diff = (len - WHIP_L * 1.97) / len;
              if (diff < 0) { if (i === 0) p2.addScaledVector(d, -diff * kb); else { p0.addScaledVector(d, diff * kb * .5); p2.addScaledVector(d, -diff * kb * .5); } }
            }
            for (let i = 0; i < WHIP_N - 1; i++) {
              const p0 = R.p[i], p1 = R.p[i + 1], d = tmpV2.subVectors(p1, p0), len = d.length() || 1e-6, diff = (len - WHIP_L) / len;
              if (i === 0) p1.addScaledVector(d, -diff); else { p0.addScaledVector(d, diff * .5); p1.addScaledVector(d, -diff * .5); }
            }
          }
        }
        const up = new THREE.Vector3(0, 1, 0);
        R.segs.forEach((m, i) => { const p0 = R.p[i], p1 = R.p[i + 1]; m.position.addVectors(p0, p1).multiplyScalar(.5); const d = tmpV2.subVectors(p1, p0); m.scale.set(1, d.length(), 1); m.quaternion.setFromUnitVectors(up, d.normalize()); });
        const tipP = R.p[WHIP_N - 1], tipV = tipP.distanceTo(R.q[WHIP_N - 1]) / h;
        R.tip.position.copy(tipP); R.tip.scale.setScalar(.04 + Math.min(.08, tipV * .004));
        if (tipV > 18 && now - R.crackT > 250) { R.crackT = now; flash(tipP.clone(), wp.color, .05, 120); burst(tipP.clone(), wp.color, 8, 1.5, .05, 220); } // 끝이 소리 속도처럼 빨라지면 '딱'
        R.group.visible = held.visible;
      }
      const hd = held.getObjectByName('held'); if (hd) { hd.visible = throwHide < .5 && now > discOut; hd.rotation.z += .02; }
    }
    // 지속 무기: 화염 / 냉기 / 번개
    updateSpecial(dt, now); updateMarks(now);
    // 상대 머리 위 무기
    for (const [id, t] of tags) {
      const age = now - t.seen;
      if (age > 1500) { scene.remove(t.o); tags.delete(id); continue; }
      t.o.position.lerp(t.tgt, Math.min(1, dt * 10));
      t.pivot.rotation.y += dt * 1.4; t.pivot.position.y = Math.sin(now / 500) * .02;
      const k = age > 900 ? 1 - (age - 900) / 600 : 1; t.o.scale.setScalar(Math.max(.01, k));
    }
    // 이펙트 진행
    for (let i = fx.length - 1; i >= 0; i--) { const f = fx[i], k = (now - f.t) / f.life; if (k >= 1) { f.o.removeFromParent(); fx.splice(i, 1); } else f.upd(k, dt); }
    if (xrOn) {
      try { renderer.render(scene, camera); const info = xrCamInfo(); if (info) { if (View3D.grabOn) { try { grabXR(info); } catch { } } depthXR(info); hitXR(info); { const d = View3D.depthIn(.46, .46, .54, .54), src = d ? 'depth' : hitSrc && performance.now() - hitT < 400 ? 'hit' : ''; if (src) { surfBuf.push({ d: d || hitD, src, t: performance.now() }); if (surfBuf.length > 24) surfBuf.shift(); } } if (adsK > .85 && SCOPE_R[adsKind]) scopeXR(info); } View3D.dbg = `XR 그리기 ${renderer.info.render.calls}개 · 효과 ${fx.length} · 총알 ${tracerN} · 카메라 ${camera.position.toArray().map(v => v.toFixed(1)).join(',')} · 화각 ${camera.fov.toFixed(0)} · 무기 ${held ? 'O' : 'X'}`; }
      catch (e) { View3D.dbg = 'XR 오류: ' + (e?.message || e); }
    } else if (PLAIN) renderer.render(scene, camera); else composer.render();
  },
};
let beamColor = null, beamTo = 0;
// ---------- 입자 효과 (불길, 냉기 김) ----------
const P_VS = 'attribute float aSize;attribute vec4 aCol;uniform float uScale;varying vec4 vCol;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;gl_PointSize=min(aSize*projectionMatrix[1][1]*uScale/max(.05,-mv.z),uScale*.9);vCol=aCol;vCol.a*=smoothstep(.12,.45,-mv.z);}'; // 눈앞에 너무 가까운 입자는 흐리게
const P_FS = 'uniform float uSoft;varying vec4 vCol;void main(){vec2 d=gl_PointCoord-.5;float r=length(d)*2.;if(r>1.)discard;float a=pow(1.-r,uSoft)*vCol.a;gl_FragColor=vec4(vCol.rgb,a);}';
function makePool(n, soft) {
  const g = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), size = new Float32Array(n), col = new Float32Array(n * 4);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSize', new THREE.BufferAttribute(size, 1)); g.setAttribute('aCol', new THREE.BufferAttribute(col, 4));
  const m = new THREE.ShaderMaterial({ vertexShader: P_VS, fragmentShader: P_FS, uniforms: { uScale: { value: 400 }, uSoft: { value: soft } }, transparent: true, depthWrite: false });
  const o = new THREE.Points(g, m); o.frustumCulled = false; scene.add(o);
  return { o, g, pos, size, col, n, vel: new Float32Array(n * 3), age: new Float32Array(n).fill(1e9), life: new Float32Array(n), kind: new Uint8Array(n), seed: new Float32Array(n), d0: new Float32Array(n), next: 0 };
}
let flamePool = null, mistPool = null;
const pv = new THREE.Vector3(), pd = new THREE.Vector3(), pu = new THREE.Vector3(), pr = new THREE.Vector3();
function emit(P, count, from, dir, speed, spread, life, kind) {
  pu.set(0, 1, 0); if (Math.abs(dir.y) > .95) pu.set(1, 0, 0); pr.crossVectors(dir, pu).normalize(); pu.crossVectors(pr, dir).normalize();
  for (let c = 0; c < count; c++) {
    const i = P.next; P.next = (P.next + 1) % P.n;
    const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * spread, sp = speed * rnd(.8, 1.15);
    pd.copy(dir).addScaledVector(pr, Math.cos(a) * rr).addScaledVector(pu, Math.sin(a) * rr).normalize();
    P.pos.set([from.x + rnd(-.01, .01), from.y + rnd(-.01, .01), from.z + rnd(-.01, .01)], i * 3);
    P.vel.set([pd.x * sp, pd.y * sp, pd.z * sp], i * 3);
    P.age[i] = 0; P.life[i] = life * rnd(.75, 1.2); P.kind[i] = kind; P.seed[i] = Math.random();
  }
}
// 불길 색: 흰 노랑 → 주황 → 빨강 → 연기
function flameCol(t, out, xr) {
  const k = xr ? 1 : 1.25;
  if (t < .12) out.set(1 * k, .95 * k, .7 * k, .95);
  else if (t < .4) { const u = (t - .12) / .28; out.set((1) * k, (.95 - .45 * u) * k, (.7 - .6 * u) * k, .9); }
  else if (t < .7) { const u = (t - .4) / .3; out.set((1 - .25 * u) * (xr ? 1 : 1.4), (.5 - .35 * u) * (xr ? 1 : 1.2), .1 * (1 - u), .8 - .3 * u); }
  else { const u = (t - .7) / .3; out.set(.18 - .05 * u, .14 - .04 * u, .12 - .03 * u, .45 * (1 - u)); }
  return out;
}
const fc = new THREE.Vector4();
function stepPool(P, dt, maxD, origin, dir) {
  const xr = xrOn || PLAIN;
  for (let i = 0; i < P.n; i++) {
    let a = P.age[i]; if (a > P.life[i]) { P.size[i] = 0; P.col[i * 4 + 3] = 0; continue; }
    a += dt; P.age[i] = a; const t = Math.min(1, a / P.life[i]), j = i * 3, kd = P.kind[i];
    const drag = kd === 1 ? 1.8 : kd === 2 ? 1.2 : 1.1;
    P.vel[j] *= 1 - drag * dt; P.vel[j + 1] *= 1 - drag * dt; P.vel[j + 2] *= 1 - drag * dt;
    if (kd === 0) P.vel[j + 1] += 2.2 * dt; // 뜨거운 불은 위로
    if (kd === 1) P.vel[j + 1] -= .5 * dt; // 찬 김은 아래로 깔려요
    // 난류: 불길과 김이 일렁이게
    const s = P.seed[i] * 50 + a * 7; P.vel[j] += Math.sin(s) * dt * (kd === 0 ? 2.5 : 1.2); P.vel[j + 2] += Math.cos(s * 1.3) * dt * (kd === 0 ? 2.5 : 1.2);
    P.pos[j] += P.vel[j] * dt; P.pos[j + 1] += P.vel[j + 1] * dt; P.pos[j + 2] += P.vel[j + 2] * dt;
    // 벽에 닿으면 퍼지며 멈춰요
    if (maxD && origin) { pv.set(P.pos[j] - origin.x, P.pos[j + 1] - origin.y, P.pos[j + 2] - origin.z); if (pv.dot(dir) > maxD) { P.vel[j] *= .3; P.vel[j + 1] = P.vel[j + 1] * .3 + .4; P.vel[j + 2] *= .3; } }
    if (kd === 0) { P.size[i] = .04 + .5 * Math.pow(t, .7); flameCol(t, fc, xr); fc.w *= .55; }
    else if (kd === 1) { P.size[i] = .05 + 1.0 * Math.pow(t, .6); const al = .42 * Math.pow(1 - t, 1.3) * Math.min(1, t * 8); fc.set(.82, .93, 1, al); }
    else if (kd === 2) { P.size[i] = .025; const tw = .5 + .5 * Math.sin(a * 40 + P.seed[i] * 9); fc.set(xr ? .95 : 1.8, xr ? .98 : 2.1, xr ? 1 : 2.6, (1 - t) * tw); } // 얼음 결정 반짝임
    else if (kd === 4) { P.size[i] = .018 * (1 - t * .5); flameCol(t * .5, fc, xr); }
    else { P.size[i] = .03 * (1 - t); fc.set(xr ? 1 : 2.4, xr ? .7 : 1.4, xr ? .3 : .5, 1 - t); } // 불똥
    P.col.set([fc.x, fc.y, fc.z, fc.w], i * 4);
  }
  P.g.attributes.position.needsUpdate = P.g.attributes.aSize.needsUpdate = P.g.attributes.aCol.needsUpdate = true;
  const sc = xrOn ? (renderer.xr.getBaseLayer?.()?.framebufferHeight || H) / 2 : renderer.getDrawingBufferSize(pv).y / 2;
  P.o.material.uniforms.uScale.value = sc;
  P.o.material.blending = THREE.NormalBlending;
}
// ---------- 번개 (테슬라) ----------
const BOLT_MAX = 6 * 33;
let boltMesh = null, boltGlow = null, boltT = 0, boltPaths = [];
function boltPath(a, b, rough, depth) {
  let pts = [a.clone(), b.clone()];
  for (let d = 0; d < depth; d++) {
    const n = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1], len = p0.distanceTo(p1), m = p0.clone().lerp(p1, .5);
      m.add(new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(len * rough));
      n.push(p0, m);
    }
    n.push(pts[pts.length - 1]); pts = n;
  }
  return pts;
}
function ribbonGeo(n) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(n * 6), 1)); return g; }
function fillRibbon(g, paths, width) {
  const pos = g.attributes.position.array, idx = g.index.array, cam = camera.getWorldPosition(pv.clone());
  let v = 0, k = 0;
  for (const path of paths) {
    const w0 = width * (path.w || 1);
    for (let i = 0; i < path.length; i++) {
      const p = path[i], q = path[Math.min(i + 1, path.length - 1)], o = path[Math.max(i - 1, 0)];
      pd.subVectors(q, o).normalize(); pu.subVectors(cam, p).normalize(); pr.crossVectors(pd, pu).normalize().multiplyScalar(w0 * (1 - .5 * i / path.length));
      if (v + 2 > pos.length / 3) break;
      pos.set([p.x + pr.x, p.y + pr.y, p.z + pr.z, p.x - pr.x, p.y - pr.y, p.z - pr.z], v * 3);
      if (i < path.length - 1) idx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], k), k += 6;
      v += 2;
    }
  }
  g.setDrawRange(0, k); g.attributes.position.needsUpdate = true; g.index.needsUpdate = true;
}
function updateSpecial(dt, now) {
  const w = beamOn && held ? beamColor : null, id = held?.userData.w?.id;
  const from = held ? muzzleWorld(new THREE.Vector3()) : null, dir = held ? new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion) : null;
  const wall = xrOn ? View3D.surfaceD() : null;
  if (id === 'flame' || flamePool) {
    flamePool ||= makePool(700, 1.3);
    if (w?.id === 'flame') {
      const n = Math.round(rnd(.8, 1.2) * 420 * dt);
      emit(flamePool, n, from, dir, 10.5, .085, .62, 0);
      if (Math.random() < .25) emit(flamePool, 1, from, dir, 9, .12, .5, 3);
      const end = beamTo || wall; if (end && Math.random() < .5) emit(flamePool, 1, aimPoint(Math.min(end, w.range), new THREE.Vector3()), new THREE.Vector3(0, 1, 0), 1.5, .6, .5, 3); // 맞은 곳 불똥
    } else if (id === 'flame' && Math.random() < dt * 25) emit(flamePool, 1, from, dir, .25, .3, .25, 4); // 점화 불씨 (작은 불꽃)
    stepPool(flamePool, dt, wall, from, dir);
  }
  if (id === 'freeze' || mistPool) {
    mistPool ||= makePool(600, 1.6);
    if (w?.id === 'freeze') {
      emit(mistPool, Math.round(260 * dt + Math.random()), from, dir, 8.5, .07, 1.5, 1);
      if (Math.random() < .7) emit(mistPool, 2, from, dir, 8, .12, 1.1, 2);
      const end = beamTo || wall; if (end) emit(mistPool, Math.random() < .5 ? 2 : 1, aimPoint(Math.min(end, w.range), new THREE.Vector3()), dir.clone().negate(), 1.2, 1.2, 1.2, Math.random() < .5 ? 1 : 2); // 닿은 곳에 서리
    } else if (id === 'freeze' && Math.random() < dt * 8) emit(mistPool, 1, from, new THREE.Vector3(0, -1, 0), .15, .5, 1.2, 1); // 총구에서 흘러내리는 냉기
    stepPool(mistPool, dt, wall, from, dir);
  }
  // 번개
  if (w?.id === 'tesla') {
    if (!boltMesh) {
      boltMesh = new THREE.Mesh(ribbonGeo(BOLT_MAX), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      boltGlow = new THREE.Mesh(ribbonGeo(BOLT_MAX), new THREE.MeshBasicMaterial({ color: 0xb44dff, transparent: true, opacity: .45, depthWrite: false, side: THREE.DoubleSide }));
      boltMesh.frustumCulled = boltGlow.frustumCulled = false; boltMesh.renderOrder = 12; boltGlow.renderOrder = 11; scene.add(boltGlow); scene.add(boltMesh);
    }
    if (now - boltT > 45) { // 번개 모양을 계속 새로 만들어 지직거려요
      boltT = now;
      const end = Math.min(beamTo || wall || w.range, w.range), to = aimPoint(end, new THREE.Vector3());
      if (!beamTo) to.add(new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(end * .06));
      boltPaths = [];
      const main = boltPath(from, to, .13, 5); main.w = 1; boltPaths.push(main);
      if (Math.random() < .6) { const p2 = boltPath(from, to, .16, 4); p2.w = .5; boltPaths.push(p2); }
      for (let b = 0; b < 3; b++) { const s0 = main[Math.floor(rnd(8, main.length - 4))], e = s0.clone().add(new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(Math.min(1.2, end * .08))); const br = boltPath(s0, e, .25, 3); br.w = .4; boltPaths.push(br); }
      if ((beamTo || wall) && Math.random() < .5) burst(to, '#c77dff', 6, 2.5, .03, 220); // 맞은 곳 전기 불꽃
    }
    const xr = xrOn || PLAIN;
    boltMesh.material.color.setRGB(xr ? .95 : 1.6, xr ? .88 : 1.4, xr ? 1 : 2); boltGlow.material.color.setRGB(xr ? .7 : 1, xr ? .3 : .35, xr ? 1 : 1.6);
    boltMesh.material.opacity = rnd(.75, 1); boltGlow.material.opacity = rnd(.3, .55);
    fillRibbon(boltMesh.geometry, boltPaths, .0045); fillRibbon(boltGlow.geometry, boltPaths, .02);
    boltMesh.visible = boltGlow.visible = true;
  } else if (boltMesh) {
    boltMesh.visible = boltGlow.visible = false;
    if (id === 'tesla' && Math.random() < dt * 3 && from) { const s0 = from.clone(), e = s0.clone().add(new THREE.Vector3(rnd(-.06, .06), rnd(-.06, .06), rnd(-.06, .06))); boltPaths = [boltPath(s0, e, .4, 3)]; boltPaths[0].w = .5; fillRibbon(boltMesh.geometry, boltPaths, .002); fillRibbon(boltGlow.geometry, boltPaths, .008); boltMesh.visible = boltGlow.visible = true; } // 코일에서 튀는 작은 전기
  }
}

// ---------- 첫 화면 3D 쇼케이스와 무기 사진 ----------
const aux = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
aux.outputColorSpace = THREE.SRGBColorSpace;
const auxEnv = new THREE.PMREMGenerator(aux).fromScene(new RoomEnvironment(), 0.04).texture;
const auxComp = new EffectComposer(aux);
const hScene = new THREE.Scene(), hCam = new THREE.PerspectiveCamera(38, 1, .05, 200);
auxComp.addPass(new RenderPass(hScene, hCam));
const auxBloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .9, .5, 1.0); auxComp.addPass(auxBloom);
auxComp.addPass(new OutputPass());
hScene.environment = auxEnv; hScene.background = new THREE.Color(0x070d0f); hScene.fog = new THREE.Fog(0x070d0f, 6, 30);
hScene.add(new THREE.HemisphereLight(0xdfefff, 0x203036, 1.1));
{ const d = new THREE.DirectionalLight(0xffffff, 2); d.position.set(3, 4, 5); hScene.add(d); const r = new THREE.DirectionalLight(0xff5a47, 2.5); r.position.set(-4, 1, -3); hScene.add(r); const b = new THREE.DirectionalLight(0x34d1ff, 2.5); b.position.set(4, 1, -3); hScene.add(b); }
const hGrid = new THREE.GridHelper(60, 60, 0x34d1ff, 0x163238); hGrid.position.y = -.9; hScene.add(hGrid);
const pedestal = new THREE.Group(); pedestal.position.y = -.88; hScene.add(pedestal);
pedestal.add(mesh(cyl(1.1, 1.25, .1, 48), M.dark));
const pedRing = mesh(new THREE.TorusGeometry(1.18, .02, 8, 64), glow(0xff5a47, 3), 0, .06, 0, Math.PI / 2); pedestal.add(pedRing);
const hDust = (() => { const n = 260, g = new THREE.BufferGeometry(), p = new Float32Array(n * 3); for (let i = 0; i < n; i++) p.set([rnd(-12, 12), rnd(-1, 7), rnd(-14, 4)], i * 3); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); const m = new THREE.Points(g, new THREE.PointsMaterial({ color: new THREE.Color(0x7fe0ff).multiplyScalar(2), size: .06, map: sparkTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); hScene.add(m); return m; })();
const hDrones = ['d', 'f', 't', 'd'].map((k, i) => { const d = { k, c: ['#ff5a47', '#ffd23d', '#e47aff', '#34d1ff'][i], size: k === 't' ? .7 : .5 }; const o = buildDrone(d); hScene.add(o); return o; });
const SHOW = ['pulse', 'saber', 'sniper', 'shuriken', 'rail', 'revolver', 'burst', 'bow', 'minigun', 'whip', 'shotgun', 'spear'];
let showI = 0, showObj = null, showT = 0;
function setShow(id) {
  if (showObj) hScene.remove(showObj);
  const w = WMAP[id]; const g = buildWeapon(w); fitShow(g, 2.1);
  showObj = new THREE.Group(); showObj.add(g); hScene.add(showObj);
  pedRing.material.color.set(w.color).multiplyScalar(3);
  const lab = document.getElementById('show-name'); if (lab) lab.textContent = w.name;
}
function fitShow(g, size) {
  g.rotation.set(0, -Math.PI / 2, 0); g.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(g), sz = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3());
  const k = size / Math.max(sz.x, sz.y, sz.z); g.scale.setScalar(k); g.position.copy(c).multiplyScalar(-k);
}
const homeBox = document.getElementById('home3d');
if (homeBox) { aux.domElement.className = 'home3d'; homeBox.prepend(aux.domElement); }
let auxW = 0, auxH = 0;
function auxSize(w, h, pr) { if (w !== auxW || h !== auxH) { auxW = w; auxH = h; aux.setPixelRatio(pr); aux.setSize(w, h, false); auxComp.setPixelRatio(pr); auxComp.setSize(w, h); auxBloom.resolution.set(w / 2, h / 2); } }
let thumbBusy = false;
function homeLoop(t) {
  requestAnimationFrame(homeLoop);
  const home = document.getElementById('s-home');
  if (thumbBusy || !homeBox || !home?.classList.contains('on') || document.hidden) return;
  const w = homeBox.clientWidth, h = homeBox.clientHeight; if (!w || !h) return;
  auxSize(w, h, Math.min(devicePixelRatio || 1, 1.75));
  hCam.aspect = w / h; hCam.fov = w < h ? 50 : 34; hCam.updateProjectionMatrix();
  const a = t / 9000;
  hCam.position.set(Math.sin(a) * 1.2, 1.1, 5.6 + Math.cos(a) * .4); hCam.lookAt(0, .25, 0);
  if (!showObj || t - showT > 3600) { showT = t; setShow(SHOW[showI++ % SHOW.length]); }
  const k = Math.min(1, (t - showT) / 450);
  showObj.rotation.y = t / 1600; showObj.position.y = .35 + Math.sin(t / 700) * .08; showObj.scale.setScalar(.6 + .4 * (1 - (1 - k) ** 3));
  hDrones.forEach((o, i) => { const r = 3.2 + i * .6, an = t / (3000 + i * 700) + i * 1.6; o.position.set(Math.cos(an) * r, 1.2 + Math.sin(t / 900 + i) * .4 + i * .3, Math.sin(an) * r - 2.5); o.lookAt(hCam.position); o.userData.rotors?.forEach(q => q.rotation.y += .8); });
  hDust.rotation.y = t / 40000; pedRing.scale.setScalar(1 + Math.sin(t / 300) * .02);
  auxComp.render();
}
requestAnimationFrame(homeLoop);

// 무기 카드용 사진: 게임 속 3D 모델을 그대로 찍어요
const thumbCache = {};
const tScene = new THREE.Scene(), tCam = new THREE.PerspectiveCamera(30, 16 / 10, .05, 50);
tScene.environment = auxEnv; tScene.background = new THREE.Color(0x0f191c);
tScene.add(new THREE.HemisphereLight(0xffffff, 0x203036, 1.2));
{ const d = new THREE.DirectionalLight(0xffffff, 2.2); d.position.set(2, 3, 4); tScene.add(d); const r = new THREE.DirectionalLight(0x9fdcff, 1.5); r.position.set(-3, 1, -2); tScene.add(r); }
async function makeThumbs(ids) {
  await modelsReady;
  thumbBusy = true; const pw = auxW, ph = auxH; auxW = auxH = 0;
  aux.setPixelRatio(1); aux.setSize(400, 250, false);
  tCam.position.set(0, .35, 4.3); tCam.lookAt(0, 0, 0);
  const out = {};
  for (const id of ids) {
    if (thumbCache[id]) { out[id] = thumbCache[id]; continue; }
    const g = buildWeapon(WMAP[id]); fitShow(g, 2.0); const holder = new THREE.Group(); holder.add(g); holder.rotation.set(.12, .35, -.06); tScene.add(holder);
    aux.render(tScene, tCam);
    out[id] = thumbCache[id] = aux.domElement.toDataURL('image/webp', .85);
    tScene.remove(holder);
  }
  thumbBusy = false; if (pw) auxSize(pw, ph, Math.min(devicePixelRatio || 1, 1.75)); else { auxW = auxH = 0; }
  return out;
}
View3D.thumbs = makeThumbs;
canvas.style.display = 'none';
window.View3D = View3D;
dispatchEvent(new Event('view3d-ready'));

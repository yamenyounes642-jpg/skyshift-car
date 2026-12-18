// Island terrain: height grid, road, runway, city plateau, water.
import * as THREE from 'three';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';
import * as TX from './textures.js';

export const SIZE = 3200, N = 321, CELL = SIZE / (N - 1), HALF = SIZE / 2, WATER = 0;
export const RUNWAY = { x: 0, z: 720, len: 1000, w: 50, y: 6 };
export const LAKE = { x: -520, z: -330, r: 170 };
export const CITY = { half: 270, y: 6 };
const ROAD_W = 7; // half width

const perlin = new ImprovedNoise();
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
function fbm2(x, z, oct, s) {
  let sum = 0, amp = 1, norm = 0;
  for (let o = 0; o < oct; o++) { sum += perlin.noise(x, z, s + o * 3.7) * amp; norm += amp; x *= 2.03; z *= 2.03; amp *= 0.5; }
  return sum / norm;
}
function ridged(x, z, s) {
  let sum = 0, amp = 1, norm = 0;
  for (let o = 0; o < 4; o++) { let n = 1 - Math.abs(perlin.noise(x, z, s + o * 5.1)); n *= n; sum += n * amp; norm += amp; x *= 2.1; z *= 2.1; amp *= 0.5; }
  return sum / norm;
}
export const noise2 = (x, z, s = 0) => perlin.noise(x, z, s);

function baseHeight(x, z) {
  const r = Math.hypot(x, z);
  const warp = perlin.noise(x * 0.0012, z * 0.0012, 1.7) * 260;
  const island = 1 - smooth(1050, 1480, r + warp);
  let h = 12 + fbm2(x * 0.0025, z * 0.0025, 4, 3.1) * 26;
  const m = smooth(-0.05, 0.4, perlin.noise(x * 0.0009, z * 0.0009, 8.3) + 0.1) * smooth(450, 800, r);
  h += Math.max(0, ridged(x * 0.0022, z * 0.0022, 2.2) - 0.35) * 430 * m;
  h = lerp(-35, h, island);
  const ld = Math.hypot(x - LAKE.x, z - LAKE.z);
  h = lerp(h, -12, 1 - smooth(LAKE.r * 0.65, LAKE.r * 1.35, ld));
  const cd = Math.max(Math.abs(x), Math.abs(z));
  h = lerp(h, CITY.y, 1 - smooth(CITY.half, CITY.half + 130, cd));
  const rx = Math.max(0, Math.abs(x - RUNWAY.x) - RUNWAY.len / 2 - 20), rz = Math.max(0, Math.abs(z - RUNWAY.z) - RUNWAY.w / 2 - 15);
  h = lerp(h, RUNWAY.y, 1 - smooth(0, 120, Math.hypot(rx, rz)));
  return h;
}

// Snow cover injected into any standard material: whitens upward-facing surfaces.
export function addSnow(mat, snowU, k = 1) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uSnow = snowU;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWN;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWN;\nuniform float uSnow;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float sn = uSnow * ${k.toFixed(2)} * smoothstep(0.45, 0.8, vWN.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.89, 0.94), sn);`);
  };
  mat.customProgramCacheKey = () => 'snow' + k;
}

export function buildTerrain(scene, snowU) {
  // 1. base heights
  const H = new Float32Array(N * N);
  for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) H[iz * N + ix] = baseHeight(-HALF + ix * CELL, -HALF + iz * CELL);
  const heightAt = (x, z) => {
    const fx = (x + HALF) / CELL, fz = (z + HALF) / CELL;
    if (fx < 0 || fz < 0 || fx >= N - 1 || fz >= N - 1) return -35;
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, i = iz * N + ix;
    const a = H[i], b = H[i + 1], c = H[i + N], d = H[i + N + 1];
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  };

  // 2. road: closed spline, smoothed elevation
  const ctrl = [[-200, 120], [200, 120], [520, 250], [850, 0], [950, -450], [600, -850], [100, -950],
    [-450, -800], [-900, -500], [-1000, 0], [-800, 350], [-450, 300]].map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal');
  const M = Math.floor(curve.getLength() / 4);
  const pts = curve.getSpacedPoints(M); pts.pop();
  let rh = pts.map(p => heightAt(p.x, p.z));
  for (let pass = 0; pass < 3; pass++) {
    const out = new Array(M);
    for (let i = 0; i < M; i++) { let s = 0; for (let k = -30; k <= 30; k++) s += rh[(i + k + M) % M]; out[i] = s / 61; }
    rh = out;
  }
  rh = rh.map((h, i) => {
    const p = pts[i]; let v = Math.max(h, WATER + 2.5);
    if (Math.max(Math.abs(p.x), Math.abs(p.z)) < CITY.half + 20) v = Math.max(v, CITY.y);
    return v;
  });

  // 3. flatten a corridor around the road
  const best = new Float32Array(N * N).fill(1e9), bestH = new Float32Array(N * N);
  const R = 46, rc = Math.ceil(R / CELL);
  pts.forEach((p, i) => {
    const cx = Math.round((p.x + HALF) / CELL), cz = Math.round((p.z + HALF) / CELL);
    for (let iz = cz - rc; iz <= cz + rc; iz++) for (let ix = cx - rc; ix <= cx + rc; ix++) {
      if (ix < 0 || iz < 0 || ix >= N || iz >= N) continue;
      const d = Math.hypot(-HALF + ix * CELL - p.x, -HALF + iz * CELL - p.z), j = iz * N + ix;
      if (d < best[j]) { best[j] = d; bestH[j] = rh[i]; }
    }
  });
  for (let j = 0; j < N * N; j++) if (best[j] < R) H[j] = lerp(bestH[j], H[j], smooth(22, R, best[j]));
  const roadDist = (x, z) => {
    const ix = Math.round((x + HALF) / CELL), iz = Math.round((z + HALF) / CELL);
    if (ix < 0 || iz < 0 || ix >= N || iz >= N) return 1e9;
    return best[iz * N + ix];
  };

  // 4. terrain mesh with vertex colours
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, N - 1, N - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, H[i]);
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal, col = new Float32Array(pos.count * 3);
  const C = {
    sand: [0.78, 0.71, 0.52], wet: [0.5, 0.45, 0.34], g1: [0.24, 0.4, 0.13], g2: [0.38, 0.48, 0.2],
    dry: [0.55, 0.5, 0.29], rock: [0.45, 0.42, 0.38], rock2: [0.34, 0.32, 0.3], snow: [0.93, 0.94, 0.97], dirt: [0.42, 0.37, 0.28],
  };
  const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), h = H[i], ny = nrm.getY(i);
    const n1 = perlin.noise(x * 0.008, z * 0.008, 4.4), n2 = perlin.noise(x * 0.003, z * 0.003, 9.1);
    let c = mix(C.g1, C.g2, n1 * 0.5 + 0.5);
    c = mix(c, C.dry, smooth(0.1, 0.45, n2));
    if (best[i] < 30) c = mix(c, C.dirt, 0.45 * (1 - smooth(18, 30, best[i])));
    c = mix(c, mix(C.rock, C.rock2, n1 * 0.5 + 0.5), smooth(0.86, 0.7, ny));
    c = mix(c, C.sand, 1 - smooth(1.5, 4, h + n1 * 1.5));
    if (h < WATER) c = mix(C.wet, C.sand, smooth(-10, -1, h));
    c = mix(c, C.snow, smooth(185, 235, h + n1 * 25) * smooth(0.5, 0.75, ny));
    col[i * 3] = c[0] ** 2.2; col[i * 3 + 1] = c[1] ** 2.2; col[i * 3 + 2] = c[2] ** 2.2;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const det = TX.groundDetail();
  det.map.repeat.set(SIZE / 10, SIZE / 10); det.normalMap.repeat.set(SIZE / 10, SIZE / 10);
  const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: det.map, normalMap: det.normalMap, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.95 });
  addSnow(terrainMat, snowU);
  const terrain = new THREE.Mesh(geo, terrainMat);
  terrain.receiveShadow = true;
  scene.add(terrain);

  // 5. road ribbon
  const rp = [], ruv = [], ri = [];
  let vAcc = 0;
  const side = new THREE.Vector3();
  for (let i = 0; i <= M; i++) {
    const p = pts[i % M], a = pts[(i - 1 + M) % M], b = pts[(i + 1) % M];
    side.set(b.z - a.z, 0, -(b.x - a.x)).normalize();
    const y = rh[i % M] + 0.08;
    rp.push(p.x + side.x * ROAD_W, y, p.z + side.z * ROAD_W, p.x - side.x * ROAD_W, y, p.z - side.z * ROAD_W);
    ruv.push(0, vAcc / 28, 1, vAcc / 28);
    vAcc += p.distanceTo(b);
    if (i < M) { const k = i * 2; ri.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
  rg.setAttribute('uv', new THREE.Float32BufferAttribute(ruv, 2));
  rg.setIndex(ri); rg.computeVertexNormals();
  const asp = TX.asphalt();
  const roadMat = new THREE.MeshStandardMaterial({ map: asp.map, normalMap: asp.normalMap, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  addSnow(roadMat, snowU, 0.55);
  const road = new THREE.Mesh(rg, roadMat); road.receiveShadow = true; scene.add(road);

  // 6. airport runway + city ground
  const rw = TX.runway(); rw.repeat.set(1, RUNWAY.len / 100);
  const runwayMat = new THREE.MeshStandardMaterial({ map: rw, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  addSnow(runwayMat, snowU, 0.55);
  const runway = new THREE.Mesh(new THREE.PlaneGeometry(RUNWAY.w, RUNWAY.len).rotateX(-Math.PI / 2), runwayMat);
  runway.rotation.y = Math.PI / 2; runway.position.set(RUNWAY.x, RUNWAY.y + 0.06, RUNWAY.z); runway.receiveShadow = true;
  scene.add(runway);
  const keyMat = new THREE.MeshStandardMaterial({ map: TX.stripes(), roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  for (const s of [-1, 1]) {
    const k = new THREE.Mesh(new THREE.PlaneGeometry(RUNWAY.w - 6, 16).rotateX(-Math.PI / 2), keyMat);
    k.rotation.y = Math.PI / 2; k.position.set(RUNWAY.x + s * (RUNWAY.len / 2 - 14), RUNWAY.y + 0.08, RUNWAY.z); scene.add(k);
  }
  const ct = TX.concrete(); ct.repeat.set(CITY.half * 2 / 16, CITY.half * 2 / 16);
  const cityMat = new THREE.MeshStandardMaterial({ map: ct, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  addSnow(cityMat, snowU, 0.8);
  const city = new THREE.Mesh(new THREE.PlaneGeometry(CITY.half * 2, CITY.half * 2).rotateX(-Math.PI / 2), cityMat);
  city.position.y = CITY.y + 0.03; city.receiveShadow = true; scene.add(city);

  // 7. water
  const wn = TX.water(); wn.repeat.set(700, 700);
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x0e4766, roughness: 0.06, metalness: 0.2, normalMap: wn, normalScale: new THREE.Vector2(0.35, 0.35), transparent: true, opacity: 0.86 });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(14000, 14000).rotateX(-Math.PI / 2), waterMat);
  water.position.y = WATER; scene.add(water);

  return {
    H, heightAt, roadDist, pts, rh, side: ROAD_W,
    mats: { terrain: terrainMat, road: roadMat, runway: runwayMat, city: cityMat, water: waterMat },
    update(dt, wind) { wn.offset.x += dt * 0.004 * (1 + wind * 0.2); wn.offset.y += dt * 0.0025; },
    mapImage: () => mapImage(heightAt, pts),
  };
}

// top-down picture for the minimap
function mapImage(heightAt, pts) {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S;
  const ctx = c.getContext('2d'), img = ctx.createImageData(S, S), d = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const wx = -HALF + (x + 0.5) * SIZE / S, wz = -HALF + (y + 0.5) * SIZE / S, h = heightAt(wx, wz);
    let r, g, b;
    if (h < WATER) { const t = Math.min(1, -h / 30); r = 40 - t * 25; g = 110 - t * 50; b = 160 - t * 40; }
    else if (h < 3) { r = 205; g = 190; b = 140; }
    else if (h > 200) { r = 235; g = 238; b = 245; }
    else if (h > 90) { const t = (h - 90) / 110; r = 110 + t * 30; g = 112 + t * 20; b = 95 + t * 30; }
    else { const t = h / 90; r = 80 + t * 40; g = 130 - t * 10; b = 60 + t * 20; }
    const i = (y * S + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tx = (v) => (v + HALF) / SIZE * S;
  ctx.fillStyle = '#8a8d92';
  ctx.fillRect(tx(-CITY.half), tx(-CITY.half), CITY.half * 2 / SIZE * S, CITY.half * 2 / SIZE * S);
  ctx.fillStyle = '#3a3d42';
  ctx.fillRect(tx(RUNWAY.x - RUNWAY.len / 2), tx(RUNWAY.z - RUNWAY.w / 2), RUNWAY.len / SIZE * S, Math.max(3, RUNWAY.w / SIZE * S));
  ctx.strokeStyle = '#2b2b2f'; ctx.lineWidth = 3.5; ctx.beginPath();
  pts.forEach((p, i) => i ? ctx.lineTo(tx(p.x), tx(p.z)) : ctx.moveTo(tx(p.x), tx(p.z)));
  ctx.closePath(); ctx.stroke();
  ctx.strokeStyle = '#f2c230'; ctx.lineWidth = 1; ctx.stroke();
  return c;
}

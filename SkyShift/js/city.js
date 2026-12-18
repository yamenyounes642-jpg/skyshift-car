// Buildings, street lamps, trees and rocks.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as TX from './textures.js';
import { addSnow, CITY, RUNWAY, WATER, noise2 } from './terrain.js';

function quad(D, p0, p1, p2, p3, n, u0, u1, v0, v1) {
  const b = D.pos.length / 3;
  D.pos.push(...p0, ...p1, ...p2, ...p3);
  for (let i = 0; i < 4; i++) D.nrm.push(...n);
  D.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
  D.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
}
function addBox(W, R, x0, x1, z0, z1, y0, y1, ou, ov) {
  const hu = (y1 - y0) / 14, wu = (x1 - x0) / 16, du = (z1 - z0) / 16;
  quad(W, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], ou, ou + wu, ov, ov + hu);
  quad(W, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], ou, ou + wu, ov, ov + hu);
  quad(W, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], ou, ou + du, ov, ov + hu);
  quad(W, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], ou, ou + du, ov, ov + hu);
  quad(R, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], x0 / 20, x1 / 20, -z1 / 20, -z0 / 20);
}
function toGeo(D) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(D.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(D.nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(D.uv, 2));
  g.setIndex(D.idx);
  return g;
}
const newD = () => ({ pos: [], nrm: [], uv: [], idx: [] });

export function buildCity(scene, T, snowU) {
  const r = TX.rng(42), boxes = [];
  const styles = [0, 1, 2].map(s => TX.facade(s, 100 + s * 7));
  const wallMats = styles.map((t, s) => new THREE.MeshStandardMaterial({
    map: t.map, emissiveMap: t.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0,
    roughness: s === 0 ? 0.22 : 0.85, metalness: s === 0 ? 0.55 : 0,
  }));
  const roofMat = new THREE.MeshStandardMaterial({ map: TX.roof(), roughness: 0.9 });
  addSnow(roofMat, snowU);
  const W = [newD(), newD(), newD()], R = newD();
  const B = 46, y0 = CITY.y;
  for (let gx = -5; gx <= 5; gx++) for (let gz = -5; gz <= 5; gz++) {
    const cx = gx * B + (r() - 0.5) * 6, cz = gz * B + (r() - 0.5) * 6;
    if (Math.abs(cx) > CITY.half - 25 || Math.abs(cz) > CITY.half - 25) continue;
    if (r() < 0.1) continue; // little plazas
    const w = 14 + r() * 18, d = 14 + r() * 18;
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]];
    if (corners.some(([a, b]) => T.roadDist(cx + a * w / 2, cz + b * d / 2) < 14)) continue;
    const central = 1 - Math.min(1, Math.hypot(cx, cz) / 330);
    const h = (12 + r() * 30) * (1 + central * central * 4.5);
    const s = h > 70 ? (r() < 0.75 ? 0 : 1) : (r() * 3 | 0);
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    addBox(W[s], R, x0, x1, z0, z1, y0, y0 + h, (r() * 4 | 0) / 4, 0);
    boxes.push({ x0, x1, z0, z1, top: y0 + h });
    if (r() < 0.45) { // rooftop block
      const pw = w * (0.3 + r() * 0.3), pd = d * (0.3 + r() * 0.3), ph = 3 + r() * 6;
      addBox(W[1], R, cx - pw / 2, cx + pw / 2, cz - pd / 2, cz + pd / 2, y0 + h, y0 + h + ph, 0, 0.5);
      boxes.push({ x0: cx - pw / 2, x1: cx + pw / 2, z0: cz - pd / 2, z1: cz + pd / 2, top: y0 + h + ph });
    }
  }
  // control tower + hangars at the airport
  const tx = RUNWAY.x + 120, tz = RUNWAY.z - 80;
  addBox(W[1], R, tx - 5, tx + 5, tz - 5, tz + 5, RUNWAY.y, RUNWAY.y + 30, 0, 0);
  addBox(W[0], R, tx - 8, tx + 8, tz - 8, tz + 8, RUNWAY.y + 30, RUNWAY.y + 38, 0, 0);
  boxes.push({ x0: tx - 8, x1: tx + 8, z0: tz - 8, z1: tz + 8, top: RUNWAY.y + 38 });
  for (let i = 0; i < 3; i++) {
    const hx = RUNWAY.x - 300 + i * 70, hz = RUNWAY.z - 85;
    addBox(W[1], R, hx - 25, hx + 25, hz - 18, hz + 18, RUNWAY.y, RUNWAY.y + 14, 0, 0.25);
    boxes.push({ x0: hx - 25, x1: hx + 25, z0: hz - 18, z1: hz + 18, top: RUNWAY.y + 14 });
  }
  W.forEach((D, s) => {
    const m = new THREE.Mesh(toGeo(D), wallMats[s]); m.castShadow = m.receiveShadow = true; scene.add(m);
  });
  const roofs = new THREE.Mesh(toGeo(R), roofMat); roofs.receiveShadow = true; scene.add(roofs);

  // street lamps along the road
  const pole = mergeGeometries([
    new THREE.CylinderGeometry(0.12, 0.18, 8, 6).translate(0, 4, 0),
    new THREE.BoxGeometry(2.6, 0.14, 0.14).translate(1.2, 7.9, 0),
  ]);
  const head = new THREE.BoxGeometry(0.9, 0.2, 0.55).translate(2.3, 7.75, 0);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.5, metalness: 0.6 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffd9a0, emissiveIntensity: 0 });
  const lamps = [], step = 11;
  for (let i = 0; i < T.pts.length; i += step) {
    const p = T.pts[i], b = T.pts[(i + 1) % T.pts.length], sgn = (i / step) % 2 ? 1 : -1;
    const sx = (b.z - p.z), sz = -(b.x - p.x), l = Math.hypot(sx, sz);
    const x = p.x + sx / l * 9.3 * sgn, z = p.z + sz / l * 9.3 * sgn;
    lamps.push({ x, y: T.rh[i], z, a: Math.atan2(sz / l * sgn, -sx / l * sgn) });
  }
  const poles = new THREE.InstancedMesh(pole, poleMat, lamps.length), heads = new THREE.InstancedMesh(head, lampMat, lamps.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  lamps.forEach((L, i) => {
    q.setFromAxisAngle(up, L.a);
    m4.compose(new THREE.Vector3(L.x, L.y, L.z), q, one);
    poles.setMatrixAt(i, m4); heads.setMatrixAt(i, m4);
    const c = Math.cos(L.a), s = Math.sin(L.a);
    L.lx = L.x + c * 2.3; L.lz = L.z - s * 2.3; // light position under the head
  });
  poles.castShadow = true;
  scene.add(poles, heads);

  return { boxes, wallMats, lampMat, lamps };
}

export function buildNature(scene, T, snowU, count) {
  const r = TX.rng(7);
  const jitter = (g, a) => {
    g = mergeVerts(g);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + (r() - 0.5) * a, p.getY(i) + (r() - 0.5) * a, p.getZ(i) + (r() - 0.5) * a);
    g.computeVertexNormals(); return g;
  };
  const pineCrown = mergeGeometries([
    new THREE.ConeGeometry(2.4, 4.5, 8, 1).translate(0, 4.2, 0),
    new THREE.ConeGeometry(1.9, 3.8, 8, 1).translate(0, 6.3, 0),
    new THREE.ConeGeometry(1.3, 3.2, 8, 1).translate(0, 8.2, 0),
  ]);
  const leafCrown = jitter(new THREE.IcosahedronGeometry(2.8, 1).scale(1, 0.85, 1).translate(0, 5.4, 0), 0.7);
  const trunkG = new THREE.CylinderGeometry(0.22, 0.38, 4, 6).translate(0, 2, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.95 });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  addSnow(crownMat, snowU);
  const spots = [];
  for (let t = 0; t < count * 8 && spots.length < count; t++) {
    const x = (r() - 0.5) * 2800, z = (r() - 0.5) * 2800;
    const dens = noise2(x * 0.004, z * 0.004, 3.3);
    if (dens < -0.05 && r() > 0.15) continue;
    const h = T.heightAt(x, z);
    if (h < 3 || h > 190) continue;
    const sl = Math.abs(T.heightAt(x + 3, z) - T.heightAt(x - 3, z)) + Math.abs(T.heightAt(x, z + 3) - T.heightAt(x, z - 3));
    if (sl > 3.2) continue;
    if (T.roadDist(x, z) < 15) continue;
    if (Math.max(Math.abs(x), Math.abs(z)) < CITY.half + 10) continue;
    if (Math.abs(x - RUNWAY.x) < RUNWAY.len / 2 + 60 && Math.abs(z - RUNWAY.z) < 130) continue;
    spots.push({ x, z, h, pine: h > 60 || r() < 0.45, s: 0.7 + r() * 0.8, a: r() * 6.28 });
  }
  const pines = spots.filter(s => s.pine), leafs = spots.filter(s => !s.pine);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  const plant = (list, crownG, pal) => {
    const tr = new THREE.InstancedMesh(trunkG, trunkMat, list.length), cr = new THREE.InstancedMesh(crownG, crownMat, list.length);
    list.forEach((s, i) => {
      q.setFromAxisAngle(up, s.a);
      m4.compose(new THREE.Vector3(s.x, s.h - 0.3, s.z), q, new THREE.Vector3(s.s, s.s * (0.9 + r() * 0.3), s.s));
      tr.setMatrixAt(i, m4); cr.setMatrixAt(i, m4);
      const p = pal[(r() * pal.length) | 0];
      c.setRGB(p[0] * (0.85 + r() * 0.3), p[1] * (0.85 + r() * 0.3), p[2] * (0.85 + r() * 0.3), THREE.SRGBColorSpace);
      cr.setColorAt(i, c);
    });
    tr.castShadow = cr.castShadow = true; cr.receiveShadow = true;
    scene.add(tr, cr);
  };
  plant(pines, pineCrown, [[0.13, 0.27, 0.15], [0.16, 0.3, 0.17], [0.11, 0.23, 0.13]]);
  plant(leafs, leafCrown, [[0.26, 0.42, 0.15], [0.33, 0.48, 0.18], [0.22, 0.37, 0.12], [0.62, 0.4, 0.14], [0.55, 0.52, 0.16]]);

  // boulders on slopes and shores
  const rockG = jitter(new THREE.DodecahedronGeometry(1.6, 1), 0.8);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x77716a, roughness: 0.95, flatShading: true });
  addSnow(rockMat, snowU);
  const rocks = [];
  for (let t = 0; t < 6000 && rocks.length < 420; t++) {
    const x = (r() - 0.5) * 2900, z = (r() - 0.5) * 2900, h = T.heightAt(x, z);
    if (h < WATER - 2 || T.roadDist(x, z) < 14 || Math.max(Math.abs(x), Math.abs(z)) < CITY.half + 10) continue;
    if (Math.abs(x - RUNWAY.x) < RUNWAY.len / 2 + 40 && Math.abs(z - RUNWAY.z) < 80) continue;
    if (h > 40 || h < 4 || r() < 0.15) rocks.push({ x, z, h, s: 0.5 + r() * r() * 4 });
  }
  const ri = new THREE.InstancedMesh(rockG, rockMat, rocks.length);
  rocks.forEach((k, i) => {
    q.setFromEuler(new THREE.Euler(r() * 3, r() * 3, r() * 3));
    m4.compose(new THREE.Vector3(k.x, k.h - k.s * 0.4, k.z), q, new THREE.Vector3(k.s, k.s * (0.6 + r() * 0.5), k.s * (0.8 + r() * 0.4)));
    ri.setMatrixAt(i, m4);
  });
  ri.castShadow = ri.receiveShadow = true;
  scene.add(ri);
}

// merge coincident vertices so jittered meshes stay closed
function mergeVerts(g) {
  g = g.index ? g.toNonIndexed() : g;
  const p = g.attributes.position, map = new Map(), idx = [], out = [];
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(2)},${p.getY(i).toFixed(2)},${p.getZ(i).toFixed(2)}`;
    let j = map.get(k);
    if (j === undefined) { j = out.length / 3; map.set(k, j); out.push(p.getX(i), p.getY(i), p.getZ(i)); }
    idx.push(j);
  }
  const n = new THREE.BufferGeometry();
  n.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  n.setIndex(idx);
  return n;
}

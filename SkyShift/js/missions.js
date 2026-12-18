// Coins to collect and the timed ring race (drive, take off, fly, land).
import * as THREE from 'three';
import * as TX from './textures.js';
import { RUNWAY, LAKE, WATER } from './terrain.js';

const fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

export class Missions {
  constructor(scene, T, boxes) {
    this.scene = scene; this.T = T;
    const r = TX.rng(99), spots = [];
    // coins on the road
    for (let i = 0; i < 34; i++) {
      const k = Math.floor((i + r() * 0.6) / 34 * T.pts.length), p = T.pts[k];
      spots.push(new THREE.Vector3(p.x + (r() - 0.5) * 6, T.rh[k] + 1.3, p.z + (r() - 0.5) * 6));
    }
    // on the lake (amphibious!)
    for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28; spots.push(new THREE.Vector3(LAKE.x + Math.cos(a) * 60, WATER + 1.2, LAKE.z + Math.sin(a) * 60)); }
    // in the sky
    for (let i = 0; i < 18; i++) {
      const a = r() * 6.28, d = 200 + r() * 1000, x = Math.cos(a) * d, z = Math.sin(a) * d;
      spots.push(new THREE.Vector3(x, Math.max(T.heightAt(x, z) + 40, 60 + r() * 220), z));
    }
    // on the tallest rooftops — land the plane up there
    [...boxes].sort((a, b) => b.top - a.top).slice(0, 5).forEach(b => spots.push(new THREE.Vector3((b.x0 + b.x1) / 2, b.top + 1.5, (b.z0 + b.z1) / 2)));
    this.coins = spots.map(p => ({ p, got: false }));
    const cg = new THREE.CylinderGeometry(1, 1, 0.2, 24).rotateX(Math.PI / 2);
    const cm = new THREE.MeshStandardMaterial({ color: 0xffc83a, metalness: 1, roughness: 0.22, emissive: 0x6a4500, emissiveIntensity: 0.6 });
    this.coinMesh = new THREE.InstancedMesh(cg, cm, this.coins.length);
    this.coinMesh.castShadow = true; this.coinMesh.frustumCulled = false;
    scene.add(this.coinMesh);
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.one = new THREE.Vector3(1, 1, 1); this.zero = new THREE.Vector3(0, 0, 0);
    this.spin = 0;

    // race course
    const nearRoad = (x, z) => { let bi = 0, bd = 1e9; T.pts.forEach((p, i) => { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; bi = i; } }); return bi; };
    const road = (x, z) => { const i = nearRoad(x, z), p = T.pts[i]; return new THREE.Vector3(p.x, T.rh[i] + 6, p.z); };
    const air = (x, y, z) => new THREE.Vector3(x, Math.max(y, T.heightAt(x, z) + 30), z);
    const ry = RUNWAY.y;
    this.course = [
      road(-450, 300), road(-200, 120), road(200, 120), road(520, 250),
      new THREE.Vector3(-380, ry + 7, RUNWAY.z), new THREE.Vector3(350, ry + 35, RUNWAY.z),
      air(900, 130, 300), air(1000, 230, -400), air(500, 170, -900), air(0, 70, -420),
      air(LAKE.x, 22, LAKE.z), air(-950, 150, 100), air(-500, 100, 600),
      new THREE.Vector3(-300, ry + 30, RUNWAY.z), new THREE.Vector3(250, ry + 7, RUNWAY.z),
    ].map((p, i) => ({ p, r: i < 5 || i === 14 ? 9.5 : 16 }));
    const ringMat = new THREE.MeshStandardMaterial({ color: 0xff5436, emissive: 0xff3a1a, emissiveIntensity: 1.2, roughness: 0.4 });
    const nextMat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, emissive: 0xffffff, emissiveIntensity: 0.3 });
    this.course.forEach((c, i) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(c.r, c.r > 10 ? 0.9 : 0.6, 10, 48), ringMat);
      m.position.copy(c.p);
      const n = this.course[i + 1]?.p ?? new THREE.Vector3(RUNWAY.x + 600, ry + 7, RUNWAY.z);
      const pr = this.course[i - 1]?.p ?? c.p.clone().multiplyScalar(2).sub(n);
      m.lookAt(c.p.clone().add(n.clone().sub(pr).normalize()));
      m.visible = false; c.mesh = m; c.matOn = ringMat; c.matNext = nextMat; scene.add(m);
    });
    this.arrow = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2, 14).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xff5436, emissive: 0xff3a1a, emissiveIntensity: 0.8 }));
    this.arrow.visible = false; scene.add(this.arrow);
    this.race = null;
    try { this.best = parseFloat(localStorage.getItem('skyshift.best')) || 0; } catch { this.best = 0; }
  }

  get collected() { return this.coins.filter(c => c.got).length; }
  restore(list) { (list || []).forEach(i => { if (this.coins[i]) this.coins[i].got = true; }); }
  gotList() { return this.coins.map((c, i) => c.got ? i : -1).filter(i => i >= 0); }

  startRace(G) {
    this.race = { i: 0, t: 0 };
    this.course.forEach(c => c.mesh.visible = false);
    this.showRings();
    G.toast('RING RACE', 'Drive the road rings, take off from the runway, fly the course, land through the last ring');
    G.audio.sfx('ring');
  }
  showRings() {
    this.course.forEach((c, i) => {
      const k = i - this.race.i;
      c.mesh.visible = k === 0 || k === 1;
      c.mesh.material = k === 0 ? c.matOn : c.matNext;
    });
  }

  update(dt, veh, G, hudRace) {
    this.spin += dt * 2.5;
    this.coins.forEach((c, i) => {
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, this.spin + i);
      const bob = Math.sin(this.spin * 1.3 + i) * 0.25;
      this.m4.compose(c.p.clone().setY(c.p.y + bob), this.q, c.got ? this.zero : this.one);
      this.coinMesh.setMatrixAt(i, this.m4);
      if (!c.got && veh.crashed <= 0 && veh.pos.distanceTo(c.p) < (veh.mode === 'plane' ? 7 : 3.6)) {
        c.got = true; G.audio.sfx('coin');
        G.addScore(100, `COIN ${this.collected}/${this.coins.length}`);
        if (this.collected === this.coins.length) G.addScore(5000, 'ALL COINS!');
      }
    });
    this.coinMesh.instanceMatrix.needsUpdate = true;

    if (!this.race) { this.arrow.visible = false; hudRace.style.display = 'none'; return; }
    const R = this.race, ring = this.course[R.i];
    R.t += dt;
    if (veh.crashed <= 0 && veh.pos.distanceTo(ring.p) < ring.r) {
      R.i++;
      if (R.i >= this.course.length) {
        const t = R.t, rec = !this.best || t < this.best;
        if (rec) { this.best = t; try { localStorage.setItem('skyshift.best', String(t)); } catch {} }
        G.audio.sfx('finish');
        G.addScore(Math.max(500, Math.round(6000 - t * 20)), rec ? `NEW RECORD ${fmt(t)}` : `FINISHED ${fmt(t)}`);
        this.course.forEach(c => c.mesh.visible = false);
        this.race = null; return;
      }
      G.audio.sfx('ring');
      if (R.i === 4) G.toast('Get to the runway', 'Then press T and take off');
      this.showRings();
    }
    const target = this.course[R.i]?.p;
    if (target) {
      this.arrow.visible = true;
      this.arrow.position.copy(veh.pos).y += veh.mode === 'plane' ? 5 : 3.6;
      this.arrow.lookAt(target);
    }
    hudRace.style.display = 'block';
    hudRace.textContent = `Ring ${R.i + 1}/${this.course.length} · ${fmt(R.t)}${this.best ? ' · Best ' + fmt(this.best) : ''}`;
  }
}

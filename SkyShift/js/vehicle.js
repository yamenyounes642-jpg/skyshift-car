// The SkyShift car that unfolds into a jet: model, transform animation, car + flight physics.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { WATER } from './terrain.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const ease = (t) => t * t * (3 - 2 * t);
const AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1);
const STALL = 30;
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _w = new THREE.Vector3();

export class Vehicle {
  constructor(scene) {
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    scene.add(this.root);
    this.build();
    this.pos = this.root.position;
    this.vel = new THREE.Vector3(); this.vy = 0;
    this.yaw = 0; this.pitch = 0; this.roll = 0; this.steer = 0;
    this.q = new THREE.Quaternion();
    this.mode = 'car'; this.tt = 0;
    this.grounded = true; this.onGround = true;
    this.speed = 0; this.throttle = 0; this.sink = 0; this.gPitch = 0;
    this.nitro = 1; this.boosting = false; this.burner = false;
    this.lights = false; this.autoLights = true;
    this.parachute = false; this.chute = 0; this.chuteT = 0;
    this.crashed = 0; this.airT = 0; this.drift = 0; this.driftCalm = 0; this.bounce = 0; this.bounceV = 0;
    this.safe = { pos: new THREE.Vector3(), yaw: 0 }; this.safeT = 0;
    this.inWater = false; this.t = 0;
  }

  build() {
    const B = this.body;
    const paint = new THREE.MeshPhysicalMaterial({ color: 0xc8141e, metalness: 0.15, roughness: 0.38, clearcoat: 0.8, clearcoatRoughness: 0.05, envMapIntensity: 0.7 });
    const white = new THREE.MeshPhysicalMaterial({ color: 0xf4f4f4, metalness: 0.3, roughness: 0.3, clearcoat: 1 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.55, metalness: 0.3 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 1, roughness: 0.18 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x0a1520, metalness: 0.3, roughness: 0.04, clearcoat: 1 });
    const tire = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.92 });
    this.headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2d8, emissiveIntensity: 0.4 });
    this.tailMat = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff1a1a, emissiveIntensity: 0.3 });
    const add = (g, m, x, y, z, parent = B) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };

    add(new RoundedBoxGeometry(1.95, 0.55, 4.5, 4, 0.2), paint, 0, 0.58, 0);
    add(new RoundedBoxGeometry(1.86, 0.2, 1.5, 3, 0.09), paint, 0, 0.9, 1.35).rotation.x = 0.07;
    add(new RoundedBoxGeometry(1.62, 0.56, 2.1, 4, 0.22), glass, 0, 1.06, -0.3);
    add(new RoundedBoxGeometry(1.56, 0.08, 1.6, 2, 0.04), paint, 0, 1.35, -0.38);
    add(new THREE.BoxGeometry(0.36, 0.012, 4.46), white, 0, 0.862, 0);
    add(new THREE.BoxGeometry(2.0, 0.14, 3.0), dark, 0, 0.36, 0);
    add(new THREE.BoxGeometry(1.4, 0.2, 0.05), dark, 0, 0.55, 2.26);
    add(new THREE.BoxGeometry(1.8, 0.06, 0.38), dark, 0, 1.12, -2.05);
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(0.06, 0.26, 0.08), dark, s * 0.62, 0.97, -2.05);
      add(new THREE.BoxGeometry(0.44, 0.12, 0.06), this.headMat, s * 0.62, 0.72, 2.25);
      add(new THREE.BoxGeometry(0.5, 0.1, 0.05), this.tailMat, s * 0.6, 0.76, -2.26);
      add(new THREE.CylinderGeometry(0.07, 0.07, 0.2, 10).rotateX(Math.PI / 2), chrome, s * 0.4, 0.38, -2.3);
      add(new THREE.BoxGeometry(0.06, 0.12, 0.25), paint, s * 0.98, 1.0, 0.55); // mirrors
    }

    // wheels: fold pivot > steer pivot > spinning wheel
    this.wheels = [];
    for (const [x, z] of [[0.88, 1.42], [-0.88, 1.42], [0.88, -1.42], [-0.88, -1.42]]) {
      const fold = new THREE.Group(); fold.position.set(x, 0.36, z); B.add(fold);
      const steer = new THREE.Group(); fold.add(steer);
      const spin = new THREE.Group(); steer.add(spin);
      add(new THREE.CylinderGeometry(0.36, 0.36, 0.28, 22).rotateZ(Math.PI / 2), tire, 0, 0, 0, spin);
      add(new THREE.CylinderGeometry(0.24, 0.24, 0.29, 14).rotateZ(Math.PI / 2), chrome, 0, 0, 0, spin);
      for (let k = 0; k < 3; k++) add(new THREE.BoxGeometry(0.3, 0.06, 0.44), dark, 0, 0, 0, spin).rotation.x = k * Math.PI / 3;
      this.wheels.push({ fold, steer, spin, front: z > 0, side: Math.sign(x) });
    }

    // plane parts
    const navR = new THREE.MeshBasicMaterial({ color: 0xff2020 }), navG = new THREE.MeshBasicMaterial({ color: 0x20ff50 });
    this.strobeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.wings = [];
    for (const s of [1, -1]) {
      const w = new THREE.Group(); w.position.set(s * 0.9, 0.64, -0.2); B.add(w);
      add(new THREE.BoxGeometry(5.3, 0.1, 1.75).translate(s * 2.65, 0, 0), paint, 0, 0, 0, w);
      add(new THREE.BoxGeometry(5.3, 0.11, 0.25).translate(s * 2.65, 0, 0.82), white, 0, 0, 0, w);
      add(new THREE.BoxGeometry(0.08, 0.7, 0.7), white, s * 5.3, 0.3, -0.25, w);
      add(new THREE.SphereGeometry(0.1, 8, 6), s > 0 ? navR : navG, s * 5.32, 0.05, 0.4, w);
      this.wings.push({ g: w, s });
    }
    this.fin = new THREE.Group(); this.fin.position.set(0, 1.05, -1.95); B.add(this.fin);
    add(new THREE.BoxGeometry(0.1, 1.4, 1.1).translate(0, 0.7, -0.15), paint, 0, 0, 0, this.fin);
    add(new THREE.SphereGeometry(0.08, 8, 6), this.strobeMat, 0, 1.42, -0.4, this.fin);
    this.stab = add(new THREE.BoxGeometry(2.9, 0.08, 0.75), paint, 0, 1.12, -2.05);
    this.canard = add(new THREE.BoxGeometry(1.3, 0.05, 0.4), white, 0, 0.78, 1.95);
    this.nozzle = new THREE.Group(); this.nozzle.position.set(0, 0.62, -2.35); B.add(this.nozzle);
    add(new THREE.CylinderGeometry(0.34, 0.27, 0.7, 16).rotateX(Math.PI / 2), chrome, 0, 0, -0.2, this.nozzle);
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    this.jet = new THREE.Mesh(new THREE.ConeGeometry(0.26, 2.4, 14, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -1.2), flameMat);
    this.jet.position.z = -0.55; this.nozzle.add(this.jet);
    this.exFlames = [-1, 1].map(s => add(new THREE.ConeGeometry(0.09, 0.9, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.45), flameMat.clone(), s * 0.4, 0.38, -2.4));

    // parachute
    this.chuteG = new THREE.Group(); this.root.add(this.chuteG);
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(4.2, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2.3),
      new THREE.MeshStandardMaterial({ color: 0xff6a2a, roughness: 0.8, side: THREE.DoubleSide }));
    canopy.position.y = 7; this.chuteG.add(canopy);
    const lp = [];
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; lp.push(Math.cos(a) * 3.85, 8.6, Math.sin(a) * 3.85, Math.sign(Math.cos(a)) * 0.6, 1.2, Math.sign(Math.sin(a)) * 1.2); }
    this.chuteG.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)), new THREE.LineBasicMaterial({ color: 0xdddddd })));
    this.chuteG.visible = false;

    // headlight beam
    this.spot = new THREE.SpotLight(0xfff1dc, 0, 160, 0.55, 0.55, 1.4);
    this.spot.position.set(0, 0.8, 2.2); this.spot.target.position.set(0, -1, 30);
    B.add(this.spot, this.spot.target);
  }

  ground(W, x, z) {
    let h = W.heightAt(x, z);
    if (Math.abs(x) < 900 && Math.abs(z) < 900) for (const b of W.boxes)
      if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && b.top > h && this.pos.y >= b.top - 1.5) h = b.top; // rooftops are landable
    return h < WATER - 0.35 ? { y: WATER - 0.35, water: true } : { y: h, water: false };
  }

  respawn(p, yaw) {
    this.mode = 'car'; this.tt = 0; this.root.visible = true; this.crashed = 0;
    this.pos.set(p.x, p.y + 1, p.z); this.vel.set(0, 0, 0); this.vy = 0; this.yaw = yaw; this.pitch = this.roll = 0;
    this.grounded = false; this.parachute = false; this.chuteT = 0; this.airT = 0; this.drift = 0; this.speed = 0; this.throttle = 0; this.nitro = Math.max(this.nitro, 0.5);
  }

  toggle(G) {
    if (this.crashed > 0) return;
    if (this.mode === 'car') {
      this.mode = 'plane';
      _v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      this.speed = Math.max(0, this.vel.dot(_v));
      this.q.setFromEuler(_e.set(this.pitch, this.yaw, 0, 'YXZ'));
      this.onGround = this.grounded; this.gPitch = -this.pitch;
      this.throttle = clamp(this.speed / 60, 0.4, 1);
      this.sink = Math.min(0, this.vy);
      this.parachute = false;
      G.toast('PLANE MODE', this.onGround ? 'Hold Shift for throttle, pull back (S) above 110 km/h to lift off' : 'Wings out!');
    } else {
      this.mode = 'car';
      _v.set(0, 0, 1).applyQuaternion(this.q);
      this.yaw = Math.atan2(_v.x, _v.z); this.pitch = 0; this.roll = 0;
      this.vy = this.vel.y; this.vel.y = 0;
      this.grounded = this.onGround;
      this.chuteT = this.onGround ? 0 : 0.5;
      G.toast('CAR MODE', this.onGround ? '' : 'Bailing out — parachute ready');
    }
    G.audio.sfx('transform');
  }

  crash(G) {
    this.crashed = 2.6; this.root.visible = false;
    G.explode(this.pos.clone());
  }

  update(dt, I, W, env, G) {
    this.t += dt;
    if (this.crashed > 0) {
      this.crashed -= dt;
      if (this.crashed <= 0) { this.respawn(this.safe.pos, this.safe.yaw); G.toast('Respawned'); }
      return;
    }
    this.tt = clamp(this.tt + (this.mode === 'plane' ? dt : -dt) / 1.1, 0, 1);
    if (this.mode === 'car') this.updateCar(dt, I, W, env, G); else this.updatePlane(dt, I, W, env, G);

    // soft world boundary
    const d = Math.hypot(this.pos.x, this.pos.z);
    G.warn(d > 1900);
    if (d > 2300) {
      if (this.mode === 'car') { this.pos.x *= 2300 / d; this.pos.z *= 2300 / d; this.vel.multiplyScalar(0.9); }
      else {
        const want = Math.atan2(-this.pos.x, -this.pos.z);
        _v.set(0, 0, 1).applyQuaternion(this.q);
        let diff = want - Math.atan2(_v.x, _v.z); diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        this.q.premultiply(_q.setFromAxisAngle(AY, Math.sign(diff) * Math.min(Math.abs(diff), 0.9 * dt)));
      }
    }
    this.animate(dt, I, env);

    this.safeT += dt;
    const onLand = this.mode === 'car' ? this.grounded && !this.inWater : this.onGround && !this.inWater;
    if (this.safeT > 2 && onLand && this.speedKmh < 150) {
      this.safeT = 0; this.safe.pos.copy(this.pos);
      this.safe.yaw = this.mode === 'car' ? this.yaw : Math.atan2(_v.set(0, 0, 1).applyQuaternion(this.q).x, _v.z);
    }
  }

  collideBoxes(W, G, r) {
    const p = this.pos;
    if (Math.abs(p.x) > 900 || Math.abs(p.z) > 900) return false;
    for (const b of W.boxes) {
      if (p.y > b.top - 1 || p.x < b.x0 - r || p.x > b.x1 + r || p.z < b.z0 - r || p.z > b.z1 + r) continue;
      if (this.mode === 'plane') return true;
      const a = p.x - (b.x0 - r), bb = (b.x1 + r) - p.x, c = p.z - (b.z0 - r), dd = (b.z1 + r) - p.z, m = Math.min(a, bb, c, dd);
      let nx = 0, nz = 0;
      if (m === a) { p.x = b.x0 - r; nx = -1; } else if (m === bb) { p.x = b.x1 + r; nx = 1; } else if (m === c) { p.z = b.z0 - r; nz = -1; } else { p.z = b.z1 + r; nz = 1; }
      const vn = this.vel.x * nx + this.vel.z * nz;
      if (vn < 0) {
        this.vel.x -= 1.5 * vn * nx; this.vel.z -= 1.5 * vn * nz; this.vel.multiplyScalar(0.55);
        if (-vn > 10) { G.shake(Math.min(1, -vn / 40)); G.audio.sfx('hit'); }
      }
    }
    return false;
  }

  updateCar(dt, I, W, env, G) {
    const g0 = this.ground(W, this.pos.x, this.pos.z);
    this.inWater = g0.water && this.pos.y < WATER + 0.5;
    let fwd = _v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const vF0 = this.vel.dot(fwd);
    const steerIn = (I.left ? 1 : 0) - (I.right ? 1 : 0);
    this.steer = damp(this.steer, steerIn, 7, dt);
    let yawRate = 0;
    if (this.grounded) {
      const maxSteer = 0.55 / (1 + vF0 * vF0 / 200);
      yawRate = (vF0 / 2.6) * Math.tan(this.steer * maxSteer) * (this.inWater ? 0.6 : 1);
      this.yaw += yawRate * dt;
    } else if (this.parachute) this.yaw += steerIn * 0.8 * dt;
    fwd = _v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const side = _w.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    let vF = this.vel.dot(fwd), vS = this.vel.dot(side);

    this.boosting = !!I.boost && this.nitro > 0.02 && this.grounded && !this.inWater;
    if (this.boosting) this.nitro = Math.max(0, this.nitro - dt * 0.22);
    else this.nitro = Math.min(1, this.nitro + dt * 0.035);
    if (this.grounded) {
      const grip = env.grip * (this.inWater ? 0.6 : 1);
      const maxV = this.inWater ? 13 : this.boosting ? 84 : 58;
      if (I.up && vF < maxV) vF += (this.inWater ? 4 : 15) * (this.boosting ? 1.9 : 1) * Math.max(0.08, 1 - vF / maxV) * dt;
      if (I.down) { if (vF > 0.5) vF -= 26 * Math.max(0.55, grip) * dt; else vF = Math.max(-14, vF - 9 * dt); }
      if (!I.up && !I.down) vF -= Math.sign(vF) * Math.min(Math.abs(vF), (1.2 + Math.abs(vF) * 0.03) * dt);
      if (vF > maxV) vF = damp(vF, maxV, this.inWater ? 3 : 0.8, dt);
      if (I.brake) vF -= Math.sign(vF) * Math.min(Math.abs(vF), 5 * dt);
      vS *= Math.exp(-(I.brake ? 0.9 : 9) * grip * dt);
      // drift scoring
      if (Math.abs(vS) > 4 && Math.abs(vF) > 12 && !this.inWater) {
        this.drift += Math.abs(vS) * dt * 12; this.driftCalm = 0;
        this.nitro = Math.min(1, this.nitro + dt * 0.12);
        if (Math.random() < 0.7) for (const s of [-1, 1]) G.fx.smoke(this.root.localToWorld(new THREE.Vector3(s * 0.88, 0.15, -1.42)), env.snowy ? 0xf4f6fa : 0xcfcfcf);
      } else if ((this.driftCalm += dt) > 0.4 && this.drift > 0) {
        if (this.drift > 60) G.addScore(Math.round(this.drift), 'DRIFT');
        this.drift = 0;
      }
      if (this.inWater && Math.abs(vF) > 3 && Math.random() < 0.6) G.fx.splash(this.root.localToWorld(new THREE.Vector3((Math.random() - 0.5) * 2, 0.2, -2)), 0.5);
      if (env.dusty && Math.abs(vF) > 15 && Math.random() < 0.3) G.fx.smoke(this.root.localToWorld(new THREE.Vector3(0, 0.2, -2.2)), 0xb89466);
    }
    this.vel.set(fwd.x * vF + side.x * vS, 0, fwd.z * vF + side.z * vS);

    // vertical motion
    const prevY = this.pos.y;
    this.vy -= 9.81 * dt;
    if (!this.grounded) {
      this.airT += dt;
      if (this.chuteT > 0 && (this.chuteT -= dt) <= 0 && this.vy < -3) this.openChute(G);
      if (!this.parachute && this.airT > 1.2 && this.vy < -16) this.openChute(G);
    }
    if (this.parachute) {
      if (this.vy < -8) this.vy = damp(this.vy, -8, 3, dt);
      this.vel.x = damp(this.vel.x, env.wind.x * 0.5 + (I.up ? fwd.x * 9 : 0), 0.6, dt);
      this.vel.z = damp(this.vel.z, env.wind.z * 0.5 + (I.up ? fwd.z * 9 : 0), 0.6, dt);
    }
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt; this.pos.y += this.vy * dt;
    this.collideBoxes(W, G, 1.4);
    const g = this.ground(W, this.pos.x, this.pos.z);
    if (this.pos.y <= g.y) {
      if (!this.grounded) this.land(G, g);
      this.grounded = true;
      this.vy = clamp((g.y - prevY) / dt, -20, 25);
      this.pos.y = g.y;
    } else if (this.grounded && this.pos.y - g.y < 0.3) {
      this.vy = clamp((g.y - prevY) / dt, -20, 25); this.pos.y = g.y;
    } else this.grounded = false;
    if (g.water && this.grounded) this.pos.y += Math.sin(this.t * 2.2) * 0.05;

    // body orientation
    let tp, tr;
    if (this.grounded) {
      const hF = this.ground(W, this.pos.x + fwd.x * 1.4, this.pos.z + fwd.z * 1.4).y, hB = this.ground(W, this.pos.x - fwd.x * 1.4, this.pos.z - fwd.z * 1.4).y;
      const hL = this.ground(W, this.pos.x + side.x * 0.9, this.pos.z + side.z * 0.9).y, hR = this.ground(W, this.pos.x - side.x * 0.9, this.pos.z - side.z * 0.9).y;
      tp = -Math.atan2(hF - hB, 2.8) + (I.down && vF > 5 ? 0.03 : I.up ? -0.015 : 0);
      tr = Math.atan2(hL - hR, 1.8) - yawRate * vF * 0.0035;
      if (g.water) { tp += Math.sin(this.t * 1.7) * 0.03; tr += Math.sin(this.t * 1.3) * 0.04; }
    } else { tp = this.parachute ? 0 : clamp(-Math.atan2(this.vy, Math.max(8, Math.abs(vF))) * 0.6, -0.6, 0.6); tr = 0; }
    this.pitch = damp(this.pitch, tp, this.grounded ? 12 : 2, dt);
    this.roll = damp(this.roll, tr, this.grounded ? 10 : 2, dt);
    this.root.quaternion.setFromEuler(_e.set(this.pitch, this.yaw, this.roll, 'YXZ'));
    this.vF = vF; this.vS = vS;
    this.speedKmh = Math.abs(vF) * 3.6;
    this.alt = this.pos.y - g.y;
  }

  openChute(G) { if (this.parachute) return; this.parachute = true; G.toast('Parachute!'); G.audio.sfx('chute'); }

  land(G, g) {
    const impact = -this.vy;
    this.parachute = false;
    if (impact > 6) { G.shake(Math.min(1, impact / 30)); G.audio.sfx('thud'); this.bounceV = -Math.min(2, impact * 0.08); }
    if (g.water && impact > 3) G.fx.splash(this.pos.clone(), 2);
    if (this.airT > 0.7) G.addScore(Math.round(this.airT * 120), 'AIR TIME');
    this.airT = 0;
  }

  updatePlane(dt, I, W, env, G) {
    const q = this.q, e = ease(this.tt);
    const pitchIn = (I.down ? 1 : 0) - (I.up ? 1 : 0);
    const rollIn = (I.right ? 1 : 0) - (I.left ? 1 : 0);
    const yawIn = (I.yawR ? 1 : 0) - (I.yawL ? 1 : 0);
    if (I.boost) this.throttle = Math.min(1, this.throttle + dt * 0.6);
    if (I.thrDown) this.throttle = Math.max(0, this.throttle - dt * 0.6);
    this.burner = !!I.boost && this.throttle > 0.99 && this.nitro > 0.02;
    this.nitro = this.burner ? Math.max(0, this.nitro - dt * 0.15) : Math.min(1, this.nitro + dt * 0.04);
    const eff = clamp((this.speed - 8) / 40, 0.12, 1) * (0.25 + 0.75 * e);

    if (this.onGround) {
      _v.set(0, 0, 1).applyQuaternion(q);
      let yaw = Math.atan2(_v.x, _v.z);
      yaw += -(rollIn + yawIn) * 0.7 * Math.min(1, this.speed / 6) * dt / (1 + this.speed / 40);
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const tp = Math.atan2(this.ground(W, this.pos.x + fx * 2, this.pos.z + fz * 2).y - this.ground(W, this.pos.x - fx * 2, this.pos.z - fz * 2).y, 4);
      this.gPitch = damp(this.gPitch, pitchIn > 0 && this.speed > STALL * 0.85 ? 0.2 : tp, 4, dt);
      q.setFromEuler(_e.set(-this.gPitch, yaw, 0, 'YXZ'));
    } else {
      const left = _w.set(1, 0, 0).applyQuaternion(q);
      q.multiply(_q.setFromAxisAngle(AX, -pitchIn * 1.1 * eff * dt));
      q.multiply(_q.setFromAxisAngle(AZ, rollIn * 1.7 * eff * dt));
      q.multiply(_q.setFromAxisAngle(AY, -yawIn * 0.55 * eff * dt));
      q.premultiply(_q.setFromAxisAngle(AY, -left.y * 0.95 * eff * dt));
      const upY = _v.set(0, 1, 0).applyQuaternion(q).y;
      if (!rollIn) q.multiply(_q.setFromAxisAngle(AZ, (upY > 0 ? -left.y : left.y >= 0 ? -1 : 1) * 1.1 * dt));
      if (this.speed < STALL) q.multiply(_q.setFromAxisAngle(AX, (1 - this.speed / STALL) * 0.9 * dt));
      if (env.turb > 0) q.multiply(_q.setFromEuler(_e.set((Math.random() - 0.5) * env.turb * dt, 0, (Math.random() - 0.5) * env.turb * 1.5 * dt)));
    }
    q.normalize();
    const fwd = _v.set(0, 0, 1).applyQuaternion(q);
    const thin = clamp(1 - (this.pos.y - 1200) / 1200, 0.3, 1);
    const thrust = (this.throttle * 13 + (this.burner ? 11 : 0)) * thin * (0.3 + 0.7 * e);
    const drag = 0.0022 * this.speed * this.speed + (this.onGround ? (this.inWater ? 3 : 0.6) + (I.thrDown && this.throttle < 0.05 ? 9 : 0) : 0);
    this.speed = Math.max(0, this.speed + (thrust - drag - (this.onGround ? 0 : 9.81 * fwd.y)) * dt);
    const lr = clamp((this.speed / STALL) ** 2, 0, 1) * e;
    this.sink = this.onGround ? 0 : damp(this.sink, -(1 - lr) * 24, 1.4, dt);
    this.vel.copy(fwd).multiplyScalar(this.speed); this.vel.y += this.sink;
    if (!this.onGround) this.vel.addScaledVector(env.wind, 0.55);
    this.pos.addScaledVector(this.vel, dt);

    if (this.collideBoxes(W, G, 2.2)) { this.crash(G); return; }
    const g = this.ground(W, this.pos.x, this.pos.z);
    this.inWater = g.water;
    if (this.pos.y <= g.y) {
      if (!this.onGround) {
        const descent = -this.vel.y, bank = Math.abs(_w.set(1, 0, 0).applyQuaternion(q).y);
        const rise = this.ground(W, this.pos.x + fwd.x * 8, this.pos.z + fwd.z * 8).y - g.y;
        if (descent < 9 && bank < 0.42 && fwd.y > -0.32 && rise < 3) {
          this.onGround = true;
          if (descent < 3) G.addScore(300, g.water ? 'SPLASHDOWN' : 'SMOOTH LANDING'); else { G.toast('Landed'); G.shake(0.3); }
          if (g.water) G.fx.splash(this.pos.clone(), 2.5);
          G.audio.sfx('thud');
        } else { this.crash(G); return; }
      }
      this.pos.y = g.y;
    } else if (this.onGround) {
      if (fwd.y > 0.04 && this.speed > STALL * 0.85) { this.onGround = false; G.toast('Lift off!'); }
      else this.pos.y = g.y;
    }
    if (this.onGround && g.water && this.speed > 4 && Math.random() < 0.7) G.fx.splash(this.root.localToWorld(new THREE.Vector3((Math.random() - 0.5) * 3, 0.1, -1.5)), 0.7);
    this.root.quaternion.copy(q);
    this.speedKmh = this.speed * 3.6;
    this.alt = this.pos.y - g.y;
  }

  animate(dt, I, env) {
    const e = ease(this.tt), plane = this.mode === 'plane';
    for (const w of this.wings) { w.g.scale.x = 0.02 + 0.98 * e; w.g.rotation.z = w.s * (1 - e) * 1.4; w.g.visible = e > 0.01; }
    this.fin.scale.y = Math.max(0.01, e); this.fin.visible = e > 0.01;
    this.stab.scale.x = Math.max(0.01, e); this.stab.visible = e > 0.01;
    this.canard.scale.x = Math.max(0.01, e); this.canard.visible = e > 0.01;
    this.nozzle.scale.setScalar(Math.max(0.01, e)); this.nozzle.visible = e > 0.01;
    const roll = plane ? this.speed : this.vF || 0;
    for (const w of this.wheels) {
      w.fold.rotation.z = w.side * e * Math.PI / 2;
      w.fold.position.y = 0.36 + e * 0.05;
      w.spin.rotation.x += roll / 0.36 * dt * (1 - e * 0.7);
      if (w.front) w.steer.rotation.y = this.steer * 0.5 * (1 - e);
    }
    const fl = 0.7 + Math.random() * 0.5;
    for (const f of this.exFlames) { f.visible = this.boosting; f.scale.set(1, 1, fl * 1.4); }
    this.jet.scale.set(1 + (this.burner ? 0.4 : 0), 1 + (this.burner ? 0.4 : 0), (0.15 + this.throttle * 0.8 + (this.burner ? 1.3 : 0)) * fl);
    this.jet.material.color.setHex(this.burner ? 0x8fb8ff : 0xffa040);
    this.jet.visible = plane && e > 0.6;
    const on = this.autoLights ? env.night > 0.45 || env.fog > 0.003 : this.lights;
    this.lightsOn = on;
    this.spot.intensity = on ? 900 : 0;
    this.headMat.emissiveIntensity = on ? 4 : 0.4;
    const braking = !plane && I.down && (this.vF || 0) > 1;
    this.tailMat.emissiveIntensity = braking ? 4 : on ? 1.4 : 0.3;
    this.strobeMat.color.setScalar(plane && (this.t % 1.2) < 0.08 ? 6 : 0.2);
    this.chute = damp(this.chute, this.parachute ? 1 : 0, 4, dt);
    this.chuteG.visible = this.chute > 0.02;
    this.chuteG.scale.setScalar(Math.max(0.01, this.chute));
    this.chuteG.rotation.z = Math.sin(this.t * 1.3) * 0.08;
    this.bounceV += (-this.bounce * 60 - this.bounceV * 8) * dt; this.bounce += this.bounceV * dt;
    this.body.position.y = this.bounce * 0.25;
  }

  get forward() { return this.mode === 'car' ? new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)) : new THREE.Vector3(0, 0, 1).applyQuaternion(this.q); }
}

// GPU particle pools: tyre smoke, dust, splashes, explosions.
import * as THREE from 'three';

const VS = `
attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
uniform float uScale; varying vec3 vC; varying float vA;
void main(){
  vC = aColor; vA = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aAlpha > 0.0 ? aSize * uScale / max(0.3, -mv.z) : 0.0;
}`;
const FS = `
uniform sampler2D uTex; varying vec3 vC; varying float vA;
void main(){ vec4 t = texture2D(uTex, gl_PointCoord); gl_FragColor = vec4(vC, t.a * vA); }`;

class Pool {
  constructor(scene, n, tex, additive) {
    this.n = n; this.i = 0;
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3); this.col = new Float32Array(n * 3);
    this.size = new Float32Array(n); this.alpha = new Float32Array(n);
    this.grow = new Float32Array(n); this.life = new Float32Array(n); this.max = new Float32Array(n);
    this.a0 = new Float32Array(n); this.drag = new Float32Array(n); this.grav = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    this.attrs = {
      position: new THREE.BufferAttribute(this.pos, 3), aColor: new THREE.BufferAttribute(this.col, 3),
      aSize: new THREE.BufferAttribute(this.size, 1), aAlpha: new THREE.BufferAttribute(this.alpha, 1),
    };
    for (const k in this.attrs) { this.attrs[k].setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, this.attrs[k]); }
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: tex }, uScale: { value: 800 } }, vertexShader: VS, fragmentShader: FS,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false;
    scene.add(this.pts);
  }
  emit(p, v, size, grow, life, color, alpha, drag, grav) {
    const i = this.i; this.i = (this.i + 1) % this.n;
    this.pos.set([p.x, p.y, p.z], i * 3); this.vel.set([v.x, v.y, v.z], i * 3);
    const c = new THREE.Color(color); this.col.set([c.r, c.g, c.b], i * 3);
    this.size[i] = size; this.grow[i] = grow; this.life[i] = this.max[i] = life; this.a0[i] = alpha; this.alpha[i] = alpha;
    this.drag[i] = drag; this.grav[i] = grav;
  }
  update(dt) {
    let any = false;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) { this.alpha[i] = 0; any = true; } continue; }
      any = true;
      this.life[i] -= dt;
      const k = Math.exp(-this.drag[i] * dt), j = i * 3;
      this.vel[j] *= k; this.vel[j + 1] = this.vel[j + 1] * k - this.grav[i] * dt; this.vel[j + 2] *= k;
      this.pos[j] += this.vel[j] * dt; this.pos[j + 1] += this.vel[j + 1] * dt; this.pos[j + 2] += this.vel[j + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      const t = this.life[i] / this.max[i];
      this.alpha[i] = Math.max(0, this.a0[i] * Math.min(1, t * 1.5) * Math.min(1, (1 - t) * 8 + 0.2));
    }
    if (any) for (const k in this.attrs) this.attrs[k].needsUpdate = true;
  }
}

const R = () => Math.random() - 0.5;
export class Effects {
  constructor(scene, tex) {
    this.soft = new Pool(scene, 1200, tex, false);
    this.glow = new Pool(scene, 500, tex, true);
    this.v = new THREE.Vector3();
  }
  setScale(s) { this.soft.mat.uniforms.uScale.value = s; this.glow.mat.uniforms.uScale.value = s; }
  smoke(p, color = 0xcfcfcf) {
    this.soft.emit(p, this.v.set(R() * 1.5, 0.6 + Math.random(), R() * 1.5), 0.8, 2.4, 1.4 + Math.random(), color, 0.4, 1.2, -0.2);
  }
  splash(p, s = 1) {
    for (let i = 0; i < 5 * s; i++)
      this.soft.emit(p, this.v.set(R() * 5 * s, 2 + Math.random() * 4 * s, R() * 5 * s), 0.35 + s * 0.15, 0.8, 0.9, 0xe8f4ff, 0.8, 0.4, 9.8);
  }
  explode(p) {
    for (let i = 0; i < 80; i++)
      this.glow.emit(p, this.v.set(R() * 30, Math.random() * 22, R() * 30), 2 + Math.random() * 2, 3, 0.6 + Math.random() * 0.7, i % 3 ? 0xff8a2a : 0xffe08a, 1, 2.5, 2);
    for (let i = 0; i < 60; i++)
      this.soft.emit(p, this.v.set(R() * 14, 3 + Math.random() * 8, R() * 14), 3, 6, 2.5 + Math.random() * 2, 0x2a2622, 0.75, 1.2, -1);
  }
  update(dt) { this.soft.update(dt); this.glow.update(dt); }
}

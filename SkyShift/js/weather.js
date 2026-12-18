// Sky, sun/moon, day-night, clouds, fog, rain/snow/sand, lightning, wind.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import * as TX from './textures.js';
import { smooth, lerp } from './terrain.js';

const P = (o) => Object.assign({ clouds: 0.25, over: 0, fog: 0.00018, rain: 0, snow: 0, sand: 0, wind: 3, grip: 1, wet: 0, storm: 0, cover: 0 }, o);
export const PRESETS = {
  clear: P({ name: 'Clear' }),
  cloudy: P({ name: 'Cloudy', clouds: 0.85, over: 0.45, fog: 0.0003, wind: 6 }),
  rain: P({ name: 'Rain', clouds: 1, over: 0.8, fog: 0.0011, rain: 0.65, wind: 8, grip: 0.72, wet: 1 }),
  storm: P({ name: 'Storm', clouds: 1, over: 0.95, fog: 0.0016, rain: 1, wind: 18, grip: 0.62, wet: 1, storm: 1 }),
  snow: P({ name: 'Snow', clouds: 0.95, over: 0.7, fog: 0.0015, snow: 1, wind: 5, grip: 0.5, wet: 0.25, cover: 1 }),
  fog: P({ name: 'Fog', clouds: 0.5, over: 0.75, fog: 0.0055, wind: 1, grip: 0.95, wet: 0.4 }),
  sand: P({ name: 'Sandstorm', clouds: 0.2, over: 0.55, fog: 0.004, sand: 1, wind: 22, grip: 0.82 }),
};
export const ORDER = ['clear', 'cloudy', 'rain', 'storm', 'snow', 'fog', 'sand'];
const KEYS = ['clouds', 'over', 'fog', 'rain', 'snow', 'sand', 'wind', 'grip', 'wet', 'storm'];

const precipVS = `
uniform vec3 uCam; uniform vec3 uBox; uniform vec3 uOff; uniform vec3 uDir; uniform float uLen; uniform float uSway; uniform float uTime; uniform float uSize; uniform float uScale;
attribute float aEnd;
void main(){
  vec3 o = position + uOff;
  o.x += sin(uTime * 1.3 + position.y * 0.37 + position.z) * uSway;
  o.z += cos(uTime * 1.1 + position.x * 0.29) * uSway;
  vec3 base = uCam - uBox * 0.5;
  vec3 w = base + mod(o - base, uBox);
  w -= uDir * aEnd * uLen;
  vec4 mv = viewMatrix * vec4(w, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * uScale / max(0.5, -mv.z);
}`;
const precipFS = (points) => `
uniform vec3 uColor; uniform float uOpacity;
void main(){
  float a = uOpacity;
  ${points ? 'float d = length(gl_PointCoord - 0.5); a *= smoothstep(0.5, 0.1, d);' : ''}
  gl_FragColor = vec4(uColor, a);
}`;

function precip(scene, count, box, lines, color, opacity, size, sway) {
  const pos = new Float32Array(count * (lines ? 6 : 3)), end = new Float32Array(count * (lines ? 2 : 1));
  for (let i = 0; i < count; i++) {
    const x = Math.random() * box[0], y = Math.random() * box[1], z = Math.random() * box[2];
    if (lines) { pos.set([x, y, z, x, y, z], i * 6); end[i * 2 + 1] = 1; } else pos.set([x, y, z], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  const u = {
    uCam: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(...box) }, uOff: { value: new THREE.Vector3() },
    uDir: { value: new THREE.Vector3(0, -1, 0) }, uLen: { value: 0.9 }, uSway: { value: sway }, uTime: { value: 0 },
    uSize: { value: size }, uScale: { value: 800 }, uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity },
  };
  const m = new THREE.ShaderMaterial({ uniforms: u, vertexShader: precipVS, fragmentShader: precipFS(!lines), transparent: true, depthWrite: false });
  const o = lines ? new THREE.LineSegments(g, m) : new THREE.Points(g, m);
  o.frustumCulled = false; o.visible = false; o.count = count; o.lines = lines; o.baseOpacity = opacity;
  scene.add(o);
  return o;
}

export class Weather {
  constructor(scene, renderer) {
    this.scene = scene; this.renderer = renderer;
    this.time = 13; this.cycle = true; this.key = 'clear';
    this.cur = { ...PRESETS.clear }; this.target = PRESETS.clear;
    this.wind = new THREE.Vector3(); this.windAng = 0.6; this.t = 0;
    this.snowU = { value: 0 };
    this.night = 0; this.flash = 0; this.strikeIn = 4;

    this.sky = new Sky(); this.sky.scale.setScalar(9000); scene.add(this.sky);
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(8600, 32, 16),
      new THREE.MeshBasicMaterial({ side: THREE.BackSide, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    scene.add(this.dome);
    this.tint = new THREE.Mesh(new THREE.SphereGeometry(8750, 32, 16), new THREE.ShaderMaterial({
      uniforms: { uCol: { value: new THREE.Color(0.045, 0.16, 0.55) }, uAmt: { value: 0 } },
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 uCol; uniform float uAmt; varying vec3 vD; void main(){ gl_FragColor = vec4(uCol, smoothstep(-0.02, 0.6, vD.y) * uAmt);\n#include <colorspace_fragment>\n}',
      side: THREE.BackSide, transparent: true, depthWrite: false, fog: false,
    }));
    scene.add(this.tint);
    const sp = [];
    for (let i = 0; i < 1800; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9 + 0.05, Math.random() - 0.5).normalize().multiplyScalar(8000);
      sp.push(v.x, v.y, v.z);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, color: 0xffffff, transparent: true, fog: false, depthWrite: false }));
    scene.add(this.stars);
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(140, 24, 12), new THREE.MeshBasicMaterial({ color: 0xf2f0e6, fog: false, transparent: true }));
    scene.add(this.moon);

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.shadow.camera.left = this.sun.shadow.camera.bottom = -130;
    this.sun.shadow.camera.right = this.sun.shadow.camera.top = 130;
    this.sun.shadow.camera.near = 10; this.sun.shadow.camera.far = 1200;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.6;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x4a4233, 0.6); scene.add(this.hemi);
    scene.fog = new THREE.FogExp2(0xa8c4dc, 0.0002);

    const ct = TX.clouds(); ct.repeat.set(5, 5); this.cloudTex = ct; this.cloudOff = new THREE.Vector2();
    this.clouds = new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: ct, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.clouds.position.y = 720; scene.add(this.clouds);

    this.rain = precip(scene, 9000, [90, 50, 90], true, 0xb8c4d4, 0.38, 0, 0);
    this.snow = precip(scene, 7000, [110, 60, 110], false, 0xffffff, 0.95, 0.16, 0.9);
    this.dust = precip(scene, 6000, [130, 40, 130], false, 0xc89a62, 0.55, 0.35, 0.4);

    this.bolt = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xeef2ff, fog: false, transparent: true }));
    this.bolt.visible = false; this.bolt.frustumCulled = false; scene.add(this.bolt);

    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    const envSky = new THREE.Mesh(this.sky.geometry, this.sky.material); envSky.scale.setScalar(9000);
    const envDome = new THREE.Mesh(this.dome.geometry, this.dome.material);
    this.envScene.add(envSky, new THREE.Mesh(this.tint.geometry, this.tint.material), envDome);
    this.envT = 99; this.envSig = '';

    this.sunDir = new THREE.Vector3();
    this.tmpC = new THREE.Color();
  }

  set(key) { this.key = key; this.target = PRESETS[key]; }

  setScale(h, fov) {
    const s = h / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    for (const p of [this.rain, this.snow, this.dust]) p.material.uniforms.uScale.value = s;
  }

  update(dt, cam, audio) {
    const c = this.cur, T = this.target;
    this.t += dt;
    if (this.cycle) this.time = (this.time + dt * 0.02) % 24;
    const k = Math.min(1, dt * 0.35);
    for (const key of KEYS) c[key] += (T[key] - c[key]) * k;
    this.snowU.value += Math.sign(T.cover - this.snowU.value) * Math.min(Math.abs(T.cover - this.snowU.value), dt * (T.cover ? 0.05 : 0.03));

    // sun & moon
    const e = ((this.time - 6) / 12) * Math.PI;
    const sd = this.sunDir.set(Math.cos(e), Math.sin(e), 0.35).normalize();
    const day = smooth(-0.1, 0.12, sd.y), night = 1 - day, dusk = (1 - smooth(0.02, 0.4, Math.abs(sd.y))) * (1 - c.over);
    this.night = night;
    const su = this.sky.material.uniforms;
    su.sunPosition.value.copy(sd);
    su.turbidity.value = lerp(3.5, 12, c.over) + c.sand * 8;
    su.rayleigh.value = lerp(2.2, 3.2, dusk) * (1 - c.over * 0.6) + c.sand;
    su.mieCoefficient.value = 0.003 + c.over * 0.01 + c.sand * 0.02;
    su.mieDirectionalG.value = 0.8;
    const moonDir = sd.clone().negate(); moonDir.y = Math.abs(moonDir.y) * 0.8 + 0.15; moonDir.normalize();
    this.moon.position.copy(cam.position).addScaledVector(moonDir, 7600);
    this.moon.material.opacity = night * (1 - c.over * 0.9);
    this.moon.visible = this.moon.material.opacity > 0.02;

    const useSun = sd.y > -0.03;
    const dir = useSun ? sd : moonDir;
    this.sun.position.copy(cam.position).addScaledVector(dir, 500);
    this.sun.target.position.copy(cam.position);
    const sunI = 3.2 * day * (1 - c.over * 0.78) * (1 - c.sand * 0.45);
    const moonI = 0.3 * night * (1 - c.over * 0.75);
    this.sun.intensity = useSun ? sunI : moonI;
    if (useSun) this.sun.color.setRGB(1, lerp(1, 0.68, dusk), lerp(1, 0.42, dusk)); else this.sun.color.setRGB(0.62, 0.72, 1);
    this.hemi.intensity = 0.15 + 0.5 * day * (1 - c.over * 0.3) + night * 0.12 + this.flash * 3;
    this.hemi.color.setRGB(lerp(0.55, 0.75, day), lerp(0.62, 0.84, day), 1);

    // fog / horizon colour
    const fc = this.tmpC;
    const dayR = lerp(0.62, 0.56, c.over), dayG = lerp(0.74, 0.58, c.over), dayB = lerp(0.88, 0.62, c.over);
    fc.setRGB(dayR + dusk * 0.3, dayG + dusk * 0.02, dayB - dusk * 0.2);
    fc.lerp(new THREE.Color(0.78, 0.58, 0.36), c.sand * 0.85);
    fc.multiplyScalar(lerp(0.035, 1, day) * (1 - c.storm * 0.35));
    fc.lerp(new THREE.Color(0.85, 0.88, 1), this.flash * 0.6);
    this.scene.fog.color.copy(fc);
    this.scene.fog.density = c.fog;
    this.renderer.setClearColor(fc);
    this.dome.material.color.copy(fc);
    this.dome.material.opacity = Math.min(1, c.over * 0.85 + c.sand * 0.4 + c.fog * 60 + this.flash * 0.5);
    this.tint.material.uniforms.uAmt.value = 0.5 * day * (1 - c.over) * (1 - c.sand) * (1 - dusk * 0.8);
    this.tint.position.copy(cam.position);
    this.dome.position.copy(cam.position); this.sky.position.copy(cam.position); this.stars.position.copy(cam.position);
    this.stars.material.opacity = night * (1 - c.over);
    this.renderer.toneMappingExposure = lerp(0.5, 0.78, night);

    // clouds
    this.cloudOff.x += this.wind.x * dt * 0.00003; this.cloudOff.y += this.wind.z * dt * 0.00003;
    this.clouds.position.x = cam.position.x; this.clouds.position.z = cam.position.z;
    this.cloudTex.offset.set(cam.position.x / 16000 * 5 + this.cloudOff.x, cam.position.z / 16000 * 5 + this.cloudOff.y);
    this.clouds.material.opacity = Math.min(1, c.clouds * 1.15);
    const shade = lerp(1, 0.38, c.over) * lerp(0.05, 1, day) + this.flash;
    this.clouds.material.color.setRGB(shade + dusk * 0.25, shade + dusk * 0.08, shade);

    // wind
    this.windAng += dt * 0.012;
    const gust = 1 + 0.4 * Math.sin(this.t * 0.7) * Math.sin(this.t * 1.9);
    this.wind.set(Math.cos(this.windAng), 0, Math.sin(this.windAng)).multiplyScalar(c.wind * gust);

    // precipitation
    const P = [[this.rain, c.rain, 26], [this.snow, c.snow, 2.2], [this.dust, c.sand, 1]];
    for (const [p, amt, fall] of P) {
      p.visible = amt > 0.02;
      if (!p.visible) continue;
      const u = p.material.uniforms;
      const vel = new THREE.Vector3(this.wind.x * (p.lines ? 0.6 : 0.9), -fall, this.wind.z * (p.lines ? 0.6 : 0.9));
      u.uOff.value.addScaledVector(vel, dt);
      u.uDir.value.copy(vel).normalize();
      u.uCam.value.copy(cam.position);
      u.uTime.value = this.t;
      u.uOpacity.value = p.baseOpacity * Math.min(1, amt * 1.4) * (p === this.dust ? 1 : lerp(1, 0.45, night));
      p.geometry.setDrawRange(0, Math.floor(p.count * amt) * (p.lines ? 2 : 1));
    }

    // lightning
    this.flash = Math.max(0, this.flash - dt * 4);
    if (this.bolt.visible && (this.boltT -= dt) <= 0) this.bolt.visible = false;
    if (c.storm > 0.5 && (this.strikeIn -= dt) <= 0) {
      this.strikeIn = 3 + Math.random() * 9;
      const a = Math.random() * 6.28, d = 250 + Math.random() * 900;
      const bx = cam.position.x + Math.cos(a) * d, bz = cam.position.z + Math.sin(a) * d;
      const pts = []; let x = bx, z = bz;
      for (let y = 700; y > 0; y -= 25 + Math.random() * 30) { pts.push(x, y, z); x += (Math.random() - 0.5) * 40; z += (Math.random() - 0.5) * 40; }
      pts.push(x, 0, z);
      this.bolt.geometry.dispose();
      this.bolt.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      this.bolt.visible = true; this.boltT = 0.22; this.flash = 1;
      audio?.thunder(Math.min(3.5, d / 343), 1 - d / 1400);
    }
    audio?.setRain(c.rain);

    // re-render the environment map now and then
    this.envT += dt;
    const sig = `${sd.y.toFixed(2)}|${this.key}|${c.over.toFixed(2)}|${c.sand.toFixed(2)}|${this.flash > 0.5}`;
    if (this.envT > 1.5 && sig !== this.envSig) {
      this.envT = 0; this.envSig = sig;
      const old = this.envRT;
      this.envRT = this.pmrem.fromScene(this.envScene, 0, 1, 20000);
      this.scene.environment = this.envRT.texture;
      old?.dispose();
    }
    return { night, day, wet: c.wet, grip: c.grip, flash: this.flash };
  }
}

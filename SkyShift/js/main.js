// SkyShift — game bootstrap, input, camera, HUD and main loop.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import * as TX from './textures.js';
import { buildTerrain, RUNWAY, WATER, HALF, SIZE, lerp } from './terrain.js';
import { buildCity, buildNature } from './city.js';
import { Weather, PRESETS, ORDER } from './weather.js';
import { Vehicle } from './vehicle.js';
import { Effects } from './effects.js';
import { AudioFX } from './audio.js';
import { Missions } from './missions.js';

const $ = (id) => document.getElementById(id);
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const step = async (msg, pct) => {
  $('load').textContent = msg; $('barFill').style.width = pct + '%';
  await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
};
const settings = { quality: 'med', vol: 0.7 };
try { Object.assign(settings, JSON.parse(localStorage.getItem('skyshift.settings') || '{}')); } catch {}
const saveSettings = () => { try { localStorage.setItem('skyshift.settings', JSON.stringify(settings)); } catch {} };

const hot = window.claude?.hot;
let boot = {};
const bootReady = new Promise(res => {
  if (hot?.ready) { const t = setTimeout(res, 1500); hot.ready(d => { boot = d || {}; clearTimeout(t); res(); }); }
  else { boot = hot?.data ?? {}; res(); }
});

async function main() {
  await step('Starting the renderer…', 5);
  const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.3, 12000);

  await step('Shaping the island…', 15);
  const weather = new Weather(scene, renderer);
  const T = buildTerrain(scene, weather.snowU);
  await step('Raising the city…', 45);
  const city = buildCity(scene, T, weather.snowU);
  await step('Planting forests…', 60);
  buildNature(scene, T, weather.snowU, settings.quality === 'low' ? 1600 : settings.quality === 'high' ? 4500 : 3000);
  await step('Building your car…', 78);
  const veh = new Vehicle(scene);
  const fx = new Effects(scene, TX.dot());
  const audio = new AudioFX(); audio.vol = settings.vol;
  const missions = new Missions(scene, T, city.boxes);
  const W = { heightAt: T.heightAt, boxes: city.boxes };
  const mapImg = T.mapImage();
  const lampLights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xffd9a0, 0, 32, 1.6); scene.add(l); return l; });
  const startPos = { x: RUNWAY.x - RUNWAY.len / 2 + 45, y: RUNWAY.y, z: RUNWAY.z };
  veh.respawn(startPos, Math.PI / 2); veh.safe.pos.set(startPos.x, startPos.y, startPos.z); veh.safe.yaw = Math.PI / 2;

  // ---------- HUD helpers ----------
  const toastEl = $('toast'), subEl = $('sub');
  let toastT = 0, score = 0, shakeAmt = 0;
  const G = {
    audio, fx,
    toast(t, s = '') { toastEl.textContent = t; subEl.textContent = s; toastEl.style.opacity = subEl.style.opacity = 1; toastT = s ? 3.2 : 1.8; },
    addScore(p, label) { score += p; G.toast(`${label}  +${p}`); },
    shake(a) { shakeAmt = Math.max(shakeAmt, a); },
    explode(p) { fx.explode(p); audio.sfx('crash'); G.shake(1); G.toast('CRASH!', 'Respawning…'); },
    warn(on) { $('warn').style.display = on ? 'block' : 'none'; },
  };

  // ---------- quality ----------
  let composer = null, useBloom = false;
  function resize() {
    const w = innerWidth, h = innerHeight, pr = renderer.getPixelRatio();
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    weather.setScale(h * pr, camera.fov);
    fx.setScale(h * pr / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)));
    if (composer) { composer.setPixelRatio(pr); composer.setSize(w, h); }
  }
  function applyQuality(q) {
    settings.quality = q; saveSettings();
    $('quality').value = q; $('q0').value = q;
    const dpr = window.devicePixelRatio || 1;
    renderer.setPixelRatio(q === 'low' ? Math.min(1, dpr) * 0.8 : q === 'med' ? Math.min(dpr, 1.25) : Math.min(dpr, 2));
    const sh = q !== 'low';
    if (renderer.shadowMap.enabled !== sh) {
      renderer.shadowMap.enabled = sh;
      scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => m.needsUpdate = true); });
    }
    weather.sun.castShadow = sh;
    const ms = q === 'high' ? 2048 : 1024;
    if (weather.sun.shadow.mapSize.x !== ms) { weather.sun.shadow.mapSize.set(ms, ms); weather.sun.shadow.map?.dispose(); weather.sun.shadow.map = null; }
    lampLights.forEach(l => l.visible = q !== 'low');
    useBloom = q === 'high';
    if (useBloom && !composer) {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.35, 0.5, 0.9));
      composer.addPass(new OutputPass());
    }
    resize();
  }
  addEventListener('resize', resize);
  applyQuality(settings.quality);

  // ---------- weather controls ----------
  const wxBtns = $('wxBtns');
  wxBtns.innerHTML = ORDER.map((k, i) => `<button data-w="${k}">${i + 1} · ${PRESETS[k].name}</button>`).join('');
  const tips = { clear: '', cloudy: 'Overcast skies', rain: 'Wet roads — less grip', storm: 'Lightning, gusts and turbulence', snow: 'Snow is settling — brake early', fog: 'Visibility is low — lights on', sand: 'Strong wind, low visibility' };
  function setWeather(k, quiet) {
    weather.set(k);
    wxBtns.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.w === k));
    $('hWeather').textContent = PRESETS[k].name;
    if (!quiet) G.toast(PRESETS[k].name.toUpperCase(), tips[k]);
  }
  wxBtns.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { setWeather(b.dataset.w); b.blur(); } });
  setWeather('clear', true);

  // ---------- input ----------
  const keys = {};
  let playing = false, paused = false, camMode = 0, orbitYaw = 0, orbitPitch = 0, zoom = 1, dragT = 9, dragging = false, lastX = 0, lastY = 0;
  function resetToRoad() {
    let bi = 0, bd = 1e12;
    T.pts.forEach((p, i) => { const d = (p.x - veh.pos.x) ** 2 + (p.z - veh.pos.z) ** 2; if (d < bd) { bd = d; bi = i; } });
    const p = T.pts[bi], n = T.pts[(bi + 1) % T.pts.length];
    veh.respawn({ x: p.x, y: T.rh[bi], z: p.z }, Math.atan2(n.x - p.x, n.z - p.z));
    G.toast('Back on the road');
  }
  function press(code) {
    if (code === 'KeyP') { paused = !paused; G.toast(paused ? 'PAUSED' : 'GO'); return; }
    if (paused) return;
    if (code === 'KeyT') veh.toggle(G);
    else if (code === 'KeyC') { camMode = (camMode + 1) % 3; G.toast(['Chase camera', 'Cockpit camera', 'Wide camera'][camMode]); }
    else if (code === 'KeyL') { veh.autoLights = false; veh.lights = !veh.lightsOn; G.toast(veh.lights ? 'Lights on' : 'Lights off'); }
    else if (code === 'KeyR') resetToRoad();
    else if (/^Digit[1-7]$/.test(code)) setWeather(ORDER[+code.slice(5) - 1]);
    else if (code === 'KeyN') { weather.time = (weather.time + 3) % 24; G.toast(clock(weather.time)); }
    else if (code === 'KeyG') missions.startRace(G);
    else if (code === 'KeyM') G.toast(audio.toggleMute() ? 'Sound off' : 'Sound on');
    else if (code === 'KeyI') { const k = $('keys'); k.style.display = k.style.display === 'none' ? '' : 'none'; }
  }
  addEventListener('keydown', e => {
    if (e.code === 'Escape') { $('menu').style.display = 'none'; return; }
    if (e.target.closest?.('select,input')) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    keys[e.code] = true;
    if (playing && !e.repeat) press(e.code);
  });
  addEventListener('keyup', e => { keys[e.code] = false; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
  const cv = $('gl');
  cv.addEventListener('pointerdown', e => { dragging = true; lastX = e.clientX; lastY = e.clientY; });
  addEventListener('pointerup', () => { dragging = false; });
  addEventListener('pointermove', e => {
    if (!dragging || e.pointerType === 'touch') return;
    orbitYaw -= (e.clientX - lastX) * 0.006; orbitPitch = Math.max(-0.3, Math.min(1.1, orbitPitch + (e.clientY - lastY) * 0.004));
    lastX = e.clientX; lastY = e.clientY; dragT = 0;
  });
  cv.addEventListener('wheel', e => { zoom = Math.max(0.5, Math.min(2.5, zoom * (e.deltaY > 0 ? 1.1 : 0.9))); }, { passive: true });
  if (matchMedia('(pointer: coarse)').matches) {
    $('touch').style.display = 'block';
    $('touch').querySelectorAll('button').forEach(b => {
      const k = b.dataset.k;
      b.addEventListener('pointerdown', e => { e.preventDefault(); keys[k] = true; b.classList.add('act'); if (k === 'KeyT') press('KeyT'); });
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, () => { keys[k] = false; b.classList.remove('act'); });
    });
  }

  // ---------- menu ----------
  const menu = $('menu');
  $('gear').onclick = (e) => { menu.style.display = menu.style.display === 'block' ? 'none' : 'block'; e.currentTarget.blur(); };
  $('tod').oninput = (e) => { weather.time = +e.target.value; };
  $('cycle').onchange = (e) => { weather.cycle = e.target.checked; };
  let autoWx = false, autoT = 0;
  $('autoWx').onchange = (e) => { autoWx = e.target.checked; autoT = 0; };
  $('quality').onchange = (e) => applyQuality(e.target.value);
  $('q0').onchange = (e) => applyQuality(e.target.value);
  $('vol').value = settings.vol;
  $('vol').oninput = (e) => { settings.vol = +e.target.value; audio.setVolume(settings.vol); saveSettings(); };
  $('raceBtn').onclick = (e) => { missions.startRace(G); menu.style.display = 'none'; e.currentTarget.blur(); };
  $('camBtn').onclick = (e) => { press('KeyC'); e.currentTarget.blur(); };
  $('resetBtn').onclick = (e) => { resetToRoad(); e.currentTarget.blur(); };

  // ---------- restore after a page update ----------
  await bootReady;
  if (boot && typeof boot.x === 'number') {
    veh.respawn({ x: boot.x, y: boot.y, z: boot.z }, boot.yaw || 0);
    if (PRESETS[boot.weather]) setWeather(boot.weather, true);
    if (typeof boot.time === 'number') weather.time = boot.time;
    score = boot.score || 0; missions.restore(boot.coins);
  }
  hot?.snapshot?.(() => ({
    x: veh.pos.x, y: veh.pos.y, z: veh.pos.z, yaw: veh.mode === 'car' ? veh.yaw : Math.atan2(veh.forward.x, veh.forward.z),
    weather: weather.key, time: weather.time, score, coins: missions.gotList(),
  }));

  // ---------- camera ----------
  const camOff = new THREE.Vector3(-12, 5, 0), look = new THREE.Vector3(), tmp = new THREE.Vector3();
  let fov = 65, startAng = 0;
  function updateCamera(dt) {
    if (window.skyshift?.freeCam) return;
    if (!playing) {
      startAng += dt * 0.12;
      camera.position.set(veh.pos.x + Math.cos(startAng) * 13, veh.pos.y + 4.2, veh.pos.z + Math.sin(startAng) * 13);
      camera.lookAt(veh.pos.x, veh.pos.y + 1, veh.pos.z);
      return;
    }
    const plane = veh.mode === 'plane', f = veh.forward;
    if (camMode === 1) {
      camera.position.copy(veh.root.localToWorld(tmp.set(0, 1.42, 0.25)));
      camera.up.set(0, 1, 0).applyQuaternion(veh.root.quaternion);
      camera.lookAt(veh.root.localToWorld(tmp.set(0, 1.3, 30)));
    } else {
      const dist = (camMode === 2 ? 24 : plane ? 15 : 8.5) * zoom, h = (camMode === 2 ? 8 : plane ? 4.2 : 2.9) * zoom;
      const back = plane ? f.clone() : tmp.set(f.x, 0, f.z).normalize().clone();
      back.applyAxisAngle(THREE.Object3D.DEFAULT_UP, orbitYaw);
      const want = back.multiplyScalar(-dist * Math.cos(orbitPitch * 0.7)); want.y += h + dist * Math.sin(orbitPitch);
      const k = plane ? 3.5 : 6;
      camOff.set(damp(camOff.x, want.x, k, dt), damp(camOff.y, want.y, k, dt), damp(camOff.z, want.z, k, dt));
      camera.position.copy(veh.pos).add(camOff);
      const gy = Math.max(T.heightAt(camera.position.x, camera.position.z), WATER) + 1.2;
      if (camera.position.y < gy) camera.position.y = gy;
      look.copy(veh.pos).addScaledVector(f, plane ? 10 : 3.5); look.y += plane ? 1.5 : 1.2;
      camera.up.set(0, 1, 0);
      if (plane && orbitYaw === 0) camera.up.lerp(tmp.set(0, 1, 0).applyQuaternion(veh.q), 0.25).normalize();
      camera.lookAt(look);
    }
    if ((dragT += dt) > 1.5 && !dragging) { orbitYaw = damp(orbitYaw, 0, 2, dt); orbitPitch = damp(orbitPitch, 0, 2, dt); if (Math.abs(orbitYaw) < 0.002) orbitYaw = 0; }
    const want = 64 + Math.min(veh.speedKmh || 0, 350) / 350 * 16 + (veh.boosting || veh.burner ? 7 : 0);
    fov = damp(fov, want, 3, dt);
    if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }
    if (shakeAmt > 0.001) {
      camera.position.x += (Math.random() - 0.5) * shakeAmt * 0.8; camera.position.y += (Math.random() - 0.5) * shakeAmt * 0.8;
      shakeAmt = damp(shakeAmt, 0, 5, dt);
    }
  }

  // ---------- HUD drawing ----------
  const mini = $('mini').getContext('2d'), speedo = $('speedo').getContext('2d');
  const clock = (t) => `${String(Math.floor(t)).padStart(2, '0')}:${String(Math.floor((t % 1) * 60)).padStart(2, '0')}`;
  function drawMini() {
    const S = 380, plane = veh.mode === 'plane', viewR = plane ? 900 : 420, k = mapImg.width / SIZE;
    const sx = (veh.pos.x + HALF - viewR) * k, sz = (veh.pos.z + HALF - viewR) * k, sw = viewR * 2 * k;
    mini.fillStyle = '#163a55'; mini.fillRect(0, 0, S, S);
    mini.drawImage(mapImg, sx, sz, sw, sw, 0, 0, S, S);
    const toS = (x, z) => [(x - veh.pos.x + viewR) / (viewR * 2) * S, (z - veh.pos.z + viewR) / (viewR * 2) * S];
    mini.fillStyle = '#ffd23f';
    for (const c of missions.coins) if (!c.got) { const [x, y] = toS(c.p.x, c.p.z); if (x > 0 && x < S && y > 0 && y < S) { mini.beginPath(); mini.arc(x, y, 5, 0, 7); mini.fill(); } }
    if (missions.race) {
      const r = missions.course[missions.race.i]; let [x, y] = toS(r.p.x, r.p.z);
      x = Math.max(10, Math.min(S - 10, x)); y = Math.max(10, Math.min(S - 10, y));
      mini.strokeStyle = '#ff5436'; mini.lineWidth = 5; mini.beginPath(); mini.arc(x, y, 10, 0, 7); mini.stroke();
    }
    const f = veh.forward, a = Math.atan2(f.z, f.x);
    mini.save(); mini.translate(S / 2, S / 2); mini.rotate(a);
    mini.fillStyle = plane ? '#2f8cff' : '#ff5436'; mini.strokeStyle = '#fff'; mini.lineWidth = 3;
    mini.beginPath(); mini.moveTo(16, 0); mini.lineTo(-11, -10); mini.lineTo(-6, 0); mini.lineTo(-11, 10); mini.closePath(); mini.fill(); mini.stroke();
    mini.restore();
    mini.fillStyle = 'rgba(255,255,255,.85)'; mini.font = '600 22px "Chakra Petch"'; mini.fillText('N', S / 2 - 7, 26);
  }
  function drawSpeedo() {
    const c = speedo, Wd = 420, cx = 210, cy = 210, R = 168, plane = veh.mode === 'plane';
    const max = plane ? 450 : 320, v = veh.speedKmh || 0, a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
    c.clearRect(0, 0, Wd, Wd);
    c.fillStyle = 'rgba(10,14,20,.62)'; c.beginPath(); c.arc(cx, cy, R + 30, 0, 7); c.fill();
    c.lineCap = 'round'; c.lineWidth = 16;
    c.strokeStyle = 'rgba(255,255,255,.12)'; c.beginPath(); c.arc(cx, cy, R, a0, a1); c.stroke();
    c.strokeStyle = plane ? '#2f8cff' : '#ff5436'; c.beginPath(); c.arc(cx, cy, R, a0, a0 + (a1 - a0) * Math.min(1, v / max)); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.75)'; c.font = '600 20px "Chakra Petch"'; c.textAlign = 'center'; c.textBaseline = 'middle';
    const stepV = plane ? 50 : 40;
    for (let s = 0; s <= max; s += stepV) { const a = a0 + (a1 - a0) * s / max; c.fillText(s, cx + Math.cos(a) * (R - 36), cy + Math.sin(a) * (R - 36)); }
    c.fillStyle = '#fff'; c.font = '700 76px "Chakra Petch"'; c.fillText(Math.round(v), cx, cy - 4);
    c.font = '500 22px Inter'; c.fillStyle = 'rgba(255,255,255,.7)'; c.fillText('km/h', cx, cy + 42);
    c.font = '600 24px "Chakra Petch"'; c.fillStyle = '#ffd23f';
    if (plane) c.fillText(`ALT ${Math.round(veh.alt || 0)} m · THR ${Math.round(veh.throttle * 100)}%`, cx, cy + 84);
    else {
      const sp = Math.abs(veh.vF || 0), gears = [11, 21, 32, 44, 58];
      let g = 1; for (const t of gears) if (sp > t) g++;
      c.fillText((veh.vF || 0) < -0.5 ? 'R' : `GEAR ${Math.min(g, 6)}`, cx, cy + 84);
    }
  }

  // ---------- play ----------
  const play = $('play');
  play.disabled = false; play.textContent = 'Play';
  await step('Ready — click Play', 100);
  play.onclick = () => {
    audio.init(); audio.setVolume(settings.vol);
    $('start').style.display = 'none'; $('hud').style.display = 'block';
    playing = true;
    G.toast('W A S D to drive', 'Press T to turn into a plane · G starts the ring race');
    setTimeout(() => { $('keys').style.display = 'none'; G.toast('Press I for controls'); }, 45000);
  };

  // ---------- main loop ----------
  const clk = new THREE.Clock();
  let hudT = 0, lampT = 0, sliderT = 0;
  const env = { grip: 1, wind: weather.wind, turb: 0, night: 0, fog: 0, snowy: false, dusty: false };
  function frame() {
    requestAnimationFrame(frame);
    const dt = paused ? 0 : Math.min(clk.getDelta(), 0.05);
    if (paused) clk.getDelta();
    const wx = weather.update(dt, camera, playing ? audio : null);
    const c = weather.cur;
    env.grip = c.grip; env.turb = c.storm * 1.6 + c.wind * 0.02; env.night = wx.night; env.fog = c.fog;
    env.snowy = weather.snowU.value > 0.3; env.dusty = c.sand > 0.3;
    const I = {
      up: !!(keys.KeyW || keys.ArrowUp), down: !!(keys.KeyS || keys.ArrowDown), left: !!(keys.KeyA || keys.ArrowLeft), right: !!(keys.KeyD || keys.ArrowRight),
      boost: !!(keys.ShiftLeft || keys.ShiftRight), brake: !!keys.Space, thrDown: !!keys.KeyZ, yawL: !!keys.KeyQ, yawR: !!keys.KeyE,
    };
    if (!playing) for (const k in I) I[k] = false;
    if (dt > 0) {
      const n = dt > 0.022 ? 2 : 1;
      for (let i = 0; i < n; i++) veh.update(dt / n, I, W, env, G);
      if (playing) missions.update(dt, veh, G, $('race'));
    }
    updateCamera(dt);

    // surfaces react to weather and night
    const wet = wx.wet;
    T.mats.road.roughness = lerp(0.85, 0.18, wet); T.mats.road.color.setScalar(lerp(1, 0.6, wet));
    T.mats.runway.roughness = lerp(0.85, 0.2, wet); T.mats.city.roughness = lerp(0.9, 0.35, wet);
    T.mats.terrain.roughness = lerp(0.95, 0.6, wet);
    city.wallMats.forEach(m => m.emissiveIntensity = wx.night * 0.75);
    city.lampMat.emissiveIntensity = wx.night * 5;
    T.update(dt, c.wind);
    if ((lampT += dt) > 0.3) {
      lampT = 0;
      const near = city.lamps.map(L => [L, (L.lx - camera.position.x) ** 2 + (L.lz - camera.position.z) ** 2]).sort((a, b) => a[1] - b[1]);
      lampLights.forEach((l, i) => { const L = near[i][0]; l.position.set(L.lx, L.y + 7.3, L.lz); });
    }
    lampLights.forEach(l => l.intensity = wx.night * 80);
    $('flash').style.opacity = wx.flash * 0.3;
    if (playing && autoWx && (autoT += dt) > 75) { autoT = 0; const opts = ORDER.filter(k => k !== weather.key); setWeather(opts[Math.random() * opts.length | 0]); }

    fx.update(dt);
    audio.engine({ e: veh.tt, speed: veh.mode === 'car' ? Math.abs(veh.vF || 0) : veh.speed, throttle: veh.throttle, accel: I.up, boost: veh.boosting || veh.burner, active: playing && veh.crashed <= 0 && !paused });

    if ((toastT -= dt) <= 0) toastEl.style.opacity = subEl.style.opacity = 0;
    if (playing && (hudT += dt) > 0.1) {
      hudT = 0;
      $('hScore').textContent = score.toLocaleString();
      $('hCoins').textContent = `${missions.collected} / ${missions.coins.length}`;
      $('hTime').textContent = clock(weather.time);
      const m = $('mode'); m.textContent = veh.mode === 'plane' ? 'PLANE' : veh.parachute ? 'CAR · CHUTE' : 'CAR'; m.className = 'hd' + (veh.mode === 'plane' ? ' plane' : '');
      $('nitroBar').style.height = (veh.nitro * 100) + '%';
      drawMini(); drawSpeedo();
      if ((sliderT += 0.1) > 0.5 && document.activeElement !== $('tod')) { sliderT = 0; $('tod').value = weather.time.toFixed(1); }
    }
    if (useBloom && composer) composer.render(); else renderer.render(scene, camera);
  }
  frame();
  window.skyshift = { veh, weather, missions, scene, camera, setWeather, press }; // handy for tinkering in the console
}

main().catch(err => {
  console.error(err);
  $('load').textContent = 'Could not start: ' + (err?.message || err) + ' — your browser may not support WebGL.';
});

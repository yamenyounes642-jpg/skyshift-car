// Procedural textures drawn on canvases — no image files needed.
import * as THREE from 'three';

// ---------- noise helpers ----------
function h2(x, y, s) {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n ^= n >>> 16;
  return (n >>> 0) / 4294967296;
}
// tileable value noise with integer period p
function vnoise(x, y, p, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % p) + p) % p, y0 = ((yi % p) + p) % p, x1 = (x0 + 1) % p, y1 = (y0 + 1) % p;
  const a = h2(x0, y0, s), b = h2(x1, y0, s), c = h2(x0, y1, s), d = h2(x1, y1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, p, oct = 5, s = 1) {
  let sum = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < oct; o++) {
    sum += vnoise(x, y, p, s + o * 17) * amp; norm += amp;
    x *= 2; y *= 2; p *= 2; amp *= 0.5;
  }
  return sum / norm;
}
export function rng(seed) { // mulberry32
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w, h = w) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
// fill a canvas pixel by pixel: fn(u, v) -> [r,g,b,a] in 0..1
function paint(c, fn) {
  const ctx = c.getContext('2d'), img = ctx.createImageData(c.width, c.height), d = img.data;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    const p = fn(x, y), i = (y * c.width + x) * 4;
    d[i] = p[0] * 255; d[i + 1] = p[1] * 255; d[i + 2] = p[2] * 255; d[i + 3] = (p[3] ?? 1) * 255;
  }
  ctx.putImageData(img, 0, 0);
  return ctx;
}
function toTex(c, repeat = [1, 1], color = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// normal map from a height function sampled on a w×h tileable grid
function normalMap(w, h, heightFn, strength = 2) {
  const H = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) H[y * w + x] = heightFn(x, y);
  const c = canvas(w, h);
  paint(c, (x, y) => {
    const l = H[y * w + (x - 1 + w) % w], r = H[y * w + (x + 1) % w];
    const u = H[((y - 1 + h) % h) * w + x], d = H[((y + 1) % h) * w + x];
    let nx = (l - r) * strength, ny = (u - d) * strength, nz = 1;
    const len = Math.hypot(nx, ny, nz); nx /= len; ny /= len; nz /= len;
    return [nx * 0.5 + 0.5, ny * 0.5 + 0.5, nz * 0.5 + 0.5, 1];
  });
  return toTex(c, [1, 1], false);
}

// ---------- surfaces ----------
export function asphalt() {
  const W = 256, H = 512;
  const grain = (x, y) => fbm(x / 16, y / 16, 16, 4, 3) * 0.6 + h2(x, y, 9) * 0.4;
  const c = canvas(W, H);
  const ctx = paint(c, (x, y) => {
    const g = 0.17 + grain(x, y) * 0.1;
    const lane = Math.abs(((x / W) * 2) % 1 - 0.5); // darker tyre tracks
    const k = g * (lane > 0.18 && lane < 0.32 ? 0.88 : 1);
    return [k, k, k * 1.03];
  });
  ctx.fillStyle = 'rgba(235,235,230,.92)';
  ctx.fillRect(W * 0.045, 0, 5, H); ctx.fillRect(W * 0.955 - 5, 0, 5, H);
  ctx.fillStyle = 'rgba(245,200,40,.9)';
  for (let y = 0; y < H; y += 128) ctx.fillRect(W / 2 - 3, y, 6, 70);
  const map = toTex(c);
  const nrm = normalMap(W, H, (x, y) => grain(x, y), 3);
  return { map, normalMap: nrm };
}

export function runway() {
  const W = 256, H = 512;
  const c = canvas(W, H);
  const ctx = paint(c, (x, y) => {
    const g = 0.2 + fbm(x / 16, y / 16, 16, 4, 5) * 0.08 + h2(x, y, 4) * 0.04;
    return [g, g, g];
  });
  ctx.fillStyle = 'rgba(240,240,240,.95)';
  ctx.fillRect(8, 0, 6, H); ctx.fillRect(W - 14, 0, 6, H);
  for (let y = 0; y < H; y += 256) ctx.fillRect(W / 2 - 4, y, 8, 150);
  return toTex(c);
}

export function concrete() {
  const S = 256;
  const c = canvas(S);
  paint(c, (x, y) => {
    let g = 0.52 + fbm(x / 32, y / 32, 8, 5, 21) * 0.18 + h2(x, y, 2) * 0.05;
    if (x % 64 < 2 || y % 64 < 2) g *= 0.72; // slab seams
    return [g, g * 0.99, g * 0.96];
  });
  return toTex(c);
}

// greyscale detail for terrain (multiplies vertex colours) + matching normal map
export function groundDetail() {
  const S = 256;
  const f = (x, y) => fbm(x / 32, y / 32, 8, 5, 41);
  const c = canvas(S);
  paint(c, (x, y) => {
    const g = 0.72 + f(x, y) * 0.28 + (h2(x, y, 7) - 0.5) * 0.12;
    return [g, g, g];
  });
  const map = toTex(c, [1, 1], false);
  const nrm = normalMap(S, S, (x, y) => f(x, y) + h2(x, y, 7) * 0.25, 4);
  return { map, normalMap: nrm };
}

export function facade(style, seed) {
  const S = 256, r = rng(seed);
  const base = [[0.18, 0.24, 0.3], [0.62, 0.6, 0.56], [0.48, 0.24, 0.18]][style];
  const c = canvas(S), e = canvas(S);
  const ctx = paint(c, (x, y) => {
    const n = 0.85 + fbm(x / 32, y / 32, 8, 4, seed) * 0.3;
    return [base[0] * n, base[1] * n, base[2] * n];
  });
  const ectx = e.getContext('2d');
  ectx.fillStyle = '#000'; ectx.fillRect(0, 0, S, S);
  const cols = 4, rows = 4, cw = S / cols, rh = S / rows;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const pad = style === 0 ? 3 : 12, x = i * cw + pad, y = j * rh + (style === 0 ? 3 : 10);
    const w = cw - pad * 2, h = rh - (style === 0 ? 6 : 22);
    const gr = ctx.createLinearGradient(x, y, x + w, y + h);
    gr.addColorStop(0, style === 0 ? '#5f88a8' : '#2c3d4d');
    gr.addColorStop(0.55, style === 0 ? '#1f3446' : '#141c24');
    gr.addColorStop(1, style === 0 ? '#3b5f7b' : '#22303c');
    ctx.fillStyle = gr; ctx.fillRect(x, y, w, h);
    if (r() < 0.45) { // lit window at night
      const warm = r() < 0.82;
      ectx.fillStyle = warm ? `rgb(255,${190 + r() * 40 | 0},${110 + r() * 60 | 0})` : 'rgb(200,225,255)';
      ectx.globalAlpha = 0.35 + r() * 0.5;
      ectx.fillRect(x, y, w, h);
      ectx.globalAlpha = 1;
    }
  }
  return { map: toTex(c), emissiveMap: toTex(e) };
}

export function roof() {
  const S = 128, c = canvas(S);
  paint(c, (x, y) => { const g = 0.28 + fbm(x / 16, y / 16, 8, 4, 77) * 0.12; return [g, g, g]; });
  return toTex(c);
}

export function water() {
  const S = 256;
  return normalMap(S, S, (x, y) => fbm(x / 32, y / 32, 8, 5, 91), 6);
}

export function clouds() {
  const S = 512, c = canvas(S);
  paint(c, (x, y) => {
    const n = fbm(x / 64, y / 64, 8, 6, 55);
    const a = Math.min(1, Math.max(0, (n - 0.47) / 0.22));
    const shade = 0.82 + n * 0.18;
    return [shade, shade, shade, a * a * (3 - 2 * a)];
  });
  return toTex(c);
}

export function dot() {
  const c = canvas(64), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function stripes() { // runway threshold "piano keys"
  const c = canvas(256, 64), ctx = c.getContext('2d');
  ctx.fillStyle = '#333'; ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#eee';
  for (let i = 0; i < 8; i++) ctx.fillRect(10 + i * 30, 4, 18, 56);
  return toTex(c);
}

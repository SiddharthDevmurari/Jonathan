// Jonathan product video: one deterministic canvas animation (draw(t) depends only on t), plus a
// generated soundtrack (WebAudio, original, no samples). render.js records it to MP4 or saves stills.
// Palette is Jonathan's own: warm black, green = go/done, yellow = careful, red = danger, orange = the pointer.
"use strict";

const W = 1920, H = 1080, DURATION = 80;
const C = {
  bg: "#0b0c09", page: "#151612", surf: "#1d1f18", surf2: "#232519", surf3: "#2a2c25", line: "rgba(255,255,255,0.09)",
  ink: "#f4f3ea", ink2: "#b9bbad", ink3: "#8a8d7e", green: "#3ccf5e", yellow: "#f2c418", red: "#ef5444", orange: "#fa7412",
  pencil: "#26261f", paper: "#f5f5f0",
};
const SERIF = 'Georgia, "Times New Roman", serif', SANS = '"Segoe UI", system-ui, sans-serif', HAND = '"Segoe Print", "Comic Sans MS", cursive', MONO = 'Consolas, "Cascadia Mono", monospace';

const cv = document.getElementById("c");
let ctx = cv.getContext("2d"); // swapped while drawing into an offscreen layer (see withReveal)

// ------------------------------------------------------------------ math helpers
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const seg = (t, a, b) => clamp((t - a) / (b - a));
const eOut = (k) => 1 - Math.pow(1 - k, 3);
const eIn = (k) => k * k * k;
const eIO = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const eBack = (k) => { const c1 = 1.7, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); };
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
// visibility envelope: fades in over fi seconds after a, out over fo seconds before b
const env = (t, a, b, fi = 0.4, fo = 0.4) => Math.min(seg(t, a, a + fi), 1 - seg(t, b - fo, b));
const typed = (s, t, a, cps = 22) => s.slice(0, Math.max(0, Math.floor((t - a) * cps)));
const bez = (p0, p1, p2, p3, k) => { const u = 1 - k; return [u*u*u*p0[0] + 3*u*u*k*p1[0] + 3*u*k*k*p2[0] + k*k*k*p3[0], u*u*u*p0[1] + 3*u*u*k*p1[1] + 3*u*k*k*p2[1] + k*k*k*p3[1]]; };

function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function text(s, x, y, font, color, align = "left", base = "alphabetic") { ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = base; ctx.fillText(s, x, y); }
function alpha(a, fn) { if (a <= 0) return; ctx.save(); ctx.globalAlpha *= clamp(a); fn(); ctx.restore(); }

// ------------------------------------------------------------------ assets
const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("missing " + src)); i.src = src; });
const A = {};
const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

// Measured on the 2688x1512 sketch (see the session notes): doodles, eyes, head, laptop screen, phone screen.
const SK = { w: 2688, h: 1512 };
const DOODLES = {
  rocket: { box: [1795, 182, 335, 300] },
  gear: { box: [2045, 438, 172, 172] },
  bubble: { box: [1858, 622, 245, 205] },
  spark1: { box: [1722, 168, 80, 80] },
  spark2: { box: [1736, 636, 60, 62] },
  spark3: { box: [938, 158, 80, 78] },
  icon: { box: [758, 212, 190, 204] },
};
const HEAD = { box: [960, 40, 780, 900], cx: 390, cy: 430, rx: 372, ry: 442, pivot: [1390, 905] };
const EYES = [{ x: 1258, y: 531, rx: 56, ry: 27 }, { x: 1471, y: 494, rx: 53, ry: 26 }];
const LAPTOP = { x: 240, y: 935, w: 300, h: 220 };
const PHONE_LOGO = { x: 805, y: 760, r: 78 }; // over the rocket on the phone screen

async function prepare() {
  const [img, logo, appHome, appPeople] = await Promise.all([load("../my_cartoon_image.png"), load("assets/logo.png"), load("assets/app-home.png"), load("assets/app-people.png")]);
  Object.assign(A, { img, logo, appHome, appPeople });
  await document.fonts.load('40px "Segoe Print"').catch(() => {});

  // paper patch: an empty corner of the drawing, tiled, used to erase things we animate separately
  const src = canvas(SK.w, SK.h), s = src.getContext("2d"); s.drawImage(img, 0, 0);
  const paperTile = canvas(400, 160); paperTile.getContext("2d").drawImage(img, 2250, 40, 400, 160, 0, 0, 400, 160);
  const base = canvas(SK.w, SK.h), b = base.getContext("2d"); b.drawImage(img, 0, 0);
  const erase = (x, y, w, h, f = 18) => {
    const p = canvas(w, h), g = p.getContext("2d");
    g.fillStyle = g.createPattern(paperTile, "repeat"); g.fillRect(0, 0, w, h);
    const m = canvas(w, h), mg = m.getContext("2d"); mg.filter = `blur(${f / 2}px)`; mg.fillStyle = "#000"; mg.fillRect(f, f, w - 2 * f, h - 2 * f);
    g.globalCompositeOperation = "destination-in"; g.drawImage(m, 0, 0); b.drawImage(p, x, y);
  };
  erase(2596, 1398, 92, 114, 10); // image-generator watermark in the corner
  for (const [k, d] of Object.entries(DOODLES)) {
    const [x, y, w, h] = d.box;
    // ink sprite: alpha from darkness, so it sits cleanly on the paper wherever it moves
    const c = canvas(w, h), g = c.getContext("2d"); g.drawImage(img, x, y, w, h, 0, 0, w, h);
    const id = g.getImageData(0, 0, w, h), px = id.data, P = 245;
    for (let i = 0; i < px.length; i += 4) {
      const L = 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2];
      const a = clamp((P - L) / (P - 32));
      px[i] = px[i + 1] = 32; px[i + 2] = 30; px[i + 3] = Math.round(a * 255);
    }
    g.putImageData(id, 0, 0); d.sprite = c; d.cx = x + w / 2; d.cy = y + h / 2;
    erase(x - 8, y - 8, w + 16, h + 16, 14);
  }
  A.base = base;

  // head layer: the face and hair with a soft elliptical edge, rotated a little around the neck
  const [hx, hy, hw, hh] = HEAD.box;
  const head = canvas(hw, hh), hg = head.getContext("2d"); hg.drawImage(img, hx, hy, hw, hh, 0, 0, hw, hh);
  const hm = canvas(hw, hh), hmg = hm.getContext("2d"); hmg.filter = "blur(22px)"; hmg.fillStyle = "#000";
  hmg.beginPath(); hmg.ellipse(HEAD.cx, HEAD.cy, HEAD.rx - 30, HEAD.ry - 30, 0, 0, Math.PI * 2); hmg.fill();
  hg.globalCompositeOperation = "destination-in"; hg.drawImage(hm, 0, 0); A.head = head;

  // skin tone just under each eye, for the eyelids
  const sample = (x, y) => { const d = s.getImageData(x - 6, y - 4, 12, 8).data; let r = 0, g = 0, bb = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; bb += d[i + 2]; } const n = d.length / 4; return `rgb(${r / n | 0},${g / n | 0},${bb / n | 0})`; };
  EYES[0].skin = sample(1262, 486); EYES[1].skin = sample(1474, 452);
}

// ------------------------------------------------------------------ the pencil world (Siddharth)
const SCALE = W / SK.w;
function sketchCam(zoom, cx, cy) { const k = SCALE * zoom; ctx.setTransform(k, 0, 0, k, W / 2 - cx * k, H / 2 - cy * k); return k; }

const BLINKS = [7.4, 10.6, 13.3, 15.0, 73.9, 76.4, 78.6];
function blinkAmount(t) { for (const b of BLINKS) { const k = (t - b) / 0.17; if (k > 0 && k < 1) return Math.sin(k * Math.PI); } return 0; }

function drawDoodle(d, dx, dy, rot, sc, a = 1) {
  ctx.save(); ctx.globalAlpha *= a; ctx.translate(d.cx + dx, d.cy + dy); ctx.rotate(rot); ctx.scale(sc, sc);
  ctx.drawImage(d.sprite, -d.sprite.width / 2, -d.sprite.height / 2); ctx.restore();
}

function drawSketch(t, cam, o = {}) {
  ctx.save();
  sketchCam(cam.zoom, cam.cx, cam.cy);
  ctx.drawImage(A.base, 0, 0);
  const D = DOODLES;
  // doodles: each moves the way the drawing suggests (the gear turns, the rocket hovers, sparkles twinkle)
  const launch = o.launch ? eIn(seg(t, o.launch, o.launch + 1.6)) : 0;
  drawDoodle(D.rocket, Math.sin(t * 1.1) * 7 + launch * 900, Math.cos(t * 1.45) * 9 - launch * 700, Math.sin(t * 0.9) * 0.03 - launch * 0.15, 1);
  if (launch > 0) for (let i = 0; i < 6; i++) { const k = clamp(launch * 1.3 - i * 0.08); alpha((1 - k) * 0.5 * (k > 0), () => { ctx.fillStyle = C.pencil; ctx.beginPath(); ctx.arc(D.rocket.cx - 120 + launch * 600 - i * 40, D.rocket.cy + 100 - launch * 460 + i * 30, 10 + i * 4, 0, 7); ctx.fill(); }); }
  drawDoodle(D.gear, 0, 0, t * 0.7, 1);
  drawDoodle(D.bubble, 0, Math.sin(t * 1.7) * 4, Math.sin(t * 1.3) * 0.035, 1 + Math.sin(t * 2.1) * 0.025);
  drawDoodle(D.spark1, 0, 0, Math.sin(t * 1.2) * 0.2, 0.78 + 0.28 * Math.abs(Math.sin(t * 1.9)));
  drawDoodle(D.spark2, 0, 0, 0, 0.75 + 0.3 * Math.abs(Math.sin(t * 2.3 + 1)));
  drawDoodle(D.spark3, 0, 0, Math.sin(t) * 0.25, 0.8 + 0.25 * Math.abs(Math.sin(t * 1.6 + 2)));
  drawDoodle(D.icon, 0, Math.sin(t * 1.2) * 8, Math.sin(t * 0.8) * 0.04, 1);

  // head: a slow sway plus a nod whenever a new line starts
  let nod = 0; for (const n of o.nods || []) { const k = t - n; if (k > 0 && k < 1.2) nod += Math.sin(k * 7) * Math.exp(-k * 3.2); }
  const ang = Math.sin(t * 1.25) * 0.012 + Math.sin(t * 0.53) * 0.008 + nod * 0.02;
  const dy = Math.sin(t * 2.5) * 2 + nod * 5;
  const [px, py] = HEAD.pivot, [hx, hy] = HEAD.box;
  ctx.save(); ctx.translate(px, py + dy); ctx.rotate(ang); ctx.translate(-px, -py);
  ctx.drawImage(A.head, hx, hy);
  const bl = blinkAmount(t);
  if (bl > 0.02) for (const e of EYES) {
    ctx.save(); ctx.beginPath(); ctx.ellipse(e.x, e.y, e.rx, e.ry, 0, 0, 7); ctx.clip();
    const yl = e.y - e.ry + 2 * e.ry * bl;
    ctx.fillStyle = e.skin; ctx.fillRect(e.x - e.rx, e.y - e.ry - 2, e.rx * 2, yl - (e.y - e.ry) + 2);
    ctx.restore();
    ctx.strokeStyle = "#2b2a26"; ctx.lineWidth = 5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(e.x - e.rx * 0.95, yl - 2); ctx.quadraticCurveTo(e.x, yl + 9 * bl, e.x + e.rx * 0.95, yl - 4); ctx.stroke();
  }
  ctx.restore();

  // the phone shows Jonathan in the outro
  if (o.phoneLogo) { const k = eBack(seg(t, o.phoneLogo, o.phoneLogo + 0.5)); if (k > 0) {
    ctx.save(); ctx.fillStyle = "#f1f1ec"; ctx.beginPath(); ctx.ellipse(PHONE_LOGO.x, PHONE_LOGO.y, 96, 118, -0.06, 0, 7); ctx.fill();
    const r = PHONE_LOGO.r * k; ctx.translate(PHONE_LOGO.x, PHONE_LOGO.y); ctx.rotate(-0.06); ctx.drawImage(A.logo, -r, -r, r * 2, r * 2); ctx.restore(); } }
  ctx.restore();
}

// a hand-drawn speech bubble with wobbly edges and a tail toward (tx, ty)
function speech(t, a, b, lines, x, y, w, h, tx, ty) {
  if (t < a || t > b) return;
  const pop = eBack(seg(t, a, a + 0.32)), out = 1 - eIn(seg(t, b - 0.22, b));
  const sc = pop * out; if (sc <= 0.01) return;
  ctx.save(); ctx.translate(x + w / 2, y + h / 2); ctx.scale(sc, sc); ctx.translate(-(x + w / 2), -(y + h / 2));
  const wob = (i, s) => (hash(i * 3.7 + s) - 0.5) * 6;
  const path = () => {
    ctx.beginPath(); const n = 36;
    for (let i = 0; i <= n; i++) {
      const ang = (i / n) * Math.PI * 2, px = x + w / 2 + Math.cos(ang) * (w / 2 + wob(i, 1)), py = y + h / 2 + Math.sin(ang) * (h / 2 + wob(i, 2));
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
  };
  ctx.fillStyle = "#fffefa"; ctx.strokeStyle = C.pencil; ctx.lineWidth = 5; ctx.lineJoin = "round";
  // tail
  const bx = x + w * 0.72, by = y + h * 0.8;
  ctx.beginPath(); ctx.moveTo(bx - 34, by - 10); ctx.quadraticCurveTo(bx + 10, by + 30, tx, ty); ctx.quadraticCurveTo(bx + 20, by + 10, bx + 30, by - 20); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.18)"; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8; path(); ctx.fill(); ctx.restore();
  path(); ctx.stroke(); ctx.fillStyle = "#fffefa"; ctx.fillRect(bx - 28, by - 26, 52, 22);
  // words, typed in
  const total = lines.join(" ").length, shown = Math.floor((t - a - 0.15) * 26); let used = 0;
  lines.forEach((ln, i) => {
    const vis = ln.slice(0, clamp(shown - used, 0, ln.length)); used += ln.length + 1;
    text(vis, x + w / 2, y + h / 2 + (i - (lines.length - 1) / 2) * 56 + 14, `${lines.length > 1 ? 40 : 46}px ${HAND}`, C.pencil, "center");
  });
  ctx.restore();
  return total;
}

// pencil-scribble reveal: thick zigzag strokes uncover what is drawn
const scribble = canvas(W, H), sg = scribble.getContext("2d");
function revealMask(k) {
  sg.setTransform(1, 0, 0, 1, 0, 0); sg.clearRect(0, 0, W, H); if (k <= 0) return scribble;
  if (k >= 1) { sg.fillStyle = "#000"; sg.fillRect(0, 0, W, H); return scribble; }
  const rows = 7, pts = [];
  for (let r = 0; r <= rows; r++) { const y = -60 + r * (H + 120) / rows; const L = r % 2 === 0; pts.push([L ? -120 : W + 120, y + hash(r) * 40], [L ? W + 120 : -120, y + 80 + hash(r + 9) * 40]); }
  let total = 0; const lens = []; for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); lens.push(l); total += l; }
  let left = total * k; sg.strokeStyle = "#000"; sg.lineWidth = 260; sg.lineCap = "round"; sg.lineJoin = "round"; sg.beginPath(); sg.moveTo(...pts[0]);
  for (let i = 1; i < pts.length && left > 0; i++) { const l = lens[i - 1], f = Math.min(1, left / l); sg.lineTo(lerp(pts[i - 1][0], pts[i][0], f), lerp(pts[i - 1][1], pts[i][1], f)); left -= l; }
  sg.stroke(); return scribble;
}
const layer = canvas(W, H), lg = layer.getContext("2d");
function withReveal(k, drawFn) {
  if (k >= 1) return drawFn(ctx);
  if (k <= 0) return;
  const saved = ctx; lg.setTransform(1, 0, 0, 1, 0, 0); lg.clearRect(0, 0, W, H);
  // draw into the layer by swapping the global context temporarily
  swapCtx(lg); drawFn(lg); swapCtx(saved);
  lg.setTransform(1, 0, 0, 1, 0, 0); lg.globalCompositeOperation = "destination-in"; lg.drawImage(revealMask(k), 0, 0); lg.globalCompositeOperation = "source-over";
  ctx.drawImage(layer, 0, 0);
}
function swapCtx(c) { ctx = c; }

// ------------------------------------------------------------------ the Jonathan desktop (demo world)
function pointer(x, y, s = 2.2, press = 0, a = 1) {
  alpha(a, () => {
    ctx.save(); ctx.translate(x, y); ctx.scale(s * (1 - press * 0.15), s * (1 - press * 0.15)); ctx.translate(-2, -2);
    const p = new Path2D("M2 2 L2 21.6 L7 16.9 L10.6 24.7 L14.1 23.2 L10.5 15.5 L17.3 15.5 Z");
    const g = ctx.createLinearGradient(0, 0, 18, 24); g.addColorStop(0, "#ffa04a"); g.addColorStop(1, C.orange);
    ctx.shadowColor = "rgba(250,116,18,0.45)"; ctx.shadowBlur = 14; ctx.fillStyle = g; ctx.fill(p);
    ctx.shadowBlur = 0; ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.6; ctx.lineJoin = "round"; ctx.stroke(p); ctx.restore();
  });
}
function userCursor(x, y, press = 0) {
  ctx.save(); ctx.translate(x, y); ctx.scale(1.9 * (1 - press * 0.12), 1.9 * (1 - press * 0.12));
  const p = new Path2D("M0 0 L0 17 L4.2 13 L7.2 19.6 L10 18.4 L7.1 12 L12.4 12 Z");
  ctx.fillStyle = "#fff"; ctx.fill(p); ctx.strokeStyle = "#111"; ctx.lineWidth = 1.2; ctx.stroke(p); ctx.restore();
}
function ripple(x, y, t, at, color = C.orange) {
  const k = seg(t, at, at + 0.55); if (k <= 0 || k >= 1) return;
  alpha(1 - k, () => { ctx.strokeStyle = color; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(x, y, 12 + k * 46, 0, 7); ctx.stroke(); });
}
// pointer path through keyframes [[t, x, y, clickAt?], ...]
function pathAt(keys, t) {
  if (t <= keys[0][0]) return [keys[0][1], keys[0][2]];
  for (let i = 1; i < keys.length; i++) {
    const [t1, x1, y1] = keys[i], [t0, x0, y0] = keys[i - 1];
    if (t <= t1) { const k = eIO(seg(t, t0, t1)); const mx = (x0 + x1) / 2, my = Math.min(y0, y1) - Math.abs(x1 - x0) * 0.12; return bez([x0, y0], [lerp(x0, mx, 0.6), lerp(y0, my, 0.6)], [lerp(x1, mx, 0.6), lerp(y1, my, 0.6)], [x1, y1], k); }
  }
  const l = keys[keys.length - 1]; return [l[1], l[2]];
}
function pressAt(clicks, t) { let p = 0; for (const c of clicks) { const k = (t - c) / 0.18; if (k > 0 && k < 1) p = Math.max(p, Math.sin(k * Math.PI)); } return p; }

function wallpaper(t) {
  const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, "#14160f"); g.addColorStop(1, "#0d0e0a"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // two soft lights in the brand colours, drifting slowly
  const glow = (x, y, r, c) => { const rg = ctx.createRadialGradient(x, y, 0, x, y, r); rg.addColorStop(0, c); rg.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H); };
  glow(1500 + Math.sin(t * 0.2) * 80, 260, 760, "rgba(60,207,94,0.075)");
  glow(300 + Math.cos(t * 0.17) * 60, 900, 700, "rgba(250,116,18,0.06)");
}
function taskbar(t, active) {
  ctx.fillStyle = "rgba(22,23,18,0.94)"; ctx.fillRect(0, H - 66, W, 66); ctx.fillStyle = C.line; ctx.fillRect(0, H - 66, W, 1);
  const icons = ["start", "search", "files", "notes", "chat", "mail", "music"], x0 = W / 2 - (icons.length * 58) / 2;
  icons.forEach((k, i) => {
    const x = x0 + i * 58 + 29, y = H - 33;
    if (active === k) { ctx.fillStyle = "rgba(255,255,255,0.08)"; rr(x - 24, y - 24, 48, 48, 8); ctx.fill(); ctx.fillStyle = C.ink2; rr(x - 8, H - 8, 16, 3, 2); ctx.fill(); }
    ctx.save(); ctx.translate(x, y); appIcon(k, 30); ctx.restore();
  });
  text("10:24 AM", W - 40, H - 38, `500 17px ${SANS}`, C.ink2, "right"); text("Monday", W - 40, H - 16, `16px ${SANS}`, C.ink3, "right");
}
// simple, generic app glyphs (no real logos)
function appIcon(k, s) {
  const h = s / 2; ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.lineJoin = "round";
  if (k === "start") { ctx.fillStyle = C.ink2; for (const [a, b] of [[-1, -1], [0.1, -1], [-1, 0.1], [0.1, 0.1]]) ctx.fillRect(a * h * 0.9, b * h * 0.9, h * 0.8, h * 0.8); }
  else if (k === "search") { ctx.strokeStyle = C.ink2; ctx.beginPath(); ctx.arc(-2, -2, h * 0.5, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.moveTo(5, 5); ctx.lineTo(h * 0.75, h * 0.75); ctx.stroke(); }
  else if (k === "files") { ctx.fillStyle = "#e9b949"; rr(-h, -h * 0.6, s, s * 0.8, 3); ctx.fill(); }
  else if (k === "notes") { ctx.fillStyle = "#cfd8e3"; rr(-h * 0.75, -h, s * 0.75, s, 3); ctx.fill(); ctx.strokeStyle = "#5b6b7c"; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(-h * 0.45, -h * 0.4 + i * 6); ctx.lineTo(h * 0.35, -h * 0.4 + i * 6); ctx.stroke(); } }
  else if (k === "chat") { ctx.fillStyle = C.green; ctx.beginPath(); ctx.arc(0, -1, h * 0.85, 0, 7); ctx.fill(); ctx.beginPath(); ctx.moveTo(-h * 0.7, h * 0.4); ctx.lineTo(-h * 0.9, h); ctx.lineTo(-h * 0.2, h * 0.75); ctx.fill(); }
  else if (k === "mail") { ctx.fillStyle = "#d9534f"; rr(-h, -h * 0.7, s, s * 0.75, 3); ctx.fill(); ctx.strokeStyle = "#fff"; ctx.beginPath(); ctx.moveTo(-h + 2, -h * 0.6); ctx.lineTo(0, 2); ctx.lineTo(h - 2, -h * 0.6); ctx.stroke(); }
  else if (k === "music") { ctx.fillStyle = "#1f7a3c"; ctx.beginPath(); ctx.arc(0, 0, h, 0, 7); ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.4; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(0, h * 0.9, h * (0.95 - i * 0.22), Math.PI * 1.25, Math.PI * 1.75); ctx.stroke(); } }
}
function windowFrame(x, y, w, h, title, k = 1) {
  const sc = lerp(0.94, 1, eOut(k));
  ctx.save(); ctx.globalAlpha *= eOut(k); ctx.translate(x + w / 2, y + h / 2); ctx.scale(sc, sc); ctx.translate(-(x + w / 2), -(y + h / 2));
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.5)"; ctx.shadowBlur = 50; ctx.shadowOffsetY = 18; ctx.fillStyle = "#1c1d19"; rr(x, y, w, h, 12); ctx.fill(); ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,0.1)"; ctx.lineWidth = 1; rr(x + 0.5, y + 0.5, w - 1, h - 1, 12); ctx.stroke();
  text(title, x + 20, y + 30, `15px ${SANS}`, C.ink2);
  ctx.strokeStyle = C.ink3; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(x + w - 136, y + 24); ctx.lineTo(x + w - 124, y + 24); ctx.stroke();
  ctx.strokeRect(x + w - 86, y + 18, 11, 11);
  ctx.beginPath(); ctx.moveTo(x + w - 40, y + 18); ctx.lineTo(x + w - 29, y + 29); ctx.moveTo(x + w - 29, y + 18); ctx.lineTo(x + w - 40, y + 29); ctx.stroke();
  return () => ctx.restore();
}

// the ask bar, like Jonathan's real one: logo orb, the request, mic; it grows a status line while working
function askBar(t, a, req, typeAt, statusAt, doneAt, doneText) {
  const k = env(t, a.start, a.end, 0.35, 0.35); if (k <= 0) return;
  const w = 860, x = W / 2 - w / 2, y = 34 - (1 - eOut(k)) * 30;
  const grow = eOut(seg(t, statusAt, statusAt + 0.3)), hgt = 66 + grow * 44;
  alpha(k, () => {
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.45)"; ctx.shadowBlur = 40; ctx.shadowOffsetY = 12; ctx.fillStyle = "rgba(18,19,15,0.96)"; rr(x, y, w, hgt, 33); ctx.fill(); ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.1)"; ctx.lineWidth = 1; rr(x + 0.5, y + 0.5, w - 1, hgt - 1, 33); ctx.stroke();
    ctx.drawImage(A.logo, x + 18, y + 15, 36, 36);
    const s = typed(req, t, typeAt, 24);
    if (!s && t < typeAt + 0.1) text("Ask Jonathan…", x + 70, y + 42, `24px ${SANS}`, C.ink3);
    else text(s, x + 70, y + 42, `24px ${SANS}`, C.ink);
    if (s.length < req.length && Math.floor(t * 2.4) % 2 === 0) { ctx.font = `24px ${SANS}`; ctx.fillStyle = C.green; ctx.fillRect(x + 72 + ctx.measureText(s).width, y + 22, 2, 28); }
    ctx.fillStyle = C.surf3; ctx.beginPath(); ctx.arc(x + w - 36, y + 33, 20, 0, 7); ctx.fill(); micGlyph(x + w - 36, y + 33, C.ink);
    if (grow > 0) alpha(grow, () => {
      const done = t >= doneAt, col = done ? C.green : C.green;
      const pulse = done ? 1 : 0.55 + 0.45 * Math.abs(Math.sin(t * 4));
      alpha(pulse, () => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x + 76, y + 87, 5, 0, 7); ctx.fill(); });
      text(done ? doneText : "Working on it…", x + 94, y + 93, `19px ${SANS}`, done ? C.ink : C.ink2);
    });
  });
}
function micGlyph(x, y, c) { ctx.strokeStyle = c; ctx.lineWidth = 2.2; ctx.lineCap = "round"; rr(x - 5, y - 11, 10, 15, 5); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y - 1, 9, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x, y + 8); ctx.lineTo(x, y + 12); ctx.stroke(); }

// steps panel (bottom-right), like the real one: numbered circles that turn into green ticks
function stepsPanel(t, start, end, title, steps) {
  const k = env(t, start, end, 0.35, 0.35); if (k <= 0) return;
  const w = 450, rowH = 40, h = 74 + steps.length * rowH, x = W - w - 40, y = H - 66 - h - 30 + (1 - eOut(k)) * 24;
  alpha(k, () => {
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.45)"; ctx.shadowBlur = 36; ctx.shadowOffsetY = 10; ctx.fillStyle = "rgba(20,21,16,0.97)"; rr(x, y, w, h, 16); ctx.fill(); ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.1)"; rr(x + 0.5, y + 0.5, w - 1, h - 1, 16); ctx.stroke();
    text(title, x + 22, y + 38, `600 18px ${SANS}`, C.ink);
    steps.forEach(([label, at], i) => {
      const yy = y + 76 + i * rowH, done = t >= at, show = seg(t, start + 0.15 + i * 0.12, start + 0.45 + i * 0.12);
      alpha(show, () => {
        if (done) { const pop = eBack(seg(t, at, at + 0.3)); ctx.fillStyle = C.green; ctx.beginPath(); ctx.arc(x + 34, yy - 6, 12 * pop, 0, 7); ctx.fill(); ctx.strokeStyle = "#06130a"; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(x + 28, yy - 6); ctx.lineTo(x + 33, yy - 1); ctx.lineTo(x + 41, yy - 11); ctx.stroke(); }
        else { ctx.strokeStyle = "rgba(255,255,255,0.22)"; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(x + 34, yy - 6, 12, 0, 7); ctx.stroke(); text(String(i + 1), x + 34, yy - 1, `13px ${SANS}`, C.ink3, "center"); }
        text(label, x + 58, yy, `18px ${SANS}`, done ? C.ink : C.ink3);
      });
    });
  });
}
// big caption on the left: what this demo shows
function caption(t, a, b, big, small) {
  const k = env(t, a, b, 0.5, 0.4); if (k <= 0) return;
  alpha(k, () => {
    const dy = (1 - eOut(seg(t, a, a + 0.6))) * 26;
    text(big, 90, 470 + dy, `58px ${SERIF}`, C.ink);
    alpha(seg(t, a + 0.25, a + 0.8), () => { const lines = small.split("\n"); lines.forEach((l, i) => text(l, 92, 530 + dy + i * 40, `29px ${SANS}`, C.ink2)); });
  });
}
function demoLabel(a) { alpha(a, () => text("Animated demo", 40, H - 92, `16px ${SANS}`, C.ink3)); }

// --- demo 1: Notepad
function demoNotepad(t) {
  const T0 = 24.5, T1 = 32.2; if (t < T0 || t > T1) return;
  const fade = 1 - seg(t, T1 - 0.45, T1);
  alpha(fade, () => {
    caption(t, T0 + 0.1, T1, "Opens any app", "and types what you ask.");
    const open = seg(t, 27.6, 28.0);
    if (open > 0) {
      const x = 640, y = 190, w = 1040, h = 620, close = windowFrame(x, y, w, h, "Untitled - Notepad", open);
      text("File     Edit     View", x + 22, y + 74, `17px ${SANS}`, C.ink2); ctx.fillStyle = C.line; ctx.fillRect(x, y + 92, w, 1);
      const body = "To-do, Monday\n1. Finish the Jonathan video\n2. Reply to Rahul\n3. Gym at 7 pm", s = typed(body, t, 28.55, 30);
      const lines = s.split("\n"); lines.forEach((l, i) => text(l, x + 34, y + 150 + i * 46, `30px ${MONO}`, C.ink));
      if (Math.floor(t * 2.2) % 2 === 0 && t > 28.3) { ctx.font = `30px ${MONO}`; const l = lines[lines.length - 1]; ctx.fillStyle = C.ink; ctx.fillRect(x + 36 + ctx.measureText(l).width, y + 124 + (lines.length - 1) * 46, 2, 34); }
      close();
    }
    const keys = [[26.8, 980, 120], [27.35, 873, 1047], [28.0, 873, 1047], [28.45, 760, 360], [31.6, 1120, 640]];
    if (t > 26.8) { const [px, py] = pathAt(keys, t); ripple(873, 1047, t, 27.35); ripple(760, 360, t, 28.45); pointer(px, py, 2.2, pressAt([27.35, 28.45], t), env(t, 26.8, 31.9, 0.25, 0.3)); }
  });
}
// --- demo 2: chat (Hinglish request, check before sending)
function demoChat(t) {
  const T0 = 32.2, T1 = 43.0; if (t < T0 || t > T1) return;
  const fade = 1 - seg(t, T1 - 0.45, T1);
  alpha(fade, () => {
    caption(t, T0 + 0.1, T1, "Understands Hinglish", "and checks with you\nbefore it sends.");
    const open = seg(t, 34.6, 35.0);
    if (open > 0) {
      const x = 740, y = 170, w = 1000, h = 660, close = windowFrame(x, y, w, h, "WhatsApp", open);
      const lw = 380; ctx.fillStyle = "#171814"; ctx.fillRect(x + 1, y + 50, lw, h - 51); ctx.fillStyle = C.line; ctx.fillRect(x + lw, y + 50, 1, h - 50);
      ctx.fillStyle = C.surf3; rr(x + 18, y + 64, lw - 36, 44, 10); ctx.fill();
      const q = typed("Rahul", t, 35.45, 10); text(q || "Search", x + 44, y + 93, `19px ${SANS}`, q ? C.ink : C.ink3);
      const all = [["Rahul Sharma", "Kal milte hain?", "#7fd1b9"], ["Mummy", "Khana kha liya?", "#f2c418"], ["College group", "Assignment kab hai?", "#c9a7ff"], ["Aarav Mehta", "Sent a photo", "#8ab4ff"], ["Priya", "Thanks!", "#ff8fa3"]];
      const list = q.length >= 3 ? all.slice(0, 1) : all;
      list.forEach(([n, m, c], i) => {
        const yy = y + 130 + i * 78, sel = t > 36.45 && i === 0;
        if (sel) { ctx.fillStyle = "rgba(255,255,255,0.07)"; ctx.fillRect(x + 1, yy - 6, lw - 1, 74); }
        ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x + 46, yy + 30, 24, 0, 7); ctx.fill();
        text(n.split(" ").map((p) => p[0]).join("").slice(0, 2), x + 46, yy + 37, `600 17px ${SANS}`, "#111", "center");
        text(n, x + 84, yy + 24, `600 19px ${SANS}`, C.ink); text(m, x + 84, yy + 50, `17px ${SANS}`, C.ink3);
      });
      const cx = x + lw + 1, cw = w - lw - 1;
      if (t > 36.5) {
        ctx.fillStyle = "#15160f"; ctx.fillRect(cx, y + 50, cw - 1, h - 51);
        ctx.fillStyle = "#1c1d17"; ctx.fillRect(cx, y + 50, cw - 1, 66); ctx.fillStyle = "#7fd1b9"; ctx.beginPath(); ctx.arc(cx + 40, y + 83, 20, 0, 7); ctx.fill();
        text("RS", cx + 40, y + 89, `600 15px ${SANS}`, "#111", "center"); text("Rahul Sharma", cx + 74, y + 90, `600 20px ${SANS}`, C.ink);
        const bub = (s, right, yy, ticks) => { ctx.font = `20px ${SANS}`; const bw = ctx.measureText(s).width + 40 + (ticks ? 34 : 0); const bx = right ? cx + cw - bw - 30 : cx + 30; ctx.fillStyle = right ? "#1d5a34" : "#26281f"; rr(bx, yy, bw, 48, 12); ctx.fill(); text(s, bx + 20, yy + 31, `20px ${SANS}`, C.ink); if (ticks) text("✓✓", bx + bw - 38, yy + 31, `16px ${SANS}`, "#7fd1ff"); };
        bub("Kal milte hain?", false, y + 150);
        if (t > 39.45) { const k = eBack(seg(t, 39.45, 39.75)); ctx.save(); ctx.translate(cx + cw - 60, y + 260); ctx.scale(k, k); ctx.translate(-(cx + cw - 60), -(y + 260)); bub("hi", true, y + 236, true); ctx.restore(); }
        ctx.fillStyle = "#1c1d17"; ctx.fillRect(cx, y + h - 80, cw - 1, 79); ctx.fillStyle = C.surf3; rr(cx + 24, y + h - 62, cw - 48, 44, 22); ctx.fill();
        const msg = t < 39.4 ? typed("hi", t, 36.95, 6) : ""; text(msg || "Type a message", cx + 50, y + h - 33, `19px ${SANS}`, msg ? C.ink : C.ink3);
      }
      close();
    }
    // the check-before-sending card (Jonathan always asks before a send)
    const ck = env(t, 37.6, 39.25, 0.3, 0.2);
    if (ck > 0) alpha(ck, () => {
      const w = 560, h = 200, x = 1150, y = 400 - (1 - eOut(seg(t, 37.6, 37.9))) * 20;
      ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.6)"; ctx.shadowBlur = 50; ctx.shadowOffsetY = 16; ctx.fillStyle = "rgba(20,21,16,0.98)"; rr(x, y, w, h, 18); ctx.fill(); ctx.restore();
      ctx.strokeStyle = "rgba(242,196,24,0.55)"; ctx.lineWidth = 1.5; rr(x + 0.5, y + 0.5, w - 1, h - 1, 18); ctx.stroke();
      ctx.fillStyle = C.yellow; ctx.beginPath(); ctx.arc(x + 30, y + 38, 6, 0, 7); ctx.fill();
      text("Check before sending", x + 46, y + 44, `600 18px ${SANS}`, C.yellow);
      text("Send “hi” to Rahul Sharma?", x + 26, y + 92, `26px ${SANS}`, C.ink);
      const hov = t > 38.85; ctx.fillStyle = hov ? "#52dd72" : C.green; rr(x + 26, y + 124, 150, 50, 12); ctx.fill(); text("Send", x + 101, y + 156, `600 20px ${SANS}`, "#06130a", "center");
      ctx.strokeStyle = "rgba(255,255,255,0.18)"; rr(x + 192, y + 124, 190, 50, 12); ctx.stroke(); text("Wrong person", x + 287, y + 156, `20px ${SANS}`, C.ink2, "center");
    });
    if (t > 38.1 && t < 40.2) { const [ux, uy] = pathAt([[38.1, 1620, 900], [38.95, 1240, 552]], t); alpha(env(t, 38.1, 40.2, 0.2, 0.3), () => { ripple(1240, 552, t, 39.05, C.green); userCursor(ux, uy, pressAt([39.05], t)); }); }
    const keys = [[34.9, 980, 125], [35.25, 920, 256], [36.35, 900, 346], [36.85, 1380, 790], [37.5, 1450, 700]];
    if (t > 34.9) { const [px, py] = pathAt(keys, t); ripple(920, 256, t, 35.25); ripple(900, 346, t, 36.35); ripple(1380, 790, t, 36.85); pointer(px, py, 2.2, pressAt([35.25, 36.35, 36.85], t), env(t, 34.9, 37.9, 0.25, 0.3)); }
  });
}
// --- demo 3: inbox, answered on screen
function demoMail(t) {
  const T0 = 43.0, T1 = 51.6; if (t < T0 || t > T1) return;
  const fade = 1 - seg(t, T1 - 0.45, T1);
  alpha(fade, () => {
    caption(t, T0 + 0.1, T1, "Reads your screen", "and answers right on it.\nIt clicks nothing.");
    const open = seg(t, 45.0, 45.4);
    if (open > 0) {
      const x = 740, y = 170, w = 1000, h = 660, close = windowFrame(x, y, w, h, "Inbox - Mail", open);
      const rows = [["Prof. Mehta", "Assignment 3 is due tomorrow, 11:59 pm", "9:12 AM"], ["Bank", "Your card statement is ready", "8:40 AM"], ["Rahul Sharma", "Project demo: can we meet at 5?", "8:05 AM"], ["Job alerts", "12 new jobs for you", "7:30 AM"], ["Hackathon team", "Final slides needed by Friday", "Yesterday"], ["Newsletter", "This week in AI", "Yesterday"]];
      rows.forEach(([f, s, tm], i) => {
        const yy = y + 70 + i * 92;
        ctx.fillStyle = C.line; ctx.fillRect(x + 24, yy + 86, w - 48, 1);
        text(f, x + 40, yy + 38, `600 21px ${SANS}`, C.ink); text(s, x + 40, yy + 68, `19px ${SANS}`, C.ink2); text(tm, x + w - 40, yy + 38, `17px ${SANS}`, C.ink3, "right");
      });
      const sc = seg(t, 45.6, 47.1); if (sc > 0 && sc < 1) { const yy = y + 70 + sc * 552; alpha(0.8, () => { const g = ctx.createLinearGradient(0, yy - 40, 0, yy + 6); g.addColorStop(0, "rgba(60,207,94,0)"); g.addColorStop(1, "rgba(60,207,94,0.25)"); ctx.fillStyle = g; ctx.fillRect(x + 1, yy - 40, w - 2, 46); ctx.fillStyle = C.green; ctx.fillRect(x + 1, yy + 4, w - 2, 2); }); }
      close();
    }
    const ak = seg(t, 47.3, 47.75);
    if (ak > 0) {
      const w = 620, h = 372, x = 1260 - (1 - eOut(ak)) * 60, y = 330;
      alpha(eOut(ak), () => {
        ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.6)"; ctx.shadowBlur = 60; ctx.shadowOffsetY = 18; ctx.fillStyle = "rgba(18,19,15,0.98)"; rr(x, y, w, h, 20); ctx.fill(); ctx.restore();
        ctx.strokeStyle = "rgba(255,255,255,0.12)"; rr(x + 0.5, y + 0.5, w - 1, h - 1, 20); ctx.stroke();
        text("Do these first", x + 32, y + 56, `34px ${SERIF}`, C.green);
        const items = ["Assignment 3 is due tomorrow at 11:59 pm.", "Reply to Rahul about the 5 pm demo.", "Finish the hackathon slides by Friday."];
        items.forEach((s, i) => alpha(seg(t, 47.7 + i * 0.35, 48.1 + i * 0.35), () => { text(String(i + 1), x + 34, y + 120 + i * 66, `700 22px ${SANS}`, C.green); text(s, x + 66, y + 120 + i * 66, `22px ${SANS}`, C.ink); }));
        alpha(seg(t, 48.9, 49.3), () => text("From your inbox, nothing was clicked", x + 34, y + h - 34, `17px ${SANS}`, C.ink3));
      });
    }
  });
}
// --- demo 4: music
function demoMusic(t) {
  const T0 = 51.6, T1 = 57.7; if (t < T0 || t > T1) return;
  const fade = 1 - seg(t, T1 - 0.45, T1);
  alpha(fade, () => {
    caption(t, T0 + 0.1, T1, "Plays your music", "on Spotify or YouTube.");
    const open = seg(t, 53.4, 53.8);
    if (open > 0) {
      const x = 640, y = 200, w = 1060, h = 600, close = windowFrame(x, y, w, h, "Spotify", open);
      const ax = x + 60, ay = y + 90, as = 300;
      const g = ctx.createLinearGradient(ax, ay, ax + as, ay + as); g.addColorStop(0, "#f2c418"); g.addColorStop(1, "#fa7412"); ctx.fillStyle = g; rr(ax, ay, as, as, 14); ctx.fill();
      ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.beginPath(); ctx.arc(ax + as / 2, ay + as / 2, 90, 0, 7); ctx.fill(); ctx.fillStyle = "rgba(0,0,0,0.5)"; ctx.beginPath(); ctx.arc(ax + as / 2, ay + as / 2, 18, 0, 7); ctx.fill();
      text("Song", ax + as + 50, ay + 50, `18px ${SANS}`, C.ink3);
      text("Hey Jude", ax + as + 48, ay + 130, `72px ${SERIF}`, C.ink);
      text("The Beatles", ax + as + 50, ay + 180, `26px ${SANS}`, C.ink2);
      const playing = t > 54.45, prog = playing ? (t - 54.45) / 431 : 0;
      ctx.fillStyle = C.surf3; rr(x + 60, y + h - 110, w - 120, 6, 3); ctx.fill(); ctx.fillStyle = C.green; rr(x + 60, y + h - 110, Math.max(6, (w - 120) * prog * 40), 6, 3); ctx.fill();
      text(playing ? `0:0${Math.min(9, Math.floor(t - 54.45))}` : "0:00", x + 60, y + h - 72, `16px ${SANS}`, C.ink3); text("7:11", x + w - 60, y + h - 72, `16px ${SANS}`, C.ink3, "right");
      const bx = x + w / 2, by = y + h - 64; ctx.fillStyle = C.green; ctx.beginPath(); ctx.arc(bx, by, 30, 0, 7); ctx.fill(); ctx.fillStyle = "#06130a";
      if (playing) { ctx.fillRect(bx - 9, by - 11, 6, 22); ctx.fillRect(bx + 3, by - 11, 6, 22); } else { ctx.beginPath(); ctx.moveTo(bx - 8, by - 13); ctx.lineTo(bx + 13, by); ctx.lineTo(bx - 8, by + 13); ctx.fill(); }
      if (playing) for (let i = 0; i < 18; i++) { const hgt = 14 + 60 * Math.abs(Math.sin(t * (3 + hash(i) * 4) + i)); ctx.fillStyle = "rgba(60,207,94,0.7)"; rr(ax + as + 50 + i * 22, ay + 300 - hgt, 12, hgt, 3); ctx.fill(); }
      close();
    }
    const keys = [[53.6, 980, 125], [54.3, 1170, 736], [56.9, 1240, 640]];
    if (t > 53.6) { const [px, py] = pathAt(keys, t); ripple(1170, 736, t, 54.35); pointer(px, py, 2.2, pressAt([54.35], t), env(t, 53.6, 57.1, 0.25, 0.3)); }
  });
}

// --- how it works (three numbered steps)
function howItWorks(t) {
  const T0 = 18.5, T1 = 24.5; if (t < T0 || t > T1) return;
  const k = env(t, T0, T1, 0.5, 0.5);
  alpha(k, () => {
    ctx.fillStyle = "rgba(11,12,9,0.72)"; ctx.fillRect(0, 0, W, H);
    text("Here’s how it works", W / 2, 260 + (1 - eOut(seg(t, T0, T0 + 0.6))) * 20, `64px ${SERIF}`, C.ink, "center");
    const steps = [
      ["Ask", "Press Alt+J and type,", "or Alt+K and just talk.", "keys"],
      ["It looks", "Jonathan sees your screen", "and plans the steps.", "eye"],
      ["It does it", "It clicks and types for you.", "Press Esc to stop it any time.", "pointer"],
    ];
    steps.forEach(([h, a, b, ic], i) => {
      const at = T0 + 0.7 + i * 0.9, s = seg(t, at, at + 0.5); if (s <= 0) return;
      const cx = 420 + i * 540, y = 420 + (1 - eOut(s)) * 30;
      alpha(s, () => {
        ctx.save(); ctx.translate(cx, y + 60); stepIcon(ic, t); ctx.restore();
        text(String(i + 1), cx - 150, y + 190, `600 22px ${SANS}`, C.green);
        text(h, cx - 120, y + 190, `600 34px ${SANS}`, C.ink);
        text(a, cx - 150, y + 240, `25px ${SANS}`, C.ink2); text(b, cx - 150, y + 276, `25px ${SANS}`, C.ink2);
      });
    });
  });
}
function stepIcon(k, t) {
  if (k === "keys") {
    const key = (x, label, w = 92) => { ctx.fillStyle = C.surf3; rr(x - w / 2, -40, w, 80, 14); ctx.fill(); ctx.strokeStyle = "rgba(255,255,255,0.16)"; ctx.lineWidth = 1.5; rr(x - w / 2, -40, w, 80, 14); ctx.stroke(); text(label, x, 12, `600 28px ${SANS}`, C.ink, "center"); };
    key(-60, "Alt", 110); key(66, "J"); text("+", 3, 12, `28px ${SANS}`, C.ink3, "center");
  } else if (k === "eye") {
    ctx.strokeStyle = C.ink; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-90, 0); ctx.quadraticCurveTo(0, -70, 90, 0); ctx.quadraticCurveTo(0, 70, -90, 0); ctx.stroke();
    ctx.fillStyle = C.green; ctx.beginPath(); ctx.arc(Math.sin(t * 1.5) * 14, 0, 22, 0, 7); ctx.fill();
  } else { pointer(-24, -40, 3.6); }
}

// --- the Jonathan app (real screenshots of the app, sample data)
function appSection(t) {
  const T0 = 57.7, T1 = 66.2; if (t < T0 || t > T1) return;
  const k = env(t, T0, T1, 0.5, 0.5);
  alpha(k, () => {
    ctx.fillStyle = C.page; ctx.fillRect(0, 0, W, H);
    caption(t, T0 + 0.1, 59.6, "The Jonathan app", "Every setting, in plain words.");
    caption(t, 59.6, 62.4, "Teach it once", "“Email Aarav” always goes\nto the right Aarav.");
    caption(t, 62.4, T1, "Type or talk", "right from the app.");
    const sw = 1200, slide = eOut(seg(t, T0 + 0.1, T0 + 0.8));
    const showHome = seg(t, 62.2, 62.7), img = A.appPeople, sh = sw * img.height / img.width;
    const x = 620 + (1 - slide) * 120, y = (H - sh) / 2;
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.55)"; ctx.shadowBlur = 60; ctx.shadowOffsetY = 20; ctx.fillStyle = "#0b0c09"; rr(x, y, sw, sh, 14); ctx.fill(); ctx.restore();
    ctx.save(); rr(x, y, sw, sh, 14); ctx.clip();
    ctx.drawImage(A.appPeople, x, y, sw, sh);
    if (showHome > 0) alpha(showHome, () => ctx.drawImage(A.appHome, x, y, sw, A.appHome.height * sw / A.appHome.width));
    ctx.restore();
    ctx.strokeStyle = "rgba(255,255,255,0.12)"; rr(x + 0.5, y + 0.5, sw - 1, sh - 1, 14); ctx.stroke();
    // highlight the saved person (row measured on the 1680-wide screenshot: x 488-1580, y 528-640)
    const hk = env(t, 59.8, 62.2, 0.35, 0.3); if (hk > 0) alpha(hk, () => { const s = sw / 1680; ctx.strokeStyle = C.yellow; ctx.lineWidth = 3; rr(x + 470 * s, y + 522 * s, 1120 * s, 124 * s, 12); ctx.stroke(); });
  });
}

// --- what it is, in five lines
function features(t) {
  const T0 = 66.2, T1 = 72.8; if (t < T0 || t > T1) return;
  const k = env(t, T0, T1, 0.5, 0.6);
  alpha(k, () => {
    ctx.fillStyle = C.page; ctx.fillRect(0, 0, W, H);
    text("Made to be safe, and free", W / 2, 200, `60px ${SERIF}`, C.ink, "center");
    const rows = [
      ["अ", "English, Hindi or Hinglish", "Say it the way you would say it to a friend.", C.ink],
      ["shield", "Asks before anything you can’t undo", "Sending, paying, deleting, posting.", C.yellow],
      ["Esc", "You are always in control", "Press Esc, or move the mouse, and it stops.", C.ink],
      ["key", "Free with a Gemini key", "Claude, OpenAI and OpenRouter keys work too.", C.green],
      ["win", "Open source, made for Windows", "Windows 10 and 11.", C.ink],
    ];
    rows.forEach(([ic, a, b, col], i) => {
      const at = T0 + 0.5 + i * 0.3, s = seg(t, at, at + 0.45); if (s <= 0) return;
      const y = 320 + i * 132, x = 520 + (1 - eOut(s)) * 30;
      alpha(s, () => {
        ctx.save(); ctx.translate(x, y); featIcon(ic, col); ctx.restore();
        text(a, x + 80, y + 2, `600 34px ${SANS}`, C.ink); text(b, x + 80, y + 44, `25px ${SANS}`, C.ink2);
        if (i < rows.length - 1) { ctx.fillStyle = C.line; ctx.fillRect(x, y + 82, 900, 1); }
      });
    });
  });
}
function featIcon(k, col) {
  ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 3; ctx.lineJoin = "round";
  if (k === "अ") text("अ", 22, 14, `600 40px "Nirmala UI", ${SANS}`, col, "center");
  else if (k === "shield") { ctx.beginPath(); ctx.moveTo(22, -18); ctx.lineTo(44, -10); ctx.lineTo(42, 8); ctx.quadraticCurveTo(38, 24, 22, 32); ctx.quadraticCurveTo(6, 24, 2, 8); ctx.lineTo(0, -10); ctx.closePath(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(13, 6); ctx.lineTo(20, 13); ctx.lineTo(32, -1); ctx.stroke(); }
  else if (k === "Esc") { rr(-6, -18, 58, 44, 9); ctx.stroke(); text("Esc", 23, 11, `600 20px ${SANS}`, col, "center"); }
  else if (k === "key") { ctx.beginPath(); ctx.arc(10, 4, 12, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.moveTo(22, 4); ctx.lineTo(48, 4); ctx.moveTo(40, 4); ctx.lineTo(40, 14); ctx.moveTo(48, 4); ctx.lineTo(48, 12); ctx.stroke(); }
  else { for (const [a, b] of [[0, -18], [24, -18], [0, 6], [24, 6]]) ctx.fillRect(a, b, 20, 20); }
}

// ------------------------------------------------------------------ the timeline
const SAY = [
  [6.8, 9.7, ["Hi, I’m Siddharth."]],
  [9.9, 12.7, ["Same clicks. Same windows.", "Every single day."]],
  [12.9, 15.6, ["So I built Jonathan.", "You talk, it does the clicking."]],
  [73.4, 77.3, ["Try it, and tell me", "what it should learn next!"]],
];
const NODS = SAY.map((s) => s[0]);

function intro(t) {
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  // the orange pointer flies in and clicks, the logo appears where it clicked
  const fly = eIO(seg(t, 0.3, 1.5));
  const p = bez([180, 980], [380, 380], [760, 300], [962, 438], fly);
  for (let i = 1; i <= 10; i++) { const k = clamp(fly - i * 0.035); if (k <= 0 || fly >= 1) continue; const q = bez([180, 980], [380, 380], [760, 300], [962, 438], k); alpha((1 - i / 10) * 0.35, () => { ctx.fillStyle = C.orange; ctx.beginPath(); ctx.arc(q[0], q[1], 6 - i * 0.4, 0, 7); ctx.fill(); }); }
  const lg = eBack(seg(t, 1.62, 2.1));
  if (lg > 0) { const s = 170 * lg; ctx.drawImage(A.logo, 960 - s / 2, 420 - s / 2, s, s); }
  ripple(962, 438, t, 1.55);
  const away = eIO(seg(t, 1.75, 2.4));
  const px = lerp(p[0], 1080, away), py = lerp(p[1], 500, away);
  if (t > 0.3) pointer(px, py, 2.4, pressAt([1.55], t), 1 - seg(t, 4.2, 4.6));
  const word = "Jonathan";
  ctx.font = `128px ${SERIF}`; const ww = ctx.measureText(word).width; let x = 960 - ww / 2;
  [...word].forEach((ch, i) => { const k = eOut(seg(t, 1.95 + i * 0.06, 2.4 + i * 0.06)); ctx.font = `128px ${SERIF}`; const cw = ctx.measureText(ch).width; alpha(k, () => text(ch, x, 650 + (1 - k) * 24, `128px ${SERIF}`, C.ink)); x += cw; });
  alpha(eOut(seg(t, 2.9, 3.5)), () => text("Talk to your PC. Jonathan does it on screen.", 960, 740, `38px ${SANS}`, C.ink2, "center"));
}

function frame(t) {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
  const sketchOpts = { nods: NODS, phoneLogo: 73.0, launch: 74.3 };

  if (t < 15.5) {
    if (t < 6.6) intro(t);
    const rv = seg(t, 4.9, 6.5);
    const zoom = lerp(1.0, 1.06, eIO(seg(t, 5, 15.5)));
    withReveal(eIO(rv), () => drawSketch(t, { zoom, cx: lerp(1344, 1300, eIO(seg(t, 5, 15.5))), cy: lerp(756, 700, eIO(seg(t, 5, 15.5))) }, sketchOpts));
    for (const [a, b, lines] of SAY.slice(0, 3)) speech(t, a, b, lines, 110, 80, 640, lines.length > 1 ? 190 : 150, 770, 330);
  } else if (t < 18.3) {
    // dive into the laptop in the drawing; the desktop grows out of its screen
    const k = eIO(seg(t, 15.5, 18.2));
    const z0 = 1.06, z1 = 1920 / LAPTOP.w / SCALE * 1.02, zoom = Math.exp(lerp(Math.log(z0), Math.log(z1), k));
    // keep the laptop screen anchored: its centre glides to the middle of the frame while the zoom grows
    const Lx = LAPTOP.x + LAPTOP.w / 2, Ly = LAPTOP.y + LAPTOP.h / 2, k0 = SCALE * z0, k1 = SCALE * zoom;
    const sx = lerp(W / 2 + (Lx - 1300) * k0, W / 2, k), sy = lerp(H / 2 + (Ly - 700) * k0, H / 2, k);
    const cx = Lx - (sx - W / 2) / k1, cy = Ly - (sy - H / 2) / k1;
    drawSketch(t, { zoom, cx, cy }, sketchOpts);
    const kk = SCALE * zoom, rx = W / 2 + (LAPTOP.x - cx) * kk, ry = H / 2 + (LAPTOP.y - cy) * kk, rw = LAPTOP.w * kk, rh = LAPTOP.h * kk;
    const a = seg(t, 16.2, 17.6);
    if (a > 0) { const s = rw / W, dh = H * s; ctx.save(); ctx.globalAlpha = eIO(a); ctx.translate(rx, ry + (rh - dh) / 2); ctx.scale(s, s); desktop(t); ctx.restore(); }
  } else if (t < 57.7) {
    desktop(t);
  } else if (t < 72.8) {
    appSection(t); features(t);
  } else {
    // outro: back on paper, Siddharth on the left, the end card on the right
    const k = eIO(seg(t, 72.8, 73.8));
    const cam = { zoom: lerp(1.0, 1.18, eIO(seg(t, 72.8, 77.4))), cx: lerp(1344, 1880, eIO(seg(t, 75.6, 77.4))), cy: lerp(756, 780, eIO(seg(t, 75.6, 77.4))) };
    ctx.fillStyle = C.page; ctx.fillRect(0, 0, W, H);
    withReveal(k, () => drawSketch(t, cam, sketchOpts));
    const sp = SAY[3]; speech(t, sp[0], sp[1], sp[2], 110, 80, 660, 190, 770, 330);
    endCard(t);
  }
  // fade to black at the very end
  const fo = seg(t, DURATION - 0.8, DURATION); if (fo > 0) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = `rgba(0,0,0,${fo})`; ctx.fillRect(0, 0, W, H); }
}

function desktop(t) {
  wallpaper(t);
  const act = t > 27.6 && t < 32 ? "notes" : t > 34.6 && t < 42.8 ? "chat" : t > 45 && t < 51.4 ? "mail" : t > 53.4 && t < 57.5 ? "music" : null;
  taskbar(t, act);
  demoNotepad(t); demoChat(t); demoMail(t); demoMusic(t);
  askBar(t, { start: 24.6, end: 32.0 }, "open Notepad and write my to-do list", 24.95, 26.5, 31.2, "Done. Your to-do list is in Notepad.");
  askBar(t, { start: 32.3, end: 42.8 }, "WhatsApp kholo aur Rahul ko hi bhejo", 32.6, 34.3, 39.6, "Sent “hi” to Rahul Sharma.");
  askBar(t, { start: 43.1, end: 51.4 }, "what should I prioritize right now?", 43.4, 44.8, 49.0, "Here’s what to do first.");
  askBar(t, { start: 51.7, end: 57.5 }, "play Hey Jude on Spotify", 52.0, 53.1, 55.0, "Playing Hey Jude.");
  stepsPanel(t, 26.7, 32.0, "Open Notepad and write my to-do list", [["Open Notepad", 27.8], ["Type the list", 31.1]]);
  stepsPanel(t, 34.4, 42.8, "WhatsApp kholo aur Rahul ko hi bhejo", [["Open WhatsApp", 34.95], ["Find Rahul", 36.5], ["Type “hi”", 37.35], ["Ask before sending", 39.4]]);
  stepsPanel(t, 44.9, 51.4, "What should I prioritize right now?", [["Read the inbox", 47.1], ["Write the answer", 48.9]]);
  stepsPanel(t, 53.2, 57.5, "Play Hey Jude on Spotify", [["Open Spotify", 53.7], ["Find “Hey Jude”", 54.2], ["Play it", 54.5]]);
  if (t > 24.5 && t < 57.6) demoLabel(env(t, 24.5, 57.6, 0.5, 0.4));
  howItWorks(t);
}

function endCard(t) {
  const k = eOut(seg(t, 75.9, 76.9)); if (k <= 0) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const g = ctx.createLinearGradient(900, 0, 1250, 0); g.addColorStop(0, "rgba(11,12,9,0)"); g.addColorStop(1, "rgba(11,12,9,0.97)");
  alpha(k, () => { ctx.fillStyle = g; ctx.fillRect(900, 0, W - 900, H); });
  const s = (a) => eOut(seg(t, a, a + 0.5));
  alpha(s(76.3), () => { ctx.drawImage(A.logo, 1240, 330 + (1 - s(76.3)) * 20, 92, 92); text("Jonathan", 1350, 400 + (1 - s(76.3)) * 20, `100px ${SERIF}`, C.ink); });
  alpha(s(76.7), () => text("Talk to your PC. It does it on screen.", 1244, 486, `32px ${SANS}`, C.ink2));
  alpha(s(77.1), () => { text("Free  ·  Open source  ·  Windows 10/11", 1244, 560, `26px ${SANS}`, C.ink3); text("github.com/SiddharthDevmurari/Jonathan", 1244, 640, `600 30px ${SANS}`, C.green); });
}


// ------------------------------------------------------------------ soundtrack (original, generated)
const SFX = [];
const sfx = (t, kind, v = 1) => SFX.push([t, kind, v]);
sfx(0.25, "whoosh", 0.8); sfx(1.55, "click"); sfx(1.62, "chime"); sfx(4.95, "pencil", 1);
for (const [a] of SAY) sfx(a, "pop", 0.7);
sfx(15.6, "whoosh", 1); sfx(18.6, "chime", 0.5);
const typeTicks = (s, a, cps) => { for (let i = 0; i < s.length; i++) if (s[i] !== " ") sfx(a + i / cps, "tick", 0.5 + hash(i) * 0.4); };
typeTicks("open Notepad and write my to-do list", 24.95, 24); typeTicks("To-do, Monday 1. Finish the Jonathan video 2. Reply to Rahul 3. Gym at 7 pm", 28.55, 30);
typeTicks("WhatsApp kholo aur Rahul ko hi bhejo", 32.6, 24); typeTicks("Rahul", 35.45, 10); typeTicks("hi", 36.95, 6);
typeTicks("what should I prioritize right now?", 43.4, 24); typeTicks("play Hey Jude on Spotify", 52.0, 24);
for (const c of [27.35, 28.45, 35.25, 36.35, 36.85, 39.05, 54.35]) sfx(c, "click");
for (const d of [31.2, 39.6, 49.0, 55.0]) sfx(d, "done");
sfx(37.6, "alert", 0.7); sfx(47.3, "whoosh", 0.5); sfx(57.8, "whoosh", 0.6); sfx(66.2, "whoosh", 0.5); sfx(72.8, "pencil", 0.8); sfx(73.0, "pop", 0.6); sfx(74.3, "whoosh", 0.9); sfx(76.3, "chime", 0.8);

function scheduleAudio(ac, out, T) {
  const master = ac.createGain(); master.gain.value = 2.0;
  const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.01; comp.release.value = 0.25;
  master.connect(comp); comp.connect(out);
  const music = ac.createGain(); music.connect(master);
  // music level: quieter under the intro and demos, out at the end
  music.gain.setValueAtTime(0, T); music.gain.linearRampToValueAtTime(0.55, T + 2); music.gain.setValueAtTime(0.55, T + DURATION - 4); music.gain.linearRampToValueAtTime(0, T + DURATION - 0.3);
  const echo = ac.createDelay(1); echo.delayTime.value = 0.375 * 1.5; const fb = ac.createGain(); fb.gain.value = 0.32; const wet = ac.createGain(); wet.gain.value = 0.35;
  echo.connect(fb); fb.connect(echo); echo.connect(wet); wet.connect(music);
  const noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); { const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

  // D major, 96 bpm: Dmaj9, Bm7, Gmaj7, A6sus; two bars each
  const beat = 60 / 96, bar = beat * 4;
  const prog = [[50, [62, 66, 69, 73, 76]], [47, [62, 66, 69, 71, 74]], [43, [62, 66, 67, 71, 74]], [45, [64, 66, 69, 71, 76]]];
  const pad = (f, a, d, v) => {
    for (const det of [-6, 0, 7]) {
      const o = ac.createOscillator(); o.type = "sawtooth"; o.frequency.value = f; o.detune.value = det;
      const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 900; lp.Q.value = 0.3;
      const g = ac.createGain(); g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(v, a + 1.2); g.gain.setValueAtTime(v, a + d - 0.4); g.gain.linearRampToValueAtTime(0, a + d + 1.4);
      o.connect(lp); lp.connect(g); g.connect(music); o.start(a); o.stop(a + d + 1.6);
    }
  };
  const pluck = (f, a, v, dest = music) => { const o = ac.createOscillator(); o.type = "triangle"; o.frequency.value = f; const g = ac.createGain(); g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(v, a + 0.008); g.gain.exponentialRampToValueAtTime(0.0008, a + 0.9); o.connect(g); g.connect(dest); g.connect(echo); o.start(a); o.stop(a + 1); };
  const bass = (f, a, d, v) => { const o = ac.createOscillator(); o.type = "sine"; o.frequency.value = f; const g = ac.createGain(); g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(v, a + 0.02); g.gain.exponentialRampToValueAtTime(0.001, a + d); o.connect(g); g.connect(music); o.start(a); o.stop(a + d + 0.05); };
  const kick = (a, v) => { const o = ac.createOscillator(); o.frequency.setValueAtTime(120, a); o.frequency.exponentialRampToValueAtTime(42, a + 0.18); const g = ac.createGain(); g.gain.setValueAtTime(v, a); g.gain.exponentialRampToValueAtTime(0.001, a + 0.3); o.connect(g); g.connect(music); o.start(a); o.stop(a + 0.32); };
  const hat = (a, v) => { const s = ac.createBufferSource(); s.buffer = noiseBuf; const hp = ac.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 7500; const g = ac.createGain(); g.gain.setValueAtTime(v, a); g.gain.exponentialRampToValueAtTime(0.001, a + 0.05); s.connect(hp); hp.connect(g); g.connect(music); s.start(a, Math.random()); s.stop(a + 0.06); };

  for (let i = 0, s = 0; s < DURATION; i++, s += bar * 2) {
    const [root, notes] = prog[i % 4], a = T + s;
    for (const n of notes.slice(0, 4)) pad(mtof(n - 12), a, bar * 2, 0.018);
    const drums = s >= 17.5 && s < 72;
    for (let b = 0; b < 8; b++) bass(mtof(root - 12), a + b * beat, beat * 0.9, b % 2 ? 0.12 : 0.2);
    if (s >= 5) for (let e = 0; e < 16; e++) { const n = notes[(e * 3 + (e >> 2)) % notes.length] + (e % 8 === 7 ? 12 : 0); if (hash(i * 16 + e) > 0.28) pluck(mtof(n), a + e * beat / 2, 0.05); }
    if (drums) for (let b = 0; b < 8; b++) { if (b % 2 === 0) kick(a + b * beat, 0.5); hat(a + b * beat + beat / 2, 0.06); }
  }

  const fx = ac.createGain(); fx.gain.value = 0.9; fx.connect(master);
  const noise = (a, d, f0, f1, v, q = 1.5) => { const s = ac.createBufferSource(); s.buffer = noiseBuf; const bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.Q.value = q; bp.frequency.setValueAtTime(f0, a); bp.frequency.exponentialRampToValueAtTime(f1, a + d); const g = ac.createGain(); g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(v, a + d * 0.4); g.gain.linearRampToValueAtTime(0, a + d); s.connect(bp); bp.connect(g); g.connect(fx); s.start(a, Math.random()); s.stop(a + d + 0.05); };
  const tone = (f, a, d, v, type = "sine") => { const o = ac.createOscillator(); o.type = type; o.frequency.value = f; const g = ac.createGain(); g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(v, a + 0.01); g.gain.exponentialRampToValueAtTime(0.0008, a + d); o.connect(g); g.connect(fx); o.start(a); o.stop(a + d + 0.05); };
  for (const [t, kind, v] of SFX) {
    const a = T + t;
    if (kind === "whoosh") noise(a, 0.7, 300, 3500, 0.22 * v, 0.8);
    else if (kind === "click") { noise(a, 0.04, 2500, 2000, 0.35, 3); tone(1900, a, 0.05, 0.08); }
    else if (kind === "tick") noise(a, 0.025, 3000 + 1500 * v, 2500, 0.09 * v, 4);
    else if (kind === "chime") { tone(mtof(86), a, 1.6, 0.11 * v); tone(mtof(93), a + 0.09, 1.8, 0.08 * v); }
    else if (kind === "done") { tone(mtof(81), a, 0.5, 0.09); tone(mtof(88), a + 0.1, 0.8, 0.09); }
    else if (kind === "alert") { tone(mtof(79), a, 0.35, 0.08); tone(mtof(79), a + 0.16, 0.4, 0.07); }
    else if (kind === "pop") { const o = ac.createOscillator(); o.frequency.setValueAtTime(380, a); o.frequency.exponentialRampToValueAtTime(900, a + 0.08); const g = ac.createGain(); g.gain.setValueAtTime(0.0001, a); g.gain.linearRampToValueAtTime(0.12 * v, a + 0.01); g.gain.exponentialRampToValueAtTime(0.0008, a + 0.14); o.connect(g); g.connect(fx); o.start(a); o.stop(a + 0.16); }
    else if (kind === "pencil") for (let i = 0; i < 14; i++) noise(a + i * 0.11 + hash(i) * 0.03, 0.09, 2800, 1800, 0.05 * v, 1.2);
  }
}

window.SCENE = { W, H, DURATION, ready: prepare(), draw: frame, scheduleAudio };

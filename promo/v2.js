// Jonathan product video, v2 (60 s).
// Style: kinetic type that blurs in and out, glowing colour fields, floating UI in depth. A little buddy
// (Siddharth's face sticker) shows up in five moments only, with moving eyebrows, eyes and mouth.
"use strict";
const W = 1920, H = 1080, DURATION = 60;
const C = { bg: "#0b0c09", cream: "#f4f3ea", ink: "#f4f3ea", ink2: "#b9bbad", ink3: "#8a8d7e", dark: "#151612", dgreen: "#1d7a36",
  green: "#3ccf5e", yellow: "#f2c418", red: "#ef5444", orange: "#fa7412", surf: "#1d1f18", surf3: "#2a2c25", pencil: "#2b2a26" };
const DISPLAY = '"Segoe UI Variable Display", "Segoe UI", "Nirmala UI", system-ui, sans-serif', SANS = '"Segoe UI", "Nirmala UI", system-ui, sans-serif', SERIF = 'Georgia, serif';
const cv = document.getElementById("c"); let ctx = cv.getContext("2d");

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), lerp = (a, b, k) => a + (b - a) * k, seg = (t, a, b) => clamp((t - a) / (b - a));
const eOut = (k) => 1 - Math.pow(1 - k, 3), eIn = (k) => k * k * k, eIO = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const eBack = (k) => 1 + 2.7 * Math.pow(k - 1, 3) + 1.7 * Math.pow(k - 1, 2);
const env = (t, a, b, fi = 0.4, fo = 0.4) => Math.min(seg(t, a, a + fi), 1 - seg(t, b - fo, b));
const typed = (s, t, a, cps = 24) => { const arr = Array.from(s); return arr.slice(0, Math.max(0, Math.floor((t - a) * cps))).join(""); };
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function alpha(a, fn) { if (a <= 0.001) return; ctx.save(); ctx.globalAlpha *= clamp(a); fn(); ctx.restore(); }
function txt(s, x, y, font, color, align = "left") { ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = "alphabetic"; ctx.fillText(s, x, y); }
const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
const dot = (x, y, r, col) => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, Math.max(0.01, r), 0, 7); ctx.fill(); };

const A = {};
const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(src)); i.src = src; });
// where the eyebrow and mouth pieces sit on the sticker (from promo/assets/face.json)
const FACE = { browL: [234, 392, 145, 59], browR: [430, 360, 175, 73], patch: [294, 594, 297, 93] };
const EYES = [{ x: 308, y: 501, rx: 56, ry: 27 }, { x: 521, y: 464, rx: 53, ry: 26 }];
async function prepare() {
  const names = ["buddy", "buddy-base", "brow-l", "brow-r", "mouth-patch", "logo", "app-home", "app-people", "app-safety"];
  const imgs = await Promise.all(names.map((n) => load(`assets/${n}.png`)));
  names.forEach((n, i) => (A[n] = imgs[i]));
  const c = canvas(A.buddy.width, A.buddy.height), g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(A.buddy, 0, 0);
  const sample = (x, y) => { const d = g.getImageData(x - 6, y - 4, 12, 8).data; let r = 0, gg = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; } const n = d.length / 4; return `rgb(${r / n | 0},${gg / n | 0},${b / n | 0})`; };
  EYES[0].skin = sample(312, 456); EYES[1].skin = sample(524, 422);
  await document.fonts.load(`600 40px "Nirmala UI"`).catch(() => {});
}

// ------------------------------------------------------------------ backgrounds
function glow(x, y, r, col) { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, col); g.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
function darkField(t, mood = 0, hue = "green") {
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  const main = hue === "yellow" ? `rgba(242,196,24,${0.13 + mood * 0.06})` : `rgba(60,207,94,${0.20 + mood * 0.1})`;
  glow(1450 + Math.sin(t * 0.6) * 160, 820 + Math.cos(t * 0.5) * 80, 900, main);
  glow(380 + Math.cos(t * 0.45) * 140, 1050, 760, "rgba(250,116,18,0.22)");
  glow(960, -200, 900, "rgba(242,196,24,0.05)");
}
function lightField(t) {
  ctx.fillStyle = C.cream; ctx.fillRect(0, 0, W, H);
  glow(1600 + Math.sin(t * 0.7) * 120, 1000, 900, "rgba(60,207,94,0.28)");
  glow(250, -100, 800, "rgba(250,116,18,0.20)");
}

// ------------------------------------------------------------------ kinetic type: blur in, settle, blur out
function word(s, x, y, size, t, a, b, o = {}) {
  if (t < a || t > b) return;
  const inK = eOut(seg(t, a, a + (o.fi ?? 0.45))), outK = eIn(seg(t, b - (o.fo ?? 0.35), b));
  const blur = (1 - inK) * 24 + outK * 26, sc = lerp(o.from ?? 1.14, 1, inK) * lerp(1, o.toScale ?? 0.94, outK), a2 = inK * (1 - outK);
  if (a2 <= 0.01) return;
  ctx.save(); ctx.globalAlpha *= a2; if (blur > 0.8) ctx.filter = `blur(${blur.toFixed(1)}px)`;
  ctx.translate(x, y); ctx.scale(sc, sc);
  ctx.font = `${o.weight ?? 600} ${size}px ${o.font ?? DISPLAY}`; ctx.textAlign = o.align ?? "center"; ctx.textBaseline = "middle";
  if (o.parts) {
    const total = o.parts.reduce((w, [p]) => w + ctx.measureText(p).width, 0); let px = ctx.textAlign === "center" ? -total / 2 : 0; ctx.textAlign = "left";
    for (const [p, col] of o.parts) { ctx.fillStyle = col; ctx.fillText(p, px, 0); px += ctx.measureText(p).width; }
  } else { ctx.fillStyle = o.color ?? C.ink; ctx.fillText(s, 0, 0); }
  ctx.restore();
}
// a vertical list that rolls like a slot machine, one item in focus
function roller(items, x, y, size, pos, gap) {
  const base = Math.floor(pos), frac = eIO(pos - base);
  items.forEach((it, i) => {
    const d = i - (base + frac), yy = y + d * gap, focus = 1 - Math.min(1, Math.abs(d));
    if (Math.abs(d) > 2.4) return;
    ctx.save(); ctx.globalAlpha *= 1 - Math.abs(d) * 0.35; const blur = Math.abs(d) * 9; if (blur > 0.5) ctx.filter = `blur(${blur}px)`;
    ctx.font = `600 ${size}px ${DISPLAY}`;
    if (focus > 0.5) { ctx.fillStyle = `rgba(255,255,255,${0.10 * focus})`; rr(x - 24, yy - size * 0.8, ctx.measureText(it.label ?? it).width + 48, size * 1.5, 14); ctx.fill(); }
    txt(it.label ?? it, x, yy + size * 0.34, `600 ${size}px ${DISPLAY}`, focus > 0.5 ? (it.color ?? C.ink) : C.ink2); ctx.restore();
  });
}

// ------------------------------------------------------------------ the buddy: face sticker with a small face rig
// expression presets; numbers blend, shapes switch halfway through a change
const FX = {
  neutral:   { liftL: 0, liftR: 0, tilt: 0, lid: 0, low: 0, happy: 0, wide: 0, blush: 0, sweat: 0, mouth: "smile", mark: "" },
  tired:     { liftL: -4, liftR: -4, tilt: -0.7, lid: 0.5, low: 0, happy: 0, wide: 0, blush: 0, sweat: 1, mouth: "flat", mark: "" },
  annoyed:   { liftL: -12, liftR: -12, tilt: 1.25, lid: 0.28, low: 0.22, happy: 0, wide: 0, blush: 0, sweat: 0, mouth: "frown", mark: "" },
  surprised: { liftL: 24, liftR: 24, tilt: -0.2, lid: 0, low: 0, happy: 0, wide: 1, blush: 0, sweat: 0, mouth: "o", mark: "!" },
  happy:     { liftL: 12, liftR: 12, tilt: -0.25, lid: 0, low: 0, happy: 1, wide: 0, blush: 1, sweat: 0, mouth: "grin", mark: "" },
  thinking:  { liftL: -7, liftR: 20, tilt: 0.25, lid: 0.18, low: 0, happy: 0, wide: 0, blush: 0, sweat: 0, mouth: "smirk", mark: "?" },
  aha:       { liftL: 20, liftR: 20, tilt: -0.1, lid: 0, low: 0, happy: 0, wide: 0.6, blush: 0.3, sweat: 0, mouth: "grin", mark: "!" },
  wink:      { liftL: 10, liftR: 14, tilt: -0.2, lid: 0, low: 0, happy: 0, wide: 0, blush: 0.7, sweat: 0, mouth: "grin", mark: "", wink: 1 },
};
// keys: [[time, preset], ...] -> blended face for time t (plus how long the current mark has been up)
function face(t, keys, tr = 0.2) {
  let i = 0; while (i < keys.length - 1 && t >= keys[i + 1][0]) i++;
  const cur = { wink: 0, ...FX[keys[i][1]] }, prev = i > 0 ? { wink: 0, ...FX[keys[i - 1][1]] } : cur;
  const k = eIO(seg(t, keys[i][0], keys[i][0] + tr)), out = {};
  for (const p in cur) out[p] = typeof cur[p] === "number" ? lerp(prev[p] ?? 0, cur[p], k) : k < 0.5 ? prev[p] : cur[p];
  out.markAge = out.mark === cur.mark ? t - keys[i][0] - tr / 2 : 9;
  return out;
}
function blinkAt(t, list) { for (const b of list) { const k = (t - b) / 0.18; if (k > 0 && k < 1) return Math.sin(k * Math.PI); } return 0; }
function pencil(path, w = 9) { ctx.save(); ctx.strokeStyle = C.pencil; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.lineWidth = w; ctx.stroke(path); ctx.globalAlpha *= 0.45; ctx.lineWidth = w * 0.45; ctx.translate(1.5, 2); ctx.stroke(path); ctx.restore(); }
function drawMouth(kind) {
  if (kind === "smile") return;
  const P = FACE.patch; ctx.drawImage(A["mouth-patch"], P[0], P[1]);
  const p = new Path2D();
  ctx.save();
  if (kind === "grin") {
    p.moveTo(342, 640); p.bezierCurveTo(380, 664, 500, 652, 566, 618); p.bezierCurveTo(552, 690, 470, 724, 412, 712); p.bezierCurveTo(372, 704, 348, 676, 342, 640); p.closePath();
    ctx.fillStyle = "#3b2723"; ctx.fill(p);
    ctx.save(); ctx.clip(p); ctx.fillStyle = "#fbfaf5"; ctx.beginPath(); ctx.moveTo(342, 640); ctx.bezierCurveTo(380, 664, 500, 652, 566, 618); ctx.lineTo(566, 640); ctx.bezierCurveTo(500, 676, 390, 684, 342, 662); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#c9675f"; ctx.beginPath(); ctx.ellipse(440, 716, 64, 26, -0.15, 0, 7); ctx.fill(); ctx.restore();
    pencil(p, 8);
  } else if (kind === "o") {
    p.ellipse(442, 672, 24, 30, 0, 0, 7); ctx.fillStyle = "#3b2723"; ctx.fill(p); pencil(p, 8);
  } else if (kind === "flat") {
    p.moveTo(372, 664); p.bezierCurveTo(420, 668, 480, 662, 522, 652); pencil(p);
  } else if (kind === "frown") {
    p.moveTo(374, 678); p.bezierCurveTo(410, 652, 480, 646, 524, 668); pencil(p);
  } else if (kind === "smirk") {
    p.moveTo(380, 668); p.bezierCurveTo(440, 670, 500, 660, 546, 628); pencil(p);
  }
  ctx.restore();
}
// o: { scale, rot, squash, f: face params, blink }
function buddy(x, y, o = {}) {
  const s = o.scale ?? 0.32, img = A["buddy-base"], sq = o.squash ?? 0, f = o.f ?? FX.neutral, bl = o.blink ?? 0;
  ctx.save(); ctx.translate(x, y); ctx.rotate(o.rot ?? 0); ctx.scale(s * (1 + sq * 0.08), s * (1 - sq * 0.08));
  ctx.translate(-img.width / 2, -img.height / 2);
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.35)"; ctx.shadowBlur = 40; ctx.shadowOffsetY = 22; ctx.drawImage(img, 0, 0); ctx.restore();
  EYES.forEach((e, i) => {
    // wide eyes: the original eye, drawn a little larger
    if (f.wide > 0.02) { const k = 1 + f.wide * 0.22, R = 1.35; ctx.save(); ctx.beginPath(); ctx.ellipse(e.x, e.y, e.rx * R * k, e.ry * 1.9 * k, 0, 0, 7); ctx.clip();
      ctx.translate(e.x, e.y); ctx.scale(k, k); ctx.translate(-e.x, -e.y); ctx.drawImage(A.buddy, e.x - e.rx * R, e.y - e.ry * 1.9, e.rx * R * 2, e.ry * 3.8, e.x - e.rx * R, e.y - e.ry * 1.9, e.rx * R * 2, e.ry * 3.8); ctx.restore(); }
    const happy = Math.max(f.happy, i === 0 ? f.wink ?? 0 : 0);
    const top = Math.max(f.lid, bl), bot = f.low;
    const rx = e.rx * (1 + f.wide * 0.22), ry = e.ry * (1 + f.wide * 0.22);
    if (top > 0.03 || bot > 0.03 || happy > 0.03) {
      ctx.save(); ctx.beginPath(); ctx.ellipse(e.x, e.y, rx + 2, ry + 2, 0, 0, 7); ctx.clip(); ctx.fillStyle = e.skin;
      const cover = Math.max(top, happy);
      const yt = e.y - ry + 2 * ry * cover, yb = e.y + ry - 2 * ry * Math.max(bot, happy * 0.5);
      ctx.fillRect(e.x - rx - 2, e.y - ry - 4, rx * 2 + 4, yt - (e.y - ry) + 4);
      if (bot > 0.03 || happy > 0.03) ctx.fillRect(e.x - rx - 2, yb, rx * 2 + 4, e.y + ry - yb + 4);
      ctx.restore();
      if (happy > 0.5) { const p = new Path2D(); p.moveTo(e.x - rx * 0.9, e.y + 12); p.quadraticCurveTo(e.x, e.y - ry * 1.9, e.x + rx * 0.9, e.y + 10); pencil(p, 14); }
      else if (cover > 0.03) { const p = new Path2D(); p.moveTo(e.x - rx * 0.95, yt - 2); p.quadraticCurveTo(e.x, yt + 10 * cover, e.x + rx * 0.95, yt - 4); pencil(p, 6.5); }
    }
  });
  // eyebrows: lift (px up) and tilt (+ inner ends down = cross, - inner ends up = worried)
  const brow = (key, im, lift, rot) => { const b = FACE[key], cx = b[0] + b[2] / 2, cy = b[1] + b[3] / 2;
    ctx.save(); ctx.translate(cx, cy - lift); ctx.rotate(rot); ctx.drawImage(im, -b[2] / 2, -b[3] / 2); ctx.restore(); };
  brow("browL", A["brow-l"], f.liftL, f.tilt * 0.3); brow("browR", A["brow-r"], f.liftR, -f.tilt * 0.3);
  drawMouth(f.mouth);
  if (f.blush > 0.02) alpha(f.blush * 0.55, () => { for (const [bx, by] of [[262, 590], [580, 548]]) { const g = ctx.createRadialGradient(bx, by, 0, bx, by, 60); g.addColorStop(0, "rgba(239,84,68,0.75)"); g.addColorStop(1, "rgba(239,84,68,0)"); ctx.fillStyle = g; ctx.fillRect(bx - 70, by - 50, 140, 100); } });
  if (f.sweat > 0.02) alpha(f.sweat, () => { ctx.save(); ctx.translate(706, 300); ctx.scale(1.4, 1.4); const p = new Path2D("M0 -36 C 14 -12 22 2 22 14 A 22 22 0 0 1 -22 14 C -22 2 -14 -12 0 -36 Z"); ctx.fillStyle = "#bfe3f2"; ctx.fill(p); ctx.strokeStyle = C.pencil; ctx.lineWidth = 4; ctx.stroke(p); ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.ellipse(-8, 8, 4, 7, 0.4, 0, 7); ctx.fill(); ctx.restore(); });
  if (f.mark && f.markAge > 0) {
    const k = eBack(clamp(f.markAge / 0.25)), wob = Math.sin(f.markAge * 7) * 0.08;
    ctx.save(); ctx.translate(760, 170); ctx.rotate(0.15 + wob); ctx.scale(k, k);
    ctx.font = `800 180px ${DISPLAY}`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
    ctx.lineWidth = 22; ctx.strokeStyle = "#fff"; ctx.strokeText(f.mark, 0, 0); ctx.fillStyle = f.mark === "!" ? C.orange : C.yellow; ctx.fillText(f.mark, 0, 0);
    ctx.lineWidth = 5; ctx.strokeStyle = C.pencil; ctx.strokeText(f.mark, 0, 0); ctx.restore();
  }
  ctx.restore();
}
// a cartoon hand in the sketch's pencil style; kind: "point" or "open"
function hand(x, y, s, ang, kind = "point") {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.scale(s, s);
  ctx.shadowColor = "rgba(0,0,0,0.3)"; ctx.shadowBlur = 16; ctx.shadowOffsetY = 8;
  ctx.fillStyle = "#fbfaf5"; ctx.strokeStyle = C.pencil; ctx.lineWidth = 4.5; ctx.lineJoin = "round"; ctx.lineCap = "round";
  const p = new Path2D();
  if (kind === "point") {
    p.moveTo(-46, -24); p.lineTo(6, -24); p.quadraticCurveTo(60, -26, 70, -14); p.quadraticCurveTo(76, -4, 64, 0); p.lineTo(18, 0);
    p.quadraticCurveTo(26, 8, 18, 16); p.quadraticCurveTo(24, 26, 14, 32); p.quadraticCurveTo(18, 42, 6, 44); p.lineTo(-30, 46); p.quadraticCurveTo(-52, 44, -54, 20); p.lineTo(-54, -10); p.quadraticCurveTo(-54, -22, -46, -24); p.closePath();
  } else {
    p.moveTo(-36, 40); p.quadraticCurveTo(-48, 10, -40, -18); p.lineTo(-44, -54); p.quadraticCurveTo(-36, -62, -28, -52); p.lineTo(-20, -24);
    p.lineTo(-18, -66); p.quadraticCurveTo(-8, -74, 0, -64); p.lineTo(2, -26); p.lineTo(10, -62); p.quadraticCurveTo(20, -68, 26, -58); p.lineTo(20, -22);
    p.lineTo(32, -48); p.quadraticCurveTo(42, -50, 42, -40); p.lineTo(32, -6); p.quadraticCurveTo(58, -18, 62, -4); p.quadraticCurveTo(40, 14, 30, 40); p.closePath();
  }
  ctx.fill(p); ctx.shadowColor = "transparent"; ctx.stroke(p);
  if (kind === "point") { ctx.beginPath(); ctx.moveTo(18, 16); ctx.lineTo(-6, 16); ctx.moveTo(14, 32); ctx.lineTo(-8, 31); ctx.stroke(); }
  ctx.restore();
}
// the buddy entering and leaving with a springy pop
function popIn(t, a, b) { return eBack(seg(t, a, a + 0.42)) - eIn(seg(t, b - 0.35, b)); }

// ------------------------------------------------------------------ UI pieces (Jonathan's own look)
function pointer(x, y, s = 2.2, press = 0) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s * (1 - press * 0.15), s * (1 - press * 0.15)); ctx.translate(-2, -2);
  const p = new Path2D("M2 2 L2 21.6 L7 16.9 L10.6 24.7 L14.1 23.2 L10.5 15.5 L17.3 15.5 Z");
  const g = ctx.createLinearGradient(0, 0, 18, 24); g.addColorStop(0, "#ffa04a"); g.addColorStop(1, C.orange);
  ctx.shadowColor = "rgba(250,116,18,0.5)"; ctx.shadowBlur = 16; ctx.fillStyle = g; ctx.fill(p); ctx.shadowBlur = 0; ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.6; ctx.lineJoin = "round"; ctx.stroke(p); ctx.restore();
}
function ring(x, y, t, at) { const k = seg(t, at, at + 0.5); if (k <= 0 || k >= 1) return; ctx.strokeStyle = `rgba(250,116,18,${1 - k})`; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(x, y, 14 + k * 46, 0, 7); ctx.stroke(); }
function askBar(x, y, w, s, t, status, done) {
  const h = status ? 118 : 74;
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.55)"; ctx.shadowBlur = 60; ctx.shadowOffsetY = 24; ctx.fillStyle = "rgba(18,19,15,0.97)"; rr(x, y, w, h, 37); ctx.fill(); ctx.restore();
  ctx.strokeStyle = "rgba(255,255,255,0.12)"; ctx.lineWidth = 1.5; rr(x + 0.5, y + 0.5, w - 1, h - 1, 37); ctx.stroke();
  ctx.drawImage(A.logo, x + 20, y + 17, 40, 40); txt(s, x + 78, y + 48, `28px ${SANS}`, C.ink);
  if (Math.floor(t * 2.4) % 2 === 0 && !status) { ctx.font = `28px ${SANS}`; ctx.fillStyle = C.green; ctx.fillRect(x + 80 + ctx.measureText(s).width, y + 22, 2.5, 32); }
  dot(x + w - 40, y + 37, 23, C.surf3);
  ctx.strokeStyle = C.ink; ctx.lineWidth = 2.4; ctx.lineCap = "round"; rr(x + w - 46, y + 24, 12, 18, 6); ctx.stroke(); ctx.beginPath(); ctx.arc(x + w - 40, y + 36, 10, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  if (status) { ctx.save(); ctx.globalAlpha *= done ? 1 : 0.55 + 0.45 * Math.abs(Math.sin(t * 4)); dot(x + 84, y + 94, 6, C.green); ctx.restore(); txt(status, x + 104, y + 101, `22px ${SANS}`, done ? C.ink : C.ink2); }
}
function panel(x, y, w, h, accent) {
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.55)"; ctx.shadowBlur = 60; ctx.shadowOffsetY = 22; ctx.fillStyle = "rgba(20,21,16,0.98)"; rr(x, y, w, h, 22); ctx.fill(); ctx.restore();
  ctx.strokeStyle = accent ?? "rgba(255,255,255,0.12)"; ctx.lineWidth = accent ? 2 : 1.5; rr(x + 1, y + 1, w - 2, h - 2, 22); ctx.stroke();
}
function check(x, y, r, k = 1) { dot(x, y, r * k, C.green); if (k > 0.6) { ctx.strokeStyle = "#06130a"; ctx.lineWidth = r * 0.22; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.beginPath(); ctx.moveTo(x - r * 0.45, y); ctx.lineTo(x - r * 0.1, y + r * 0.35); ctx.lineTo(x + r * 0.5, y - r * 0.35); ctx.stroke(); } }
function steps(x, y, t, list) {
  const w = 470, h = 70 + list.length * 46;
  panel(x, y, w, h);
  txt("Steps", x + 24, y + 42, `600 20px ${SANS}`, C.ink3);
  list.forEach(([label, at], i) => {
    const yy = y + 86 + i * 46, done = t >= at;
    if (done) check(x + 38, yy - 7, 13, eBack(seg(t, at, at + 0.3)));
    else { ctx.strokeStyle = "rgba(255,255,255,0.22)"; ctx.lineWidth = 1.8; ctx.beginPath(); ctx.arc(x + 38, yy - 7, 13, 0, 7); ctx.stroke(); }
    txt(label, x + 66, yy, `21px ${SANS}`, done ? C.ink : C.ink3);
  });
}
// a light app window (Windows 11 look)
function win(x, y, w, h, title) {
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.5)"; ctx.shadowBlur = 70; ctx.shadowOffsetY = 26; ctx.fillStyle = "#fbfbf8"; rr(x, y, w, h, 14); ctx.fill(); ctx.restore();
  ctx.save(); rr(x, y, w, h, 14); ctx.clip(); ctx.fillStyle = "#eeeee8"; ctx.fillRect(x, y, w, 56); ctx.restore();
  txt(title, x + 24, y + 36, `20px ${SANS}`, "#2b2b27");
  ctx.strokeStyle = "#55554f"; ctx.lineWidth = 1.6; const bx = x + w - 150;
  ctx.beginPath(); ctx.moveTo(bx, y + 29); ctx.lineTo(bx + 14, y + 29); ctx.stroke(); ctx.strokeRect(bx + 50, y + 22, 13, 13);
  ctx.beginPath(); ctx.moveTo(bx + 100, y + 22); ctx.lineTo(bx + 113, y + 35); ctx.moveTo(bx + 113, y + 22); ctx.lineTo(bx + 100, y + 35); ctx.stroke();
}
function keycap(x, y, w, label, press = 0) {
  const h = 120, d = 14 * (1 - press);
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.5)"; ctx.shadowBlur = 30; ctx.shadowOffsetY = 16;
  ctx.fillStyle = "#0e0f0c"; rr(x, y + 14, w, h, 22); ctx.fill(); ctx.restore();
  const g = ctx.createLinearGradient(0, y + 14 - d, 0, y + 14 - d + h); g.addColorStop(0, "#34362e"); g.addColorStop(1, "#24261f");
  ctx.fillStyle = g; rr(x, y + 14 - d, w, h, 22); ctx.fill(); ctx.strokeStyle = press > 0.3 ? C.green : "rgba(255,255,255,0.14)"; ctx.lineWidth = 2; rr(x + 1, y + 15 - d, w - 2, h - 2, 21); ctx.stroke();
  txt(label, x + w / 2, y + 14 - d + h / 2 + 16, `600 46px ${SANS}`, C.ink, "center");
}
// draw fn() into a layer and show it turned around the vertical axis (cheap perspective with thin strips)
const layer = canvas(W, H);
function tilted(fn, ang, cx, cy, a = 1) {
  const g = layer.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
  const keep = ctx; ctx = g; fn(); ctx = keep;
  if (Math.abs(ang) < 0.005) { alpha(a, () => ctx.drawImage(layer, 0, 0)); return; }
  ctx.save(); ctx.globalAlpha *= a;
  const strip = 8, f = 1500, sn = Math.sin(ang), cs = Math.cos(ang);
  for (let x = 0; x < W; x += strip) {
    const dx = x - cx, z = dx * sn, scale = f / (f + z), nx = cx + dx * cs * scale;
    ctx.drawImage(layer, x, 0, strip, H, nx, cy - cy * scale, strip * cs * scale + 0.8, H * scale);
  }
  ctx.restore();
}
function shot(img, x, y, w, a = 1) {
  const h = w * img.height / img.width;
  alpha(a, () => { ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.6)"; ctx.shadowBlur = 70; ctx.shadowOffsetY = 30; ctx.fillStyle = "#000"; rr(x, y, w, h, 18); ctx.fill(); ctx.restore();
    ctx.save(); rr(x, y, w, h, 18); ctx.clip(); ctx.drawImage(img, x, y, w, h); ctx.restore(); ctx.strokeStyle = "rgba(255,255,255,0.14)"; ctx.lineWidth = 2; rr(x, y, w, h, 18); ctx.stroke(); });
}
// logo, then "Jonathan" letter by letter
function logoName(t, a, cx, cy, sc) {
  const s = 150 * Math.max(0, eBack(seg(t, a, a + 0.45))) * sc;
  ctx.font = `400 ${160 * sc}px ${SERIF}`; const nameW = ctx.measureText("Jonathan").width, total = 150 * sc + 40 * sc + nameW, x0 = cx - total / 2;
  if (s > 0) ctx.drawImage(A.logo, x0 + 75 * sc - s / 2, cy - s / 2, s, s);
  let lx = x0 + 190 * sc;
  for (const [i, ch] of [..."Jonathan"].entries()) { ctx.font = `400 ${160 * sc}px ${SERIF}`; const cw = ctx.measureText(ch).width; word(ch, lx, cy + 5, 160 * sc, t, a + 0.1 + i * 0.05, 999, { font: SERIF, weight: 400, align: "left", fi: 0.35 }); lx += cw; }
}

// ------------------------------------------------------------------ scenes
const LIST = ["open Chrome", "find the chat", "type the message", "check the name", "click send"];
const SCENES = [
  [0, 2.3, (t) => {
    // the same clicks every day; the buddy peeks up, tired
    lightField(t);
    const full = "Every day, the same clicks.", s = typed(full, t, 0.3, 20), cut = "Every day, ".length;
    ctx.font = `600 96px ${DISPLAY}`; const x0 = W / 2 - ctx.measureText(full).width / 2;
    txt(s.slice(0, cut), x0, 560, `600 96px ${DISPLAY}`, C.dark);
    if (s.length > cut) { ctx.font = `600 96px ${DISPLAY}`; txt(s.slice(cut), x0 + ctx.measureText("Every day, ").width, 560, `600 96px ${DISPLAY}`, C.dgreen); }
    if (Math.floor(t * 2.5) % 2 === 0) { ctx.font = `600 96px ${DISPLAY}`; ctx.fillStyle = C.dark; ctx.fillRect(x0 + ctx.measureText(s).width + 6, 488, 5, 92); }
    const peek = eOut(seg(t, 0.6, 1.2)) - eIn(seg(t, 2.0, 2.3)), sigh = Math.sin(clamp((t - 1.3) / 0.8) * Math.PI);
    buddy(1620, 1240 - peek * 420 + sigh * 14, { scale: 0.44, rot: -0.12 + sigh * 0.05, squash: sigh * 0.4, f: face(t, [[0, "neutral"], [0.9, "tired"]]), blink: blinkAt(t, [1.75]) });
  }],
  [2.3, 4.7, (t) => {
    darkField(t);
    alpha(env(t, 2.3, 4.7, 0.3, 0.3), () => {
      ctx.fillStyle = C.orange; ctx.fillRect(760, 380, 3, 320);
      txt("Every time, you", 720, 560, `600 64px ${DISPLAY}`, C.ink, "right");
      roller(LIST, 824, 540, 64, clamp((t - 2.6) / 0.42, 0, LIST.length - 1), 96);
    });
  }],
  [4.7, 5.8, (t) => {
    // "Stop." and the buddy shakes his head, cross
    darkField(t, 0.5);
    word("Stop.", W / 2, 520, 240, t, 4.7, 5.8, { from: 1.4, weight: 700 });
    const shake = Math.sin((t - 4.85) * 26) * 0.16 * Math.exp(-Math.max(0, t - 4.85) * 2.2);
    const pk = Math.max(0, popIn(t, 4.72, 5.85));
    if (pk > 0.01) buddy(1520, 780, { scale: 0.42 * pk, rot: shake, f: face(t, [[4.7, "annoyed"]]) });
  }],
  [5.8, 7.7, (t) => {
    darkField(t, 0.6);
    const mk = seg(t, 5.8, 6.7);
    if (mk < 1) { const sc = lerp(1, 3.2, eIn(mk)); ctx.save(); ctx.globalAlpha = 1 - eIn(seg(t, 6.4, 6.7)); ctx.filter = `blur(${(eIn(mk) * 24).toFixed(1)}px)`; ctx.translate(W / 2, H / 2); ctx.scale(sc, sc); txt("Meet", 0, 120, `700 360px ${DISPLAY}`, C.ink, "center"); ctx.restore(); }
    if (t > 6.5) logoName(t, 6.5, W / 2, 545, 1);
  }],
  [7.7, 12.4, (t) => {
    // you talk, it does the clicking
    darkField(t, 0.3);
    const req = "WhatsApp kholo aur Rahul ko hi bhejo", s = typed(req, t, 8.1, 22);
    const status = t > 9.9 ? (t > 11.6 ? "Ready to send “hi” to Rahul Sharma." : "Working on it…") : null;
    tilted(() => {
      askBar(300, 470, 1040, s, t, status, t > 11.6);
      if (t > 10.0) alpha(eOut(seg(t, 10.0, 10.4)), () => steps(1380, 380 + (1 - eOut(seg(t, 10.0, 10.4))) * 30, t, [["Open WhatsApp", 10.5], ["Find Rahul", 10.9], ["Type “hi”", 11.2], ["Check before sending", 11.6]]));
    }, lerp(0.32, 0.16, eIO(seg(t, 7.7, 12.4))), 960, 540, eOut(seg(t, 7.7, 8.1)));
    word("You talk.", W / 2, 250, 92, t, 8.0, 9.8);
    word("", W / 2, 250, 92, t, 9.8, 12.4, { parts: [["It does the ", C.ink], ["clicking.", C.green]] });
    if (t > 10.3) { const k = eIO(seg(t, 10.3, 11.6)); pointer(lerp(980, 1050, k), lerp(560, 640, k), 2.4); }
  }],
  [12.4, 16.4, (t) => {
    // it asks before it sends
    darkField(t, 0.4, "yellow");
    word("", W / 2, 230, 88, t, 12.4, 16.4, { parts: [["It ", C.ink], ["asks", C.yellow], [" before it sends.", C.ink]] });
    const ck = eOut(seg(t, 12.5, 12.95)), cw = 820, x = W / 2 - cw / 2, y = 400 + (1 - ck) * 40;
    alpha(ck * (1 - eIn(seg(t, 15.0, 15.4))), () => {
      panel(x, y, cw, 300, "rgba(242,196,24,0.6)");
      dot(x + 44, y + 58, 8, C.yellow); txt("Check before sending", x + 66, y + 66, `600 26px ${SANS}`, C.yellow);
      txt("Send “hi” to Rahul Sharma?", x + 40, y + 138, `40px ${SANS}`, C.ink);
      ctx.fillStyle = t > 14.0 ? "#56e077" : C.green; rr(x + 40, y + 186, 210, 72, 16); ctx.fill(); txt("Send", x + 145, y + 233, `600 28px ${SANS}`, "#06130a", "center");
      ctx.strokeStyle = "rgba(255,255,255,0.2)"; rr(x + 272, y + 186, 260, 72, 16); ctx.stroke(); txt("Wrong person", x + 402, y + 233, `28px ${SANS}`, C.ink2, "center");
      const k = eIO(seg(t, 13.3, 14.1)), cx = lerp(1500, x + 150, k), cy = lerp(1000, y + 226, k), pr = Math.max(0, Math.sin(clamp((t - 14.2) / 0.18) * Math.PI));
      ctx.save(); ctx.translate(cx, cy); ctx.scale(2.2 * (1 - pr * 0.12), 2.2 * (1 - pr * 0.12)); const p = new Path2D("M0 0 L0 17 L4.2 13 L7.2 19.6 L10 18.4 L7.1 12 L12.4 12 Z"); ctx.fillStyle = "#fff"; ctx.fill(p); ctx.strokeStyle = "#111"; ctx.lineWidth = 1.2; ctx.stroke(p); ctx.restore();
    });
    const sk = seg(t, 14.35, 15.0), BX = x + 145, BY = 622;
    if (sk > 0 && sk < 1) for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, r1 = (90 + eOut(sk) * 120) * 0.6, r0 = (90 + eOut(sk) * 60) * 0.6; ctx.strokeStyle = `rgba(60,207,94,${1 - sk})`; ctx.lineWidth = 6; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(BX + Math.cos(a) * r0, BY + Math.sin(a) * r0); ctx.lineTo(BX + Math.cos(a) * r1, BY + Math.sin(a) * r1); ctx.stroke(); }
    if (t > 15.2) { check(W / 2, 560, 70, eBack(seg(t, 15.2, 15.55))); alpha(seg(t, 15.4, 15.7), () => txt("Sent. You said yes.", W / 2, 700, `30px ${SANS}`, C.ink2, "center")); }
  }],
  [16.4, 21.6, (t) => {
    // say it your way, then it types in Notepad
    darkField(t, 0.3);
    const langs = [{ label: "English", req: "Open Notepad and write my to-do list" }, { label: "हिंदी", req: "नोटपैड खोलो और मेरी टू-डू लिस्ट लिखो" }, { label: "Hinglish", req: "Notepad kholo aur meri to-do list likho", color: C.green }];
    if (t < 19.3) {
      const pos = clamp((t - 16.9) / 0.85, 0, 2), cur = Math.round(pos), a = env(t, 16.4, 19.3, 0.35, 0.3);
      alpha(a, () => {
        ctx.fillStyle = C.orange; ctx.fillRect(900, 300, 3, 230);
        txt("Talk in", 860, 440, `600 72px ${DISPLAY}`, C.ink, "right");
        roller(langs, 964, 415, 72, pos, 110);
        const since = 16.9 + cur * 0.85, s = typed(langs[cur].req, t, since - 0.1, 40);
        askBar(W / 2 - 560, 700, 1120, s, t);
      });
    } else {
      const k = eOut(seg(t, 19.3, 19.8));
      tilted(() => {
        win(360, 250, 1200, 640, "Untitled - Notepad");
        txt("File      Edit      View", 384, 344, `20px ${SANS}`, "#55554f");
        const body = typed("To-do, Monday\n1. Finish the Jonathan video\n2. Reply to Rahul\n3. Gym at 7 pm", t, 19.9, 30);
        body.split("\n").forEach((ln, i) => txt(ln, 400, 420 + i * 58, `34px "Cascadia Mono", Consolas, monospace`, "#1e1e1b"));
        const lines = body.split("\n"), last = lines[lines.length - 1];
        if (Math.floor(t * 2.4) % 2 === 0) { ctx.font = `34px "Cascadia Mono", Consolas, monospace`; ctx.fillStyle = "#1e1e1b"; ctx.fillRect(402 + ctx.measureText(last).width, 392 + (lines.length - 1) * 58, 3, 38); }
      }, lerp(-0.3, -0.12, eIO(seg(t, 19.3, 21.6))), 960, 560, k);
      word("Opens the app. Types it for you.", W / 2, 150, 64, t, 19.4, 21.6);
    }
  }],
  [21.6, 27.6, (t) => {
    // reads your screen and answers on it; the buddy is amazed
    darkField(t, 0.3);
    const inbox = [["Prof. Iyer", "Assignment 3 is due tomorrow, 11:59 pm"], ["Bank", "Your card statement is ready"], ["Rahul Sharma", "Project demo: can we meet at 5?"], ["Jobs", "12 new jobs for you"], ["Hackathon team", "Final slides needed by Friday"], ["Newsletter", "This week in AI"]];
    const ink = eOut(seg(t, 21.7, 22.2)), blurIn = seg(t, 23.4, 24.2);
    ctx.save(); if (blurIn > 0) ctx.filter = `blur(${(blurIn * 6).toFixed(1)}px)`;
    tilted(() => {
      win(240, 230, 1000, 660, "Inbox - Mail");
      inbox.forEach(([from, sub], i) => { const yy = 330 + i * 92; ctx.fillStyle = i % 2 ? "#f4f4ef" : "#fbfbf8"; ctx.fillRect(241, yy - 40, 998, 92);
        dot(290, yy + 6, 22, ["#d9e8dc", "#efe3c4", "#f2d6cf"][i % 3]); txt(from, 330, yy, `600 23px ${SANS}`, "#1e1e1b"); txt(sub, 330, yy + 32, `21px ${SANS}`, "#55554f"); });
    }, 0.14, 740, 560, ink * (1 - blurIn * 0.35));
    ctx.restore();
    if (t > 22.3 && t < 24.0) alpha(env(t, 22.3, 24.0, 0.3, 0.3), () => askBar(W / 2 - 460, 900, 920, typed("What should I do first?", t, 22.5, 24), t));
    const ak = eOut(seg(t, 23.6, 24.1));
    if (ak > 0) alpha(ak, () => {
      const x = 1000 + (1 - ak) * 60, y = 300, w = 720;
      panel(x, y, w, 470, "rgba(60,207,94,0.55)");
      txt("Do these first", x + 36, y + 66, `600 34px ${SANS}`, C.ink);
      [["Assignment 3 is due tomorrow at 11:59 pm.", 23.9], ["Reply to Rahul about the 5 pm demo.", 24.2], ["Finish the hackathon slides by Friday.", 24.5]].forEach(([s, at], i) => {
        const k = eOut(seg(t, at, at + 0.3)); if (k <= 0) return;
        alpha(k, () => { const yy = y + 140 + i * 88 + (1 - k) * 16; dot(x + 52, yy - 9, 20, C.surf3); txt(String(i + 1), x + 52, yy, `600 22px ${SANS}`, C.green, "center"); txt(s, x + 90, yy, `25px ${SANS}`, C.ink); });
      });
      alpha(seg(t, 24.9, 25.3), () => txt("From your inbox. Nothing was clicked.", x + 36, y + 430, `20px ${SANS}`, C.ink3));
    });
    word("It reads your screen", W / 2, 140, 72, t, 21.7, 24.6);
    word("", W / 2, 140, 72, t, 24.6, 27.6, { parts: [["and ", C.ink], ["answers", C.green], [" right on it.", C.ink]] });
    const pk = popIn(t, 24.3, 27.4);
    if (pk > 0.01) { const bob = Math.sin(t * 2.2) * 8; buddy(330, 1110 - pk * 330 + bob, { scale: 0.4, rot: 0.1 + Math.sin(t * 1.3) * 0.04, f: face(t, [[24.3, "surprised"], [25.7, "happy"]]), blink: blinkAt(t, [26.9]) }); }
  }],
  [27.6, 32.8, (t) => {
    // plays your music
    darkField(t, 0.35, "yellow");
    word("", W / 2, 150, 80, t, 27.7, 32.8, { parts: [["Plays your ", C.ink], ["music.", C.yellow]] });
    if (t < 29.6) alpha(env(t, 27.8, 29.6, 0.3, 0.3), () => askBar(W / 2 - 480, 470, 960, typed("Play something by the Beatles", t, 28.0, 24), t));
    const pk = eOut(seg(t, 29.3, 29.7)), picks = ["Here Comes the Sun", "Let It Be", "Hey Jude"];
    if (pk > 0 && t < 31.0) alpha(pk * (1 - seg(t, 30.6, 31.0)), () => {
      const x = W / 2 - 400, y = 300 + (1 - pk) * 30; panel(x, y, 800, 400);
      txt("A few picks for you", x + 36, y + 66, `600 30px ${SANS}`, C.ink);
      picks.forEach((s, i) => { const yy = y + 130 + i * 86, hot = i === 0 && t > 30.2;
        if (hot) { ctx.fillStyle = "rgba(60,207,94,0.14)"; rr(x + 20, yy - 20, 760, 74, 14); ctx.fill(); }
        dot(x + 64, yy + 16, 24, hot ? C.green : C.surf3); ctx.fillStyle = hot ? "#06130a" : C.ink; ctx.beginPath(); ctx.moveTo(x + 57, yy + 4); ctx.lineTo(x + 57, yy + 28); ctx.lineTo(x + 76, yy + 16); ctx.fill();
        txt(s, x + 110, yy + 24, `28px ${SANS}`, C.ink); txt("The Beatles", x + 760, yy + 24, `22px ${SANS}`, C.ink3, "right"); });
      const k = eIO(seg(t, 29.7, 30.15)); pointer(lerp(1300, x + 380, k), lerp(900, y + 150, k), 2.3); ring(x + 380, y + 150, t, 30.2);
    });
    const ply = eOut(seg(t, 30.7, 31.2));
    if (ply > 0) alpha(ply, () => {
      const x = W / 2 - 430, y = 330 + (1 - ply) * 40; panel(x, y, 860, 300);
      const g = ctx.createLinearGradient(x + 40, y + 40, x + 260, y + 260); g.addColorStop(0, C.yellow); g.addColorStop(1, C.orange); ctx.fillStyle = g; rr(x + 40, y + 40, 220, 220, 18); ctx.fill();
      for (let i = 0; i < 5; i++) { const hgt = 30 + Math.abs(Math.sin(t * 6 + i * 1.3)) * 70; ctx.fillStyle = "rgba(11,12,9,0.75)"; rr(x + 84 + i * 28, y + 210 - hgt, 16, hgt, 6); ctx.fill(); }
      txt("Here Comes the Sun", x + 300, y + 110, `600 38px ${SANS}`, C.ink); txt("The Beatles", x + 300, y + 154, `26px ${SANS}`, C.ink2);
      const pr = clamp((t - 31.0) / 30); ctx.fillStyle = C.surf3; rr(x + 300, y + 210, 500, 8, 4); ctx.fill(); ctx.fillStyle = C.green; rr(x + 300, y + 210, 500 * (0.02 + pr), 8, 4); ctx.fill();
      txt(`0:0${Math.min(9, Math.max(0, Math.floor(t - 31.0)))}`, x + 300, y + 252, `20px ${SANS}`, C.ink3);
    });
    alpha(seg(t, 31.3, 31.7) * (1 - seg(t, 32.5, 32.8)), () => txt("on Spotify or YouTube", W / 2, 720, `30px ${SANS}`, C.ink2, "center"));
  }],
  [32.8, 39.4, (t) => {
    // two Rahuls: it asks once, then remembers; the buddy thinks, then gets it
    darkField(t, 0.3);
    if (t < 34.4) alpha(env(t, 32.9, 34.4, 0.3, 0.3), () => askBar(W / 2 - 460, 470, 920, typed("Email Rahul about the demo", t, 33.1, 24), t));
    word("", W / 2, 150, 84, t, 33.0, 35.9, { parts: [["Two ", C.ink], ["Rahuls", C.yellow], ["?", C.ink]] });
    word("", W / 2, 150, 84, t, 35.9, 39.4, { parts: [["Teach it once. ", C.ink], ["It remembers.", C.green]] });
    const ck = eOut(seg(t, 34.3, 34.7));
    if (ck > 0 && t < 36.2) alpha(ck * (1 - seg(t, 35.8, 36.2)), () => {
      const x = W / 2 - 430, y = 300 + (1 - ck) * 30; panel(x, y, 860, 380, "rgba(242,196,24,0.55)");
      txt("Which Rahul?", x + 36, y + 66, `600 32px ${SANS}`, C.yellow);
      [["Rahul Sharma", "rahul@example.com"], ["Rahul Verma", "rahul.verma@example.com"]].forEach(([n, e], i) => { const yy = y + 120 + i * 116, hot = i === 0 && t > 35.4;
        ctx.fillStyle = hot ? "rgba(60,207,94,0.14)" : "rgba(255,255,255,0.04)"; rr(x + 24, yy, 812, 96, 16); ctx.fill(); if (hot) { ctx.strokeStyle = C.green; ctx.lineWidth = 2; rr(x + 24, yy, 812, 96, 16); ctx.stroke(); }
        dot(x + 80, yy + 48, 28, i ? "#efe3c4" : "#d9e8dc"); txt(n[0], x + 80, yy + 58, `600 26px ${SANS}`, "#1e1e1b", "center");
        txt(n, x + 130, yy + 42, `600 28px ${SANS}`, C.ink); txt(e, x + 130, yy + 76, `22px ${SANS}`, C.ink3); });
      const k = eIO(seg(t, 34.9, 35.35)); pointer(lerp(1150, x + 520, k), lerp(1000, y + 175, k), 2.3); ring(x + 520, y + 175, t, 35.4);
    });
    const mk = eOut(seg(t, 36.1, 36.6));
    if (mk > 0) alpha(mk * (1 - seg(t, 39.0, 39.4)), () => {
      const x = W / 2 - 470, y = 360 + (1 - mk) * 30; panel(x, y, 940, 230, "rgba(60,207,94,0.55)");
      txt("People", x + 36, y + 58, `600 22px ${SANS}`, C.ink3);
      txt("“Email Rahul”", x + 36, y + 130, `600 34px ${SANS}`, C.ink);
      ctx.strokeStyle = C.ink3; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x + 300, y + 119); ctx.lineTo(x + 380, y + 119); ctx.lineTo(x + 368, y + 109); ctx.moveTo(x + 380, y + 119); ctx.lineTo(x + 368, y + 129); ctx.stroke();
      txt("rahul@example.com", x + 410, y + 130, `34px ${SANS}`, C.green);
      if (t > 36.7) check(x + 870, y + 118, 26, eBack(seg(t, 36.7, 37.0)));
      alpha(seg(t, 37.1, 37.5), () => txt("Every time. No wrong Rahul.", x + 36, y + 190, `22px ${SANS}`, C.ink2));
    });
    const pk = popIn(t, 34.5, 39.2);
    if (pk > 0.01) {
      const f = face(t, [[34.5, "thinking"], [36.6, "aha"], [37.3, "happy"]]), nod = t > 36.6 ? Math.sin((t - 36.6) * 10) * Math.exp(-(t - 36.6) * 1.8) * 16 : 0;
      const bx = 1650, by = 1130 - pk * 340 + nod;
      buddy(bx, by, { scale: 0.4, rot: (t < 36.6 ? -0.14 + Math.sin(t * 1.6) * 0.04 : 0.06), f, blink: blinkAt(t, [35.2, 38.4]) });
      if (t < 36.6) hand(bx - 71, by + 199, 1.1, -0.9 + Math.sin(t * 3) * 0.04, "point"); // finger on the chin while thinking
    }
  }],
  [39.4, 45.2, (t) => {
    // the Jonathan app
    darkField(t, 0.4);
    word("The Jonathan app", W / 2, 470, 150, t, 39.5, 41.4, { font: SERIF, weight: 400 });
    if (t > 41.0) {
      const k = eOut(seg(t, 41.0, 41.8)), push = eIO(seg(t, 41.0, 45.2));
      const side = (1 - k) * 260 + push * 40;
      shot(A["app-people"], 120 - side, 330, 820, 0.5 * k); shot(A["app-safety"], 980 + side, 330, 820, 0.5 * k);
      const cw = lerp(1080, 1160, push); shot(A["app-home"], W / 2 - cw / 2, 250 + (1 - k) * 90, cw, k);
      word("Every setting, in plain words.", W / 2, 150, 62, t, 41.6, 45.2);
    }
  }],
  [45.2, 50.2, (t) => {
    // three keys
    darkField(t, 0.35);
    word("", W / 2, 190, 84, t, 45.3, 50.2, { parts: [["Three keys. ", C.ink], ["That’s it.", C.green]] });
    const cols = [[["Alt", "J"], "type a request", 45.8], [["Alt", "K"], "just talk", 46.9], [["Esc"], "stop it, any time", 48.0]];
    cols.forEach(([keys, label, at], i) => {
      const k = eOut(seg(t, at, at + 0.4)); if (k <= 0) return;
      const cx = 380 + i * 580, ws = keys.map((s) => (s.length > 1 ? 190 : 130)), tw = ws.reduce((a, b) => a + b, 0) + (keys.length - 1) * 60;
      alpha(k, () => {
        let x = cx - tw / 2; const y = 440 + (1 - k) * 40;
        keys.forEach((s, j) => { const press = Math.max(0, Math.sin(clamp((t - at - 0.35 - j * 0.08) / 0.3) * Math.PI)); keycap(x, y, ws[j], s, press); x += ws[j];
          if (j < keys.length - 1) { txt("+", x + 30, y + 92, `600 48px ${SANS}`, C.ink3, "center"); x += 60; } });
        txt(label, cx, y + 230, `34px ${SANS}`, i === 2 ? C.yellow : C.ink2, "center");
      });
    });
  }],
  [50.2, 54.4, (t) => {
    darkField(t, 0.6);
    word("Free.", W / 2, 500, 220, t, 50.3, 51.7, { color: C.green, weight: 700 });
    word("Open source.", W / 2, 500, 200, t, 51.6, 53.0, { color: C.yellow, weight: 700 });
    word("Made for Windows.", W / 2, 500, 170, t, 52.9, 54.4, { weight: 700 });
    alpha(env(t, 50.5, 51.7, 0.3, 0.3), () => txt("Works with a free Gemini key.", W / 2, 680, `34px ${SANS}`, C.ink2, "center"));
  }],
  [54.4, 60, (t) => {
    // end card; the buddy waves goodbye
    darkField(t, 0.5);
    logoName(t, 54.5, W / 2 - 120, 440, 1);
    alpha(seg(t, 55.2, 55.7), () => txt("Talk to your PC. It does the clicking.", W / 2 - 120, 560, `34px ${SANS}`, C.ink2, "center"));
    alpha(seg(t, 55.7, 56.2), () => { txt("Free  ·  Open source  ·  Windows 10/11", W / 2 - 120, 640, `26px ${SANS}`, C.ink3, "center"); txt("github.com/SiddharthDevmurari/Jonathan", W / 2 - 120, 700, `600 30px ${SANS}`, C.green, "center"); });
    const fly = eOut(seg(t, 55.3, 56.0)), bx = lerp(2150, 1560, fly), by = lerp(260, 640, fly) + Math.sin(t * 2) * 8;
    if (fly > 0) {
      buddy(bx, by, { scale: 0.38, rot: lerp(0.6, -0.06, fly) + Math.sin(t * 2.4) * 0.03, f: face(t, [[55.3, "happy"], [57.6, "wink"], [58.4, "happy"]]) });
      if (t > 55.8) hand(bx - 150, by + 30, 1.3, -0.3 + Math.sin((t - 55.8) * 9) * 0.35 * (t < 57.6 ? 1 : Math.max(0, 1 - (t - 57.6))), "open");
    }
  }],
];

function frame(t) {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.filter = "none";
  const sc = SCENES.find(([a, b]) => t >= a && t < b) ?? SCENES[SCENES.length - 1];
  sc[2](t);
  const fo = seg(t, DURATION - 0.6, DURATION); if (fo > 0) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.filter = "none"; ctx.globalAlpha = 1; ctx.fillStyle = `rgba(0,0,0,${fo})`; ctx.fillRect(0, 0, W, H); }
}

// ------------------------------------------------------------------ soundtrack: original, made in code
function scheduleAudio(ac, out, T) {
  const master = ac.createGain(); master.gain.value = 0.8; const comp = ac.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 4; master.connect(comp); comp.connect(out);
  master.gain.setValueAtTime(0.8, T + DURATION - 1.2); master.gain.linearRampToValueAtTime(0.0001, T + DURATION);
  const nb = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); { const d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12), beat = 60 / 112;
  const env2 = (node, a, v, d) => { const g = ac.createGain(); g.gain.setValueAtTime(0.0001, a); g.gain.linearRampToValueAtTime(v, a + 0.01); g.gain.exponentialRampToValueAtTime(0.0008, a + d); node.connect(g); g.connect(master); return g; };
  const osc = (type, f, a, d, v) => { const o = ac.createOscillator(); o.type = type; o.frequency.value = f; env2(o, a, v, d); o.start(a); o.stop(a + d + 0.05); return o; };
  const noise = (a, d, f, v, type = "bandpass", q = 1) => { const s = ac.createBufferSource(); s.buffer = nb; const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; s.connect(fl); env2(fl, a, v, d); s.start(a, Math.random() * 0.5); s.stop(a + d + 0.05); };
  const whoosh = (a, v = 0.25) => { const s = ac.createBufferSource(); s.buffer = nb; const f = ac.createBiquadFilter(); f.type = "bandpass"; f.Q.value = 0.8; f.frequency.setValueAtTime(400, a); f.frequency.exponentialRampToValueAtTime(4000, a + 0.5); const g = ac.createGain(); g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(v, a + 0.25); g.gain.linearRampToValueAtTime(0, a + 0.55); s.connect(f); f.connect(g); g.connect(master); s.start(a); s.stop(a + 0.6); };
  const pop = (a, up = true) => { const o = ac.createOscillator(); o.type = "sine"; o.frequency.setValueAtTime(up ? 380 : 700, a); o.frequency.exponentialRampToValueAtTime(up ? 900 : 300, a + 0.1); env2(o, a, 0.12, 0.14); o.start(a); o.stop(a + 0.2); };
  const typing = (a, n, rate = 22) => { for (let i = 0; i < n; i++) noise(T + a + i / rate, 0.02, 3500, 0.055, "bandpass", 4); };
  const chime = (a) => { osc("sine", mtof(81), T + a, 0.5, 0.09); osc("sine", mtof(88), T + a + 0.1, 0.9, 0.09); };
  const tick = (a) => osc("sine", mtof(84), T + a, 0.2, 0.05);
  // music: Am7 Fmaj7 G Em7; soft before "Meet", a beat after, lighter in the app section, a final chord at the end card
  const chords = [[57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 67], [52, 55, 59, 64]];
  for (let i = 0; i * beat * 4 < DURATION - 1; i++) {
    const a = T + i * beat * 4, s0 = a - T, ch = chords[i % 4];
    if (s0 > 52.5) break;
    for (const n of ch) { const o = ac.createOscillator(); o.type = "triangle"; o.frequency.value = mtof(n); const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1400; o.connect(lp); const g = ac.createGain(); g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(0.028, a + 0.05); g.gain.exponentialRampToValueAtTime(0.004, a + beat * 4); lp.connect(g); g.connect(master); o.start(a); o.stop(a + beat * 4 + 0.05); }
    for (let b = 0; b < 4; b++) {
      const bt = a + b * beat, s = bt - T, full = (s > 5.8 && s < 39.4) || (s > 45.2 && s < 54.4), light = s >= 39.4 && s <= 45.2;
      if (s > 54.4) break;
      osc("sine", mtof(ch[0] - 24), bt, beat * 0.8, s > 5.8 ? 0.22 : 0.1);
      if (full) { const k = ac.createOscillator(); k.frequency.setValueAtTime(130, bt); k.frequency.exponentialRampToValueAtTime(45, bt + 0.16); env2(k, bt, 0.55, 0.28); k.start(bt); k.stop(bt + 0.3);
        if (b % 2) noise(bt, 0.14, 1800, 0.22, "bandpass", 0.7); noise(bt + beat / 2, 0.04, 8000, 0.07, "highpass"); }
      if (light || (s > 2.3 && s < 4.7)) noise(bt + beat / 2, 0.03, 6000, 0.05, "highpass");
      if (s > 17 && s < 39 && b === 3) osc("triangle", mtof(ch[2] + 12), bt + beat / 2, 0.25, 0.04); // pluck
    }
  }
  { const a = T + 54.4; for (const n of [57, 64, 67, 72, 76]) { const o = ac.createOscillator(); o.type = "triangle"; o.frequency.value = mtof(n); const g = ac.createGain(); g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(0.035, a + 0.1); g.gain.exponentialRampToValueAtTime(0.001, a + 5); o.connect(g); g.connect(master); o.start(a); o.stop(a + 5.1); } osc("sine", mtof(33), a, 2.5, 0.25); }
  // sound design
  typing(0.3, 27, 20); for (let i = 0; i < LIST.length; i++) noise(T + 2.6 + i * 0.42, 0.06, 2200, 0.12, "bandpass", 3);
  pop(T + 0.7); whoosh(T + 2.25); whoosh(T + 4.65, 0.3); osc("sine", 110, T + 4.7, 0.5, 0.35); pop(T + 4.75); whoosh(T + 5.8, 0.35); whoosh(T + 6.3, 0.3);
  osc("sine", mtof(81), T + 6.55, 1.2, 0.08); osc("sine", mtof(88), T + 6.63, 1.4, 0.06);
  whoosh(T + 7.7, 0.25); typing(8.1, 36); for (const d of [10.5, 10.9, 11.2, 11.6]) tick(d);
  whoosh(T + 12.4, 0.25); osc("sine", mtof(79), T + 12.5, 0.3, 0.06); noise(T + 14.2, 0.04, 2400, 0.3, "bandpass", 3); chime(14.4);
  whoosh(T + 16.4, 0.25); for (const d of [16.9, 17.75, 18.6]) { noise(T + d, 0.06, 2200, 0.12, "bandpass", 3); typing(d, 14, 40); }
  whoosh(T + 19.3, 0.25); typing(19.9, 60, 30);
  whoosh(T + 21.6, 0.25); typing(22.5, 23); osc("sine", mtof(76), T + 23.6, 0.3, 0.06); for (const d of [23.9, 24.2, 24.5]) tick(d); pop(T + 24.3); osc("sine", mtof(91), T + 24.55, 0.15, 0.05);
  whoosh(T + 27.6, 0.25); typing(28.0, 29); osc("sine", mtof(76), T + 29.3, 0.3, 0.06); noise(T + 30.2, 0.04, 2400, 0.3, "bandpass", 3); chime(30.7);
  whoosh(T + 32.8, 0.25); typing(33.1, 26); osc("sine", mtof(74), T + 34.3, 0.3, 0.06); pop(T + 34.5); pop(T + 34.62, false); noise(T + 35.4, 0.04, 2400, 0.3, "bandpass", 3); pop(T + 36.6); chime(36.7);
  whoosh(T + 39.4, 0.3); whoosh(T + 41.0, 0.3);
  whoosh(T + 45.2, 0.25); for (const [a, n] of [[45.8, 2], [46.9, 2], [48.0, 1]]) for (let j = 0; j < n; j++) noise(T + a + 0.35 + j * 0.08, 0.05, 1500, 0.3, "bandpass", 2);
  whoosh(T + 50.2, 0.3); osc("sine", 90, T + 50.3, 0.4, 0.3); osc("sine", 90, T + 51.6, 0.4, 0.3); osc("sine", 90, T + 52.9, 0.4, 0.3);
  whoosh(T + 55.2, 0.3); pop(T + 55.4); osc("sine", 900, T + 57.6, 0.08, 0.06);
}

window.SCENE = { W, H, DURATION, ready: prepare(), draw: frame, scheduleAudio };

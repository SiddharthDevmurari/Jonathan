// Jonathan's own pointer on a click-through overlay. It glides to where it acts on a quick, slightly
// curved path, like a hand moving a mouse. It dips with a ring when it clicks, and becomes the dot at
// the end of a caption while it types. It never follows the user's mouse.
"use strict";
const agent = document.getElementById("agent");
const ripple = document.getElementById("ripple");
const target = document.getElementById("target");
const caption = document.getElementById("caption");
const words = document.getElementById("words");
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const STATES = ["idle", "acting", "thinking", "waiting", "done", "error", "talking", "listening"];

let pos = null;    // where the tip is drawn now (overlay px)
let glide = null;  // { from, to, ctrl, t0, ms }
let typing = null; // { full, n, k, t0, per, ended, doneAt }

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const place = (p) => { agent.style.transform = `translate3d(${p.x}px, ${p.y}px, 0)`; };

function frame(now) {
  if (!glide) return;
  const g = glide, t = Math.min(1, (now - g.t0) / g.ms), e = ease(t), u = 1 - e;
  pos = { x: u * u * g.from.x + 2 * u * e * g.ctrl.x + e * e * g.to.x, y: u * u * g.from.y + 2 * u * e * g.ctrl.y + e * e * g.to.y };
  place(pos);
  if (t < 1) requestAnimationFrame(frame);
  else glide = null;
}

function glideTo(to, ms) {
  if (!pos || !ms || reduce) { glide = null; pos = to; place(pos); return; }
  const from = { ...pos }, dx = to.x - from.x, dy = to.y - from.y, d = Math.hypot(dx, dy) || 1;
  // A gentle arc through a control point beside the straight line: it bows upward either way it goes.
  const bend = Math.min(60, d * 0.12) * (dx >= 0 ? 1 : -1);
  const ctrl = { x: (from.x + to.x) / 2 + (dy / d) * bend, y: (from.y + to.y) / 2 - (dx / d) * bend };
  const running = !!glide;
  glide = { from, to, ctrl, t0: performance.now(), ms };
  if (!running) requestAnimationFrame(frame);
}

function setState(s) {
  agent.classList.remove(...STATES);
  agent.classList.add(STATES.includes(s) ? s : "idle");
}

window.jonathan.on("buddy", (b) => {
  const appearing = !agent.classList.contains("show");
  if (b.x !== undefined) {
    const to = { x: b.x, y: b.y };
    if (appearing || !pos) {
      glide = null; pos = to; place(pos);
      agent.classList.remove("pop"); void agent.offsetWidth; agent.classList.add("pop");
    } else {
      if (Math.hypot(to.x - pos.x, to.y - pos.y) > 2) endCaption(); // moving on: the arrow comes back
      glideTo(to, b.ms);
    }
  }
  setState(b.state || "idle");
  agent.classList.add("show");
  // The yellow box marks the control only while Jonathan waits for your OK on it.
  if (b.rect && b.state === "waiting") {
    const [x, y, w, h] = b.rect;
    Object.assign(target.style, { left: x - 3 + "px", top: y - 3 + "px", width: w + 6 + "px", height: h + 6 + "px" });
    target.className = "target show";
  } else if (b.state !== "waiting") {
    target.className = "target";
  }
});

window.jonathan.on("buddy-fx", (kind) => {
  if (kind !== "click") return;
  agent.classList.add("press");
  setTimeout(() => agent.classList.remove("press"), 110);
  if (reduce) return;
  ripple.classList.remove("go"); void ripple.offsetWidth; ripple.classList.add("go");
});

// ------------------------------------------------------------------ typing caption
/** The words as one line; a long text shows its last part, the way a caret reveals it. */
function tail(s) {
  return s.length > 60 ? "…" + s.slice(-59) : s;
}

function positionCaption() {
  if (!pos) return;
  const w = caption.offsetWidth, h = caption.offsetHeight;
  // The dot starts exactly where the arrow's tip was, then the words push it right.
  let left = pos.x - 19, top = pos.y - h / 2;
  left = Math.max(8, Math.min(left, innerWidth - w - 8));
  top = Math.max(8, Math.min(top, innerHeight - h - 8));
  caption.style.left = left + "px";
  caption.style.top = top + "px";
}

function typeFrame(now) {
  const t = typing;
  if (!t) return;
  const k = Math.max(0, Math.min(t.n, Math.floor((now - t.t0) / t.per)));
  if (k !== t.k) { t.k = k; words.textContent = tail(t.full.slice(0, k)); positionCaption(); }
  if (k >= t.n && t.ended) {
    if (!t.doneAt) t.doneAt = now;
    if (now - t.doneAt > 900) { endCaption(); return; }
  }
  requestAnimationFrame(typeFrame);
}

window.jonathan.on("buddy-type", (t) => {
  const full = t.hidden ? "•".repeat(Math.min(12, Math.max(4, t.length || 6))) : String(t.text || "").replace(/\s+/g, " ");
  const n = full.length;
  // About as fast as the keys go in, but never too fast to read.
  const per = reduce ? 0.0001 : Math.max(14, Math.min(34, (t.ms || n * 8) / Math.max(1, n)));
  typing = { full, n, k: -1, t0: performance.now(), per, ended: false, doneAt: 0 };
  words.textContent = "";
  agent.classList.add("typing");
  caption.classList.add("show");
  positionCaption();
  requestAnimationFrame(typeFrame);
});

window.jonathan.on("buddy-type-end", () => {
  const t = typing;
  if (!t || t.ended) return;
  t.ended = true;
  // The keys are in: finish the caption quickly instead of trailing far behind.
  const shown = Math.max(0, t.k), left = t.n - shown;
  if (left > 0) {
    const per = Math.max(3, Math.min(t.per, 280 / left));
    t.t0 = performance.now() - shown * per;
    t.per = per;
  }
});

function endCaption() {
  if (!typing && !caption.classList.contains("show")) return;
  typing = null;
  caption.classList.remove("show");
  agent.classList.remove("typing");
  setTimeout(() => { if (!typing) words.textContent = ""; }, 200);
}

window.jonathan.on("overlay-hide", () => {
  endCaption();
  agent.classList.remove("show", "pop", "press");
  target.className = "target";
  glide = null;
  pos = null;
});

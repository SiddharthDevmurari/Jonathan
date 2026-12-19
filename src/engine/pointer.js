// Jonathan's own pointer, the way Skydive does it. Jonathan never drags your mouse around.
// His orange pointer glides to the spot first; only when it arrives does the click land there.
// The hand helper's cursor jump takes about 15 ms and goes straight back, so you don't see it.
// Typing shows the words in a caption next to the pointer.
//
// Wrapping the hand means every caller gets this (the agent, skills and the app opener)
// without each of them having to remember it.
"use strict";

/** The hand, with click and scroll led by Jonathan's pointer and typing captioned. */
function withPointer(hand, getUi, { secret = () => false } = {}) {
  async function call(op, q = {}, timeoutMs) {
    const ui = getUi() || {};
    if ((op === "click" || op === "scroll") && Number.isFinite(q.x) && Number.isFinite(q.y)) {
      if (ui.buddy) ui.buddy({ x: q.x, y: q.y, state: "acting" });
      if (ui.arrive) await ui.arrive();
      if (op === "click" && ui.cursorFx) ui.cursorFx("click");
      return hand.call(op, q, timeoutMs);
    }
    if (op === "type" && q.text && ui.typing) {
      const hidden = !!secret();
      ui.typing({ text: hidden ? "" : String(q.text), length: String(q.text).length, hidden, ms: typingMs(q) });
      try { return await hand.call(op, q, timeoutMs); }
      finally { ui.typing(null); }
    }
    return hand.call(op, q, timeoutMs);
  }
  return new Proxy(hand, {
    get(target, prop) {
      if (prop === "call") return call;
      if (prop === "raw") return target;
      const v = target[prop];
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
}

/** About how long the hand takes to type it (one key event per character plus its delay). */
function typingMs(q) {
  const d = Number.isFinite(q.delay) ? q.delay : 6;
  return Math.round(String(q.text || "").length * (d + 2));
}

/** How long the pointer takes to glide a distance (DIP): quick for short hops, capped for long ones. */
function glideMs(dist) {
  if (!(dist >= 3)) return 0;
  return Math.round(Math.min(420, Math.max(170, 120 + dist * 0.2)));
}

module.exports = { withPointer, glideMs, typingMs };

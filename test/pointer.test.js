// Jonathan's own pointer (Skydive-style): it reaches the spot before the click lands, the user's mouse
// is never dragged around, and typing is captioned (never for a password field).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { withPointer, glideMs } = require("../src/engine/pointer");

function rig({ secret = false } = {}) {
  const log = [];
  const hand = {
    done: [],
    started: 0,
    start() { this.started++; return "started"; },
    async call(op, p = {}) { log.push("hand:" + op); this.done.push({ op, ...p }); return { op }; },
  };
  const ui = {
    buddy: (b) => log.push(`buddy:${b.state}@${b.x},${b.y}`),
    arrive: async () => { log.push("arrive"); },
    cursorFx: (k) => log.push("fx:" + k),
    typing: (t) => log.push(t ? `typing:${t.hidden ? "hidden" : t.text}` : "typing:end"),
  };
  return { log, hand, ui, h: withPointer(hand, () => ui, { secret: () => secret }) };
}

test("a click waits for Jonathan's pointer to arrive, then lands (the ring shows as it does)", async () => {
  const { log, hand, h } = rig();
  await h.call("click", { x: 300, y: 600, count: 1 });
  assert.deepEqual(log, ["buddy:acting@300,600", "arrive", "fx:click", "hand:click"]);
  assert.deepEqual(hand.done[0], { op: "click", x: 300, y: 600, count: 1 }, "the hand gets exactly what was asked");
});

test("scrolling goes to the spot first too, without a click ring", async () => {
  const { log, h } = rig();
  await h.call("scroll", { x: 50, y: 60, dy: 3 });
  assert.deepEqual(log, ["buddy:acting@50,60", "arrive", "hand:scroll"]);
});

test("typing is captioned while the keys go in, and ends the caption even if typing fails", async () => {
  const { log, h } = rig();
  await h.call("type", { text: "hi Rahul" });
  assert.deepEqual(log, ["typing:hi Rahul", "hand:type", "typing:end"]);

  const bad = rig();
  bad.hand.call = async () => { throw new Error("blocked"); };
  await assert.rejects(bad.h.call("type", { text: "x" }), /blocked/);
  assert.deepEqual(bad.log, ["typing:x", "typing:end"]);
});

test("a password field is never shown in the caption", async () => {
  const { log, h } = rig({ secret: true });
  await h.call("type", { text: "hunter2" });
  assert.deepEqual(log, ["typing:hidden", "hand:type", "typing:end"]);
  assert.ok(!log.join(" ").includes("hunter2"));
});

test("everything else passes straight through, and the hand's own methods still work", async () => {
  const { log, hand, h } = rig();
  await h.call("keys", { vks: [13] });
  await h.call("click", {}); // no spot: nothing to glide to
  assert.deepEqual(log, ["hand:keys", "hand:click"]);
  assert.equal(h.start(), "started");
  assert.equal(hand.started, 1);
  assert.equal(h.done, hand.done);
});

test("glides are quick for short hops and capped for long ones", () => {
  assert.equal(glideMs(0), 0);
  assert.equal(glideMs(2), 0);
  assert.ok(glideMs(40) >= 170 && glideMs(40) <= 200);
  assert.ok(glideMs(800) > glideMs(200));
  assert.equal(glideMs(5000), 420);
});

test("the agent's clicks go through the pointer (one path for every caller)", async () => {
  const { Agent } = require("../src/engine/agent");
  const seen = [];
  const hand = { async call(op, p = {}) { seen.push(op); return {}; } };
  const agent = new Agent({ hand, provider: null, store: null, index: null, ui: { arrive: async () => seen.push("arrive") } });
  await agent.hand.call("click", { x: 1, y: 2 });
  await agent.opener.hand.call("click", { x: 1, y: 2 });
  assert.deepEqual(seen, ["arrive", "click", "arrive", "click"]);
});

test("the native click keeps the user's mouse: jump, click, straight back; no slow drag by default", () => {
  const cs = fs.readFileSync(path.join(__dirname, "..", "native", "hand.cs"), "utf8");
  const click = cs.slice(cs.indexOf("static Dictionary<string, object> Click("), cs.indexOf("static Dictionary<string, object> Scroll("));
  const glide = click.indexOf('B(q, "glide", false)');
  assert.ok(glide > 0, "the old visible drag is opt-in only");
  const after = click.slice(click.indexOf("return new Dictionary<string, object>();", glide) + 10);
  assert.ok(!after.includes("MoveSmooth"), "the default click never drags the pointer");
  assert.match(after, /GetCursorPos\(out home\)/);
  assert.match(after, /Mouse\(up, 0\), MoveTo\(home\.X, home\.Y\)/, "release and return home in one batch");
  const scroll = cs.slice(cs.indexOf("static Dictionary<string, object> Scroll("));
  assert.ok(!scroll.slice(0, scroll.indexOf("// {\"vks\"")).includes("MoveSmooth"), "scrolling doesn't drag the pointer either");
});

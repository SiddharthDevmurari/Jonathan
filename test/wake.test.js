"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("node:events");
const { WakeWord, parseLine, shouldWake } = require("../src/engine/wake");

test("parses the helper's lines", () => {
  assert.deepStrictEqual(parseLine("READY en-US"), { type: "ready", culture: "en-US" });
  assert.deepStrictEqual(parseLine("HEARD 0.877 hey jonathan\r"), { type: "heard", near: false, confidence: 0.877, text: "hey jonathan" });
  assert.deepStrictEqual(parseLine("NEAR 0.468 hey jonathan"), { type: "heard", near: true, confidence: 0.468, text: "hey jonathan" });
  assert.deepStrictEqual(parseLine("ERROR no microphone found"), { type: "error", message: "no microphone found" });
  assert.strictEqual(parseLine("something else"), null);
});

test("wakes on a wake phrase, drops the weakest guesses", () => {
  const now = 100000;
  // scores measured on a laptop mic
  assert.ok(shouldWake({ type: "heard", confidence: 0.522, text: "hey jonathan" }, { now }));
  assert.ok(!shouldWake({ type: "heard", confidence: 0.282, text: "okay jonathan" }, { now }), "\"open notepad\" forced into a wake guess");
  assert.ok(shouldWake({ type: "heard", confidence: 0.696, text: "jonathan" }, { now }));
  assert.ok(shouldWake({ type: "heard", near: true, confidence: 0.468, text: "hey jonathan" }, { now }), "a near miss on the full phrase");
  assert.ok(!shouldWake({ type: "heard", confidence: 0.5, text: "jonathan" }, { now }), "the bare name needs more certainty");
  assert.ok(!shouldWake({ type: "heard", near: true, confidence: 0.03, text: "hello jonathan" }, { now }));
  assert.ok(!shouldWake({ type: "heard", near: true, confidence: 0.9, text: "jonathan" }, { now }), "a rejected bare name never wakes");
});

test("ignores the wake phrase while listening, while I speak, and right after waking", () => {
  const ev = { type: "heard", confidence: 0.95, text: "hey jonathan" };
  const now = 100000;
  assert.ok(!shouldWake(ev, { now, listening: true }));
  assert.ok(!shouldWake(ev, { now, speakingUntil: now + 2000 }), "my own voice");
  assert.ok(!shouldWake(ev, { now, lastWake: now - 1000 }), "cooldown");
  assert.ok(shouldWake(ev, { now, lastWake: now - 5000, speakingUntil: now - 1000 }));
});

test("runs the helper and calls onWake once per wake phrase", { skip: process.platform !== "win32" }, () => {
  const fake = new EventEmitter();
  fake.stdout = new EventEmitter(); fake.stdout.setEncoding = () => {};
  fake.stderr = new EventEmitter();
  const written = [];
  fake.stdin = { write: (s) => written.push(s) };
  let woke = 0; const statuses = [];
  const w = new WakeWord({ spawnFn: () => fake, onWake: () => woke++, onStatus: (s) => statuses.push(s) });
  w.start();
  fake.stdout.emit("data", "READY en-US\nHEARD 0.9 hey jon");
  fake.stdout.emit("data", "athan\nHEARD 0.9 hey jonathan\n");
  assert.strictEqual(woke, 1, "the second one is inside the cooldown");
  assert.deepStrictEqual(statuses, ["starting", "on"]);
  w.pause(); w.stop();
  assert.deepStrictEqual(written, ["pause\n", "quit\n"]);
});

"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { orbState, clickTalks } = require("../src/engine/orb");

test("the circle shows what Jonathan is doing", () => {
  assert.strictEqual(orbState({}), "idle");
  assert.strictEqual(orbState({ busy: true }), "working");
  assert.strictEqual(orbState({ busy: true, waiting: true }), "ask", "a question beats working");
  assert.strictEqual(orbState({ busy: true, listening: true }), "listening", "listening beats everything");
});

test("a click talks when idle, stops when listening, answers when asked, and never starts a second task", () => {
  assert.ok(clickTalks({}), "idle: start listening");
  assert.ok(clickTalks({ listening: true }), "listening: stop");
  assert.ok(clickTalks({ busy: true, waiting: true }), "waiting: listen for the answer");
  assert.ok(!clickTalks({ busy: true }), "working: do nothing");
});

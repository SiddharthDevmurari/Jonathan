// People rules: "darshil" always means the saved person, never a guess.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"), os = require("os"), path = require("path");
const { Store, personLine } = require("../src/engine/store");
const fresh = () => new Store(fs.mkdtempSync(path.join(os.tmpdir(), "jp-")));

test("a saved person is found by name, extra names and first name, with Hinglish words around it", () => {
  const s = fresh();
  const p = s.savePerson({ name: "Darshil Dhanani", calls: "darsh, DD", email: "darshil@example.com" });
  assert.ok(p.id);
  for (const said of ["Darshil Dhanani", "darshil", "Darshil bhai", "darsh", "dd", "darshil ko"]) assert.equal(s.findPerson(said)?.email, "darshil@example.com", said);
  assert.equal(s.findPerson("rahul"), null);
});

test("two people with the same first name: the first name alone decides nothing, full names still work", () => {
  const s = fresh();
  s.savePerson({ name: "Darshil Dhanani", email: "a@x.com" });
  s.savePerson({ name: "Darshil Shah", email: "b@x.com" });
  assert.equal(s.findPerson("darshil"), null);
  assert.equal(s.findPerson("darshil shah").email, "b@x.com");
});

test("bad input is refused with a plain reason; names can't belong to two people", () => {
  const s = fresh();
  assert.match(s.savePerson({ name: "" }).error, /name/);
  assert.match(s.savePerson({ name: "X", email: "not-an-email" }).error, /isn't an email/);
  assert.match(s.savePerson({ name: "X" }).error, /at least/);
  s.savePerson({ name: "Rahul Sharma", calls: "rahul", email: "r@x.com" });
  assert.match(s.savePerson({ name: "Rahul Verma", calls: "rahul", email: "v@x.com" }).error, /already belongs to Rahul Sharma/);
});

test("people survive a restart, can be edited and removed", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jp-"));
  const a = new Store(dir);
  const p = a.savePerson({ name: "Mummy", calls: "mom", whatsapp: "Mummy" });
  a.savePerson({ ...p, whatsapp: "Mummy ❤" });
  const b = new Store(dir);
  assert.equal(b.people.length, 1);
  assert.equal(b.findPerson("mom").whatsapp, "Mummy ❤");
  b.removePerson(p.id);
  assert.equal(new Store(dir).people.length, 0);
});

test("the AI sees people rules first, with the exact email and chat name", () => {
  const s = fresh();
  s.remember("Sign my emails as Sid");
  s.savePerson({ name: "Darshil Dhanani", calls: "darshil", email: "darshil@example.com", whatsapp: "Darshil Patel" });
  const m = s.memoryForAI();
  assert.match(m[0], /"darshil".*darshil@example\.com.*"Darshil Patel"/);
  assert.match(m[0], /never ask which Darshil/);
  assert.equal(m[1], "Sign my emails as Sid");
  assert.match(personLine({ name: "A B", calls: [], email: "a@b.co" }), /Email contact: "A B" is A B <a@b\.co>/);
});

test("memory can be edited, added and cleared from the app", () => {
  const s = fresh();
  s.remember("one");
  s.editMemory(0, "one, edited");
  s.editMemory(-1, "two");
  assert.deepEqual(s.memory, ["one, edited", "two"]);
  s.editMemory(0, "  ");
  assert.deepEqual(s.memory, ["two"]);
});

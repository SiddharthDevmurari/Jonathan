// Steps panel: the plan Jonathan is following, which step he's on, and what he's doing right now.
// Everything is set with textContent (plan text comes from the model).
"use strict";
const J = window.jonathan;
const $ = (id) => document.getElementById(id);
const hud = $("hud");

let lastH = 0;
function fit() {
  const h = Math.ceil(hud.offsetHeight + 20);
  if (Math.abs(h - lastH) > 1) { lastH = h; J.invoke("tasks-resize", h); }
}
new ResizeObserver(fit).observe(hud);

J.on("tasks", (t) => {
  if (t.hide) { hud.classList.remove("show"); return; }
  const steps = t.steps || [], n = steps.length;
  const now = Math.min(t.current || 1, n + 1);
  const state = t.state || "working"; // working | done | failed
  hud.className = "hud show " + state;
  $("orb").className = "orb " + (state === "done" ? "done" : state === "failed" ? "error" : "working");
  $("kicker").textContent = state === "done" ? "Done" : state === "failed" ? "Stopped" : `Step ${Math.min(now, n)} of ${n}`;
  $("task").textContent = t.task || "";
  $("count").textContent = `${Math.min(state === "done" ? n : now - 1, n)}/${n}`;
  $("fill").style.width = (state === "done" ? 100 : Math.round(((now - 1) / Math.max(1, n)) * 100)) + "%";
  $("foot").textContent = state === "working" ? "Esc to stop" : "";

  const ol = $("steps");
  ol.textContent = "";
  steps.forEach((text, i) => {
    const k = i + 1;
    const li = document.createElement("li");
    li.className = state === "done" || k < now ? "done" : k === now ? (state === "failed" ? "fail" : "now") : "";
    const mark = document.createElement("span"); mark.className = "mark";
    const txt = document.createElement("span"); txt.className = "txt"; txt.textContent = text;
    if (li.className === "now" && t.action) {
      const sub = document.createElement("span"); sub.className = "sub"; sub.textContent = t.action;
      txt.appendChild(sub);
    }
    li.append(mark, txt);
    ol.appendChild(li);
  });
  requestAnimationFrame(fit);
});

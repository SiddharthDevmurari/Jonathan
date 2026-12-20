// Corner button. Click the circle to start or stop listening; the small button opens the bar to type.
"use strict";
const J = window.jonathan;
const orb = document.getElementById("orb"), dock = document.getElementById("dock");
const TITLES = {
  idle: ["Talk to Jonathan", "Click and speak"],
  listening: ["Stop listening", "Listening… click to stop"],
  working: ["Jonathan is working", "Working… press Esc to stop"],
  ask: ["Answer Jonathan", "Waiting for your answer: click and speak"],
};
J.on("orb", ({ state, show }) => {
  if (show !== undefined) dock.classList.toggle("show", !!show);
  if (!state) return;
  orb.className = "cbtn " + state;
  const [label, tip] = TITLES[state] || TITLES.idle;
  orb.setAttribute("aria-label", label);
  orb.title = tip;
});
orb.addEventListener("click", () => J.invoke("orb", "talk"));
document.getElementById("type").addEventListener("click", () => J.invoke("orb", "type"));
document.getElementById("quit").addEventListener("click", () => J.invoke("orb", "quit"));
document.addEventListener("contextmenu", (e) => { e.preventDefault(); J.invoke("orb", "menu"); }); // right-click: Talk, Type, Open, Quit
// The window is see-through: only the buttons take clicks, everything else passes to the app below.
for (const el of [orb, document.getElementById("type"), document.getElementById("quit")]) {
  el.addEventListener("mouseenter", () => J.invoke("orb", "mouse-in"));
  el.addEventListener("mouseleave", () => J.invoke("orb", "mouse-out"));
}
requestAnimationFrame(() => dock.classList.add("show"));

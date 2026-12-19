// The status pill: what Jonathan is doing while you talk, without the full bar.
"use strict";
const pill = document.getElementById("pill");
const text = document.getElementById("text");
const rec = document.getElementById("rec");
const recS = document.getElementById("recS");
let recTimer = null;
window.jonathan.on("pill", (p) => {
  if (p.hide) { pill.classList.remove("show"); return; }
  if (p.text != null) text.textContent = p.text;
  pill.className = "pill show " + (p.state || "working");
  document.getElementById("orb").className = "orb " + (p.state || "working");
});
window.jonathan.on("recording", ({ on, seconds }) => {
  clearInterval(recTimer);
  rec.hidden = !on;
  if (!on) return;
  let n = 0;
  recS.textContent = `0/${seconds}`;
  recTimer = setInterval(() => { n++; recS.textContent = `${Math.min(n, seconds)}/${seconds}`; if (n >= seconds) clearInterval(recTimer); }, 1000);
});

// Answer card: short lines, "- " bullets, "1. " ranked items, **bold**. Built with DOM nodes, never innerHTML from the model.
"use strict";
const J = window.jonathan;
const $ = (id) => document.getElementById(id);
let raw = "";
// Ask for the height the whole answer needs. The card is capped to the window, so measuring the page
// would only report the current (maybe tiny) window and the card could never grow.
let lastH = 0;
function fit() {
  const card = $("card"), head = card.querySelector(".h"), body = $("body");
  const h = Math.ceil(head.offsetHeight + body.scrollHeight + 2 + 20); // borders + page padding
  if (Math.abs(h - lastH) > 2) { lastH = h; J.invoke("card-resize", h); }
}
new ResizeObserver(fit).observe(document.body);

function inline(el, text) {
  text.split(/(\*\*[^*]+\*\*)/).forEach((part) => {
    if (/^\*\*[^*]+\*\*$/.test(part)) { const s = document.createElement("strong"); s.textContent = part.slice(2, -2); el.appendChild(s); }
    else if (part) el.appendChild(document.createTextNode(part));
  });
}
function render(text) {
  const body = $("body");
  body.textContent = "";
  for (const line0 of String(text || "").split(/\n/)) {
    const line = line0.trim();
    if (!line) continue;
    const m = /^(?:([-*•])|(\d+)[.)])\s+(.*)$/.exec(line);
    if (m) {
      const row = document.createElement("div"); row.className = "li";
      const k = document.createElement("span"); k.textContent = m[1] ? "•" : m[2] + ".";
      const v = document.createElement("span"); inline(v, m[3]);
      row.append(k, v); body.appendChild(row);
    } else { const p = document.createElement("p"); inline(p, line.replace(/^#+\s*/, "")); body.appendChild(p); }
  }
}
// The text appears a few words at a time, like it is being said, then stays.
let typing = null;
J.on("card", ({ title, text }) => {
  $("title").textContent = title || "Answer";
  raw = String(text || "");
  clearInterval(typing);
  const words = raw.split(/(\s+)/);
  let n = 0;
  $("body").classList.add("streaming");
  typing = setInterval(() => {
    n = Math.min(words.length, n + 6);
    render(words.slice(0, n).join(""));
    fit();
    if (n >= words.length) { clearInterval(typing); $("body").classList.remove("streaming"); }
  }, 30);
  $("copy").textContent = "Copy";
});
$("close").onclick = () => J.invoke("card-close");
$("copy").onclick = () => { J.invoke("card-copy", raw); $("copy").textContent = "Copied"; };
document.addEventListener("keydown", (e) => { if (e.key === "Escape") J.invoke("card-close"); });

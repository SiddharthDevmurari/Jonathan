// Jonathan's talk-back box: the sentence appears as he says it, then the picks. Built with DOM nodes, never innerHTML from the model.
"use strict";
const J = window.jonathan;
const $ = (id) => document.getElementById(id);
const PLAY = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>';
const GO = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
let typing = null;
new ResizeObserver(() => J.invoke("bubble-resize", Math.ceil(document.body.scrollHeight))).observe(document.body);

function option(text, i, then) {
  const b = document.createElement("button");
  b.className = "opt";
  b.title = then === "play" ? `Play ${text}` : text;
  const n = document.createElement("span"); n.className = "n"; n.textContent = String(i + 1);
  const t = document.createElement("span"); t.className = "t";
  const m = /^(.*?)\s+[—–-]\s+(.+)$/.exec(text); // "Song — Artist"
  if (m) { t.append(m[1] + " "); const s = document.createElement("small"); s.textContent = m[2]; t.append(s); } else t.textContent = text;
  const go = document.createElement("span"); go.className = "go"; go.innerHTML = then === "play" ? PLAY : GO; // fixed icons, not model text
  b.append(n, t, go);
  b.onclick = () => J.invoke("bubble-pick", i);
  return b;
}

J.on("bubble", ({ say, title, options, then, spotify }) => {
  const box = $("bubble");
  box.classList.remove("out");
  box.style.animation = "none"; void box.offsetWidth; box.style.animation = "";
  $("title").textContent = title || "Jonathan";
  const opts = $("opts"); opts.textContent = "";
  const list = (options || []).map((o, i) => option(o, i, then));
  list.forEach((b) => opts.appendChild(b));
  const where = then === "play" ? (spotify ? " · plays on Spotify" : " · plays on YouTube") : "";
  const hint = $("hint"); hint.textContent = "";
  if (list.length) { hint.append("Say "); const b = document.createElement("b"); b.textContent = list.length > 1 ? "“the second one”" : "“yes”"; hint.append(b, " or click" + where); }
  // Words appear about as fast as they are spoken; the picks slide in after.
  clearInterval(typing);
  const words = String(say || "").split(/(\s+)/);
  let n = 0;
  const el = $("say"); el.classList.add("streaming"); el.textContent = "";
  typing = setInterval(() => {
    n = Math.min(words.length, n + 2);
    el.textContent = words.slice(0, n).join("");
    if (n >= words.length) {
      clearInterval(typing); el.classList.remove("streaming");
      list.forEach((b, i) => setTimeout(() => b.classList.add("in"), 70 * i));
    }
  }, 55);
});
J.on("bubble-corner", (c) => { const box = $("bubble"); box.classList.remove("tl", "tr", "bl", "br"); box.classList.add(c); });
J.on("bubble-hide", () => $("bubble").classList.add("out"));
$("close").onclick = () => J.invoke("bubble-close");

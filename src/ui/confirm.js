// The "asks first" card. It never takes focus from your app; click or say haan / nahi.
"use strict";
const J = window.jonathan;
const $ = (id) => document.getElementById(id);
const KIND = {
  send: ["Send message", "Send"], pay: ["Payment", "Pay"], delete: ["Delete", "Delete"], post: ["Post / submit", "Post"],
  install: ["Install / system change", "Allow"], run: ["Run a command", "Run"], account: ["Account change", "Allow"],
  close: ["Close", "Close"], action: ["Next step", "Allow"],
};
let timer = null;

new ResizeObserver(() => J.invoke("confirm-resize", Math.ceil(document.body.scrollHeight))).observe(document.body);

J.on("confirm", (req) => {
  const [title, verb] = KIND[req.kind] || KIND.action;
  const hand = !req.voiceOk;
  $("card").className = "card" + (hand ? " hand" : "");
  $("kind").textContent = (req.title || title) + (hand ? " · click to approve" : " · asks first");
  // Quote typed text separately so it can't be confused with the rest of the sentence.
  const what = $("what");
  what.textContent = "";
  const m = /^(.*?)“([\s\S]*)”(.*)$/.exec(req.summary);
  if (m) { what.append(m[1]); const q = document.createElement("q"); q.textContent = m[2]; what.append(q, m[3]); }
  else what.textContent = req.summary;
  $("why").textContent = [req.reason, req.app].filter(Boolean).join(" · ");
  const yes = $("yes");
  yes.textContent = req.yesLabel || verb;
  $("no").textContent = req.noLabel || "Cancel";
  yes.className = "btn " + (hand ? "danger" : "warn");
  $("voice").innerHTML = hand ? "click needed:<br>voice can't approve this" : 'or say <b>"haan"</b> / <b>"nahi"</b>';
  const total = req.timeoutS || 45;
  let left = total;
  clearInterval(timer);
  const arc = $("arc");
  arc.setAttribute("stroke-dashoffset", "0");
  timer = setInterval(() => {
    left -= 0.25;
    arc.setAttribute("stroke-dashoffset", (50.3 * (1 - Math.max(0, left) / total)).toFixed(1));
    if (left <= 0) clearInterval(timer);
  }, 250);
});
$("yes").onclick = () => { clearInterval(timer); J.invoke("confirm-answer", true); };
$("no").onclick = () => { clearInterval(timer); J.invoke("confirm-answer", false); };

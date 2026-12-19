// Camera preview: visible "Camera on", a short countdown, one photo, then the camera turns off.
"use strict";
const J = window.jonathan;
const $ = (id) => document.getElementById(id);
let stream = null, timer = null, sent = false;

function finish(res) {
  if (sent) return;
  sent = true;
  clearInterval(timer);
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  J.invoke("camera-frame", res);
}
function snap() {
  const v = $("v");
  if (!v.videoWidth) return finish({ ok: false, error: "The camera gave no picture." });
  const c = document.createElement("canvas");
  const k = Math.min(1, 1280 / v.videoWidth);
  c.width = Math.round(v.videoWidth * k);
  c.height = Math.round(v.videoHeight * k);
  c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
  finish({ ok: true, jpeg: c.toDataURL("image/jpeg", 0.85).split(",")[1] });
}
J.on("camera-start", async ({ seconds }) => {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  } catch (e) {
    return finish({ ok: false, error: "I can't use the camera. Check Windows Settings → Privacy → Camera. (" + e.message + ")" });
  }
  $("v").srcObject = stream;
  await $("v").play();
  let left = seconds || 3;
  $("count").textContent = `Photo in ${left}…`;
  timer = setInterval(() => {
    left--;
    if (left <= 0) { $("count").textContent = "Click!"; snap(); }
    else $("count").textContent = `Photo in ${left}…`;
  }, 1000);
});
J.on("camera-stop", () => finish({ ok: false, cancelled: true }));
$("take").onclick = snap;
$("cancel").onclick = () => finish({ ok: false, cancelled: true });

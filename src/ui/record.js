// Hidden recorder: captures the screen, crops to the asked area, records WebM, hands the bytes back to main.
"use strict";
const J = window.jonathan;
const even = (n) => Math.max(16, Math.floor(n / 2) * 2);

J.on("record-start", async ({ sourceId, seconds, crop, size }) => {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { mandatory: { chromeMediaSource: "desktop", chromeMediaSourceId: sourceId, maxWidth: size[0], maxHeight: size[1], maxFrameRate: 30 } },
    });
    const video = document.createElement("video");
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    const sx = video.videoWidth / size[0], sy = video.videoHeight / size[1];
    const [cx, cy, cw, ch] = [crop[0] * sx, crop[1] * sy, crop[2] * sx, crop[3] * sy];
    const k = Math.min(1, 1920 / cw, 1080 / ch); // never bigger than 1080p
    const canvas = document.createElement("canvas");
    canvas.width = even(cw * k);
    canvas.height = even(ch * k);
    const ctx = canvas.getContext("2d");
    const draw = () => ctx.drawImage(video, cx, cy, cw, ch, 0, 0, canvas.width, canvas.height);
    draw();
    const tick = setInterval(draw, 33);
    const type = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 5e6 });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = async () => {
      clearInterval(tick);
      stream.getTracks().forEach((t) => t.stop());
      const buf = await new Blob(chunks, { type: "video/webm" }).arrayBuffer();
      J.invoke("recorder-done", { ok: true, data: new Uint8Array(buf) });
    };
    rec.start(500);
    setTimeout(() => rec.state !== "inactive" && rec.stop(), seconds * 1000);
  } catch (e) {
    if (stream) stream.getTracks().forEach((t) => t.stop());
    J.invoke("recorder-done", { ok: false, error: String((e && e.message) || e) });
  }
});

// Renders the product video from scene.html with Electron (already a dev dependency).
//   npx electron promo/render.js stills 3,8,20      -> promo/frames/t3.png ... (quick checks)
//   npx electron promo/render.js video              -> promo/jonathan-intro.mp4 (records in real time, about 80 s)
//   npx electron promo/render.js video small        -> promo/jonathan-intro-720p.mp4 (under 10 MB, for the GitHub README)
//   npx electron promo/render.js file               -> frame by frame (smooth 60 fps however slow a frame is), WebCodecs + mp4.js
//   npx electron promo/render.js file small         -> 1280x720, 30 fps, under 10 MB
// Set SCENE=v2 to render promo/v2.html instead (output files get a "-v2" suffix).
// The window stays hidden, so nothing appears on screen and the mouse and keyboard are untouched.
const { app, BrowserWindow } = require("electron");
const path = require("path");
const fs = require("fs");

const [mode = "stills", arg = "2,8,20"] = process.argv.slice(2).filter((a) => !a.endsWith("render.js") && a !== ".");
const here = __dirname;

app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 960, height: 540, webPreferences: { backgroundThrottling: false, nodeIntegration: true, contextIsolation: false } });
  w.webContents.on("console-message", (e) => { const m = e.message || ""; if (!/Autofill|devtools/i.test(m)) console.log("[page]", m); });
  const v = process.env.SCENE ? "-" + process.env.SCENE : "";
  await w.loadFile(path.join(here, v ? process.env.SCENE + ".html" : "scene.html"));
  await w.webContents.executeJavaScript("SCENE.ready.then(() => true)");

  if (mode === "stills") {
    const out = path.join(here, "frames"); fs.mkdirSync(out, { recursive: true });
    for (const t of arg.split(",").map(Number)) {
      const url = await w.webContents.executeJavaScript(`SCENE.draw(${t}); document.getElementById("c").toDataURL("image/png")`);
      fs.writeFileSync(path.join(out, `${v ? process.env.SCENE + "-" : ""}t${t}.png`), Buffer.from(url.split(",")[1], "base64"));
    }
    console.log("stills written to", out);
  } else if (mode === "file") {
    const small = arg === "small", file = path.join(here, small ? `jonathan-intro${v}-720p.mp4` : `jonathan-intro${v}.mp4`);
    const res = await w.webContents.executeJavaScript(`(async () => {
      const fs = require("fs"), { mux } = require(${JSON.stringify(path.join(here, "mp4.js"))});
      const main = document.getElementById("c"), small = ${small}, fps = small ? 30 : 60, N = Math.round(SCENE.DURATION * fps);
      const cv = small ? Object.assign(document.createElement("canvas"), { width: 1280, height: 720 }) : main, sc = cv.getContext("2d");
      // audio: rendered offline, then AAC
      const sr = 48000, len = Math.ceil(SCENE.DURATION * sr);
      const oac = new OfflineAudioContext(2, len, sr); SCENE.scheduleAudio(oac, oac.destination, 0);
      const buf = await oac.startRendering(), L = buf.getChannelData(0), R = buf.getChannelData(1);
      const aud = []; let asc = null;
      const aenc = new AudioEncoder({ output: (c, m) => { if (m && m.decoderConfig && m.decoderConfig.description) asc = new Uint8Array(m.decoderConfig.description); const d = new Uint8Array(c.byteLength); c.copyTo(d); aud.push({ data: d, duration: 1024 }); }, error: (e) => { throw e; } });
      aenc.configure({ codec: "mp4a.40.2", sampleRate: sr, numberOfChannels: 2, bitrate: small ? 96000 : 192000 });
      for (let off = 0; off < len; off += 1024) { const n = Math.min(1024, len - off), d = new Float32Array(n * 2); d.set(L.subarray(off, off + n), 0); d.set(R.subarray(off, off + n), n);
        const ad = new AudioData({ format: "f32-planar", sampleRate: sr, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(off * 1e6 / sr), data: d }); aenc.encode(ad); ad.close(); }
      await aenc.flush();
      let peak = 0; for (let i = 0; i < len; i += 7) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
      // video: every frame drawn and encoded in order, no real-time clock
      const vid = []; let avcC = null;
      const enc = new VideoEncoder({ output: (c, m) => { if (m && m.decoderConfig && m.decoderConfig.description) avcC = new Uint8Array(m.decoderConfig.description); const d = new Uint8Array(c.byteLength); c.copyTo(d); vid.push({ data: d, ts: c.timestamp, key: c.type === "key" }); }, error: (e) => { throw e; } });
      enc.configure({ codec: "avc1.640028", width: cv.width, height: cv.height, bitrate: small ? 1.15e6 : 12e6, framerate: fps, avc: { format: "avc" }, latencyMode: "quality" });
      for (let i = 0; i < N; i++) {
        SCENE.draw(i / fps); if (small) sc.drawImage(main, 0, 0, 1280, 720);
        const f = new VideoFrame(cv, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
        enc.encode(f, { keyFrame: i % (fps * 2) === 0 }); f.close();
        while (enc.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 2));
        if (i % 20 === 0) await new Promise((r) => setTimeout(r, 0));
      }
      await enc.flush();
      for (let i = 1; i < vid.length; i++) if (vid[i].ts < vid[i - 1].ts) throw new Error("frames out of order (B-frames)");
      const step = 600 / fps;
      const out = mux({ width: cv.width, height: cv.height, timescale: 600, avcC, samples: vid.map((s) => ({ data: s.data, duration: step, key: s.key })) },
                      { sampleRate: sr, channels: 2, asc: asc || new Uint8Array([0x11, 0x90]), samples: aud });
      fs.writeFileSync(${JSON.stringify(file)}, out);
      return { frames: vid.length, audioFrames: aud.length, peak: +peak.toFixed(2), bytes: out.length };
    })()`);
    console.log("video written:", file, JSON.stringify(res));
  } else {
    const small = arg === "small", file = path.join(here, small ? `jonathan-intro${v}-720p.mp4` : `jonathan-intro${v}.mp4`);
    const res = await w.webContents.executeJavaScript(`(async () => {
      const fs = require("fs");
      const main = document.getElementById("c"), small = ${small};
      const cv = small ? Object.assign(document.createElement("canvas"), { width: 1280, height: 720 }) : main, sc = cv.getContext("2d");
      const ac = new AudioContext({ sampleRate: 48000 });
      const dest = ac.createMediaStreamDestination();
      const stream = new MediaStream([...cv.captureStream(60).getVideoTracks(), ...dest.stream.getAudioTracks()]);
      const rec = new MediaRecorder(stream, { mimeType: "video/mp4;codecs=avc1.640028,mp4a.40.2", videoBitsPerSecond: small ? (process.env.SCENE ? 2.5e6 : 0.38e6) : 16e6, audioBitsPerSecond: small ? 96e3 : 192e3 });
      const parts = []; rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
      SCENE.draw(0);
      rec.start(1000);
      const lead = 0.25, T = ac.currentTime + lead;
      SCENE.scheduleAudio(ac, dest, T);
      const t0 = performance.now() + lead * 1000;
      let frames = 0, slow = 0, last = performance.now();
      await new Promise((done) => {
        const tick = () => {
          const now = performance.now(), t = (now - t0) / 1000;
          if (now - last > 34) slow++; last = now;
          SCENE.draw(Math.max(0, t)); if (small) sc.drawImage(main, 0, 0, 1280, 720); frames++;
          // timers keep running in a hidden window (requestAnimationFrame is throttled there)
          if (t < SCENE.DURATION + 0.2) setTimeout(tick, Math.max(0, 16.6 - (performance.now() - now))); else done();
        };
        setTimeout(tick, 0);
      });
      await new Promise((r) => { rec.onstop = r; rec.stop(); });
      const buf = Buffer.from(await new Blob(parts, { type: "video/mp4" }).arrayBuffer());
      fs.writeFileSync(${JSON.stringify(file)}, buf);
      return { frames, slow, bytes: buf.length };
    })()`);
    console.log("video written:", file, JSON.stringify(res));
  }
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });

// A small MP4 writer for one H.264 video track and one AAC audio track (WebCodecs output).
// Samples are written one per chunk, the moov box goes first so players can start right away.
"use strict";

const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n) => [(n >>> 8) & 255, n & 255];
const str = (s) => [...s].map((c) => c.charCodeAt(0));
function box(type, ...parts) {
  const body = parts.flat(Infinity);
  return [...u32(body.length + 8), ...str(type), ...body];
}
const full = (type, version, flags, ...parts) => box(type, version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255, ...parts);
const MATRIX = [...u32(0x10000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x10000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x40000000)];

function stbl(entry, samples, offsets, extra = []) {
  // stts: run-length of durations
  const runs = [];
  for (const s of samples) { const last = runs[runs.length - 1]; if (last && last[1] === s.duration) last[0]++; else runs.push([1, s.duration]); }
  return box("stbl",
    full("stsd", 0, 0, u32(1), entry),
    full("stts", 0, 0, u32(runs.length), runs.map(([c, d]) => [u32(c), u32(d)])),
    ...extra,
    full("stsc", 0, 0, u32(1), u32(1), u32(1), u32(1)),
    full("stsz", 0, 0, u32(0), u32(samples.length), samples.map((s) => u32(s.data.length))),
    full("stco", 0, 0, u32(offsets.length), offsets.map(u32)));
}

// video: { width, height, timescale, avcC: Uint8Array, samples: [{ data, duration, key, cts }] }
// audio: { sampleRate, channels, asc: Uint8Array, samples: [{ data, duration }] }
function mux(video, audio) {
  const ftyp = box("ftyp", str("isom"), u32(512), str("isom"), str("iso2"), str("avc1"), str("mp41"));
  const vDur = video.samples.reduce((a, s) => a + s.duration, 0), aDur = audio.samples.reduce((a, s) => a + s.duration, 0);
  const movieDur = Math.max(Math.round((vDur / video.timescale) * 1000), Math.round((aDur / audio.sampleRate) * 1000));
  const needCtts = video.samples.some((s) => s.cts);

  const build = (vOff, aOff) => {
    const avc1 = box("avc1", [0, 0, 0, 0, 0, 0], u16(1), u16(0), u16(0), u32(0), u32(0), u32(0), u16(video.width), u16(video.height),
      u32(0x480000), u32(0x480000), u32(0), u16(1), new Array(32).fill(0), u16(0x18), u16(0xffff), box("avcC", [...video.avcC]));
    const stss = full("stss", 0, 0, u32(video.samples.filter((s) => s.key).length), video.samples.map((s, i) => (s.key ? u32(i + 1) : [])));
    const ctts = needCtts ? [full("ctts", 0, 0, u32(video.samples.length), video.samples.map((s) => [u32(1), u32(s.cts || 0)]))] : [];
    const vtrak = box("trak",
      full("tkhd", 0, 3, u32(0), u32(0), u32(1), u32(0), u32(movieDur), u32(0), u32(0), u16(0), u16(0), u16(0), u16(0), MATRIX, u32(video.width << 16), u32(video.height << 16)),
      box("mdia",
        full("mdhd", 0, 0, u32(0), u32(0), u32(video.timescale), u32(vDur), u16(0x55c4), u16(0)),
        full("hdlr", 0, 0, u32(0), str("vide"), u32(0), u32(0), u32(0), str("VideoHandler"), 0),
        box("minf", full("vmhd", 0, 1, u16(0), u16(0), u16(0), u16(0)), box("dinf", full("dref", 0, 0, u32(1), full("url ", 0, 1))),
          stbl(avc1, video.samples, vOff, [stss, ...ctts]))));
    const asc = [...audio.asc];
    const desc = (tag, bytes) => [tag, 0x80, 0x80, 0x80, bytes.length, ...bytes];
    const esds = full("esds", 0, 0, desc(3, [...u16(2), 0, ...desc(4, [0x40, 0x15, 0, 0, 0, ...u32(192000), ...u32(192000), ...desc(5, asc)]), ...desc(6, [2])]));
    const mp4a = box("mp4a", [0, 0, 0, 0, 0, 0], u16(1), u32(0), u32(0), u16(audio.channels), u16(16), u16(0), u16(0), u32(audio.sampleRate << 16), esds);
    const atrak = box("trak",
      full("tkhd", 0, 3, u32(0), u32(0), u32(2), u32(0), u32(movieDur), u32(0), u32(0), u16(0), u16(1), u16(0x100), u16(0), MATRIX, u32(0), u32(0)),
      box("mdia",
        full("mdhd", 0, 0, u32(0), u32(0), u32(audio.sampleRate), u32(aDur), u16(0x55c4), u16(0)),
        full("hdlr", 0, 0, u32(0), str("soun"), u32(0), u32(0), u32(0), str("SoundHandler"), 0),
        box("minf", full("smhd", 0, 0, u16(0), u16(0)), box("dinf", full("dref", 0, 0, u32(1), full("url ", 0, 1))),
          stbl(mp4a, audio.samples, aOff))));
    const mvhd = full("mvhd", 0, 0, u32(0), u32(0), u32(1000), u32(movieDur), u32(0x10000), u16(0x100), u16(0), u32(0), u32(0), MATRIX, new Array(24).fill(0), u32(3));
    return box("moov", mvhd, vtrak, atrak);
  };
  // first pass for the size of moov, second pass with the real sample offsets
  const zeros = (n) => new Array(n).fill(0);
  const moovSize = build(zeros(video.samples.length), zeros(audio.samples.length)).length;
  let pos = ftyp.length + moovSize + 8;
  const vOff = [], aOff = [];
  // interleave by time so playback does not jump around in the file
  const order = [];
  let vi = 0, ai = 0, vt = 0, at = 0;
  while (vi < video.samples.length || ai < audio.samples.length) {
    const takeV = ai >= audio.samples.length || (vi < video.samples.length && vt / video.timescale <= at / audio.sampleRate);
    if (takeV) { order.push(["v", vi]); vt += video.samples[vi].duration; vi++; } else { order.push(["a", ai]); at += audio.samples[ai].duration; ai++; }
  }
  for (const [k, i] of order) { const s = k === "v" ? video.samples[i] : audio.samples[i]; (k === "v" ? vOff : aOff)[i] = pos; pos += s.data.length; }
  const moov = build(vOff, aOff);
  if (moov.length !== moovSize) throw new Error("moov size changed");
  const mdatSize = pos - ftyp.length - moov.length;
  const out = new Uint8Array(pos);
  out.set(ftyp, 0); out.set(moov, ftyp.length); out.set([...u32(mdatSize), ...str("mdat")], ftyp.length + moov.length);
  let p = ftyp.length + moov.length + 8;
  for (const [k, i] of order) { const s = k === "v" ? video.samples[i] : audio.samples[i]; out.set(s.data, p); p += s.data.length; }
  return out;
}

module.exports = { mux };

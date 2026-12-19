// Plan a schedule over days or weeks ("January daily schedule to become an AI engineer"):
// the model writes it a week at a time (small, reliable calls), we check every block,
// and the result becomes ONE .ics file the user imports into Google Calendar in a single step.
"use strict";
const crypto = require("node:crypto");

const DAY = 86400000;
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDate = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const toTime = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/;

/** All dates from start to end (inclusive), as YYYY-MM-DD. */
function dates(start, end) {
  const out = [];
  for (let d = parseDate(start); d <= parseDate(end); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) out.push(ymd(d));
  return out;
}

/** Split dates into chunks of at most n days (a week per model call). */
function chunks(list, n = 7) {
  const out = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

const SCHEMA = {
  type: "object",
  properties: {
    days: {
      type: "array",
      items: {
        type: "object",
        properties: {
          date: { type: "string", description: "YYYY-MM-DD, one of the given dates" },
          theme: { type: "string", description: "The day's topic in a few words" },
          blocks: {
            type: "array",
            items: {
              type: "object",
              properties: {
                start: { type: "string", description: "HH:MM 24-hour" },
                end: { type: "string", description: "HH:MM 24-hour" },
                title: { type: "string", description: "Short event title, topic first" },
                details: { type: "string", description: "What exactly to do, 1-2 sentences" },
              },
              required: ["start", "end", "title"],
            },
          },
        },
        required: ["date", "theme", "blocks"],
      },
    },
  },
  required: ["days"],
};

function systemPrompt() {
  return [
    "You plan personal schedules (study plans, fitness plans, routines). Reply with JSON only, matching the schema.",
    "Make a realistic, progressive plan toward the user's goal: each day builds on the days before it; every 6-7 days include a review or small project day.",
    "Each day has a short theme and 1-4 time blocks. Blocks never overlap, leave at least 10 minutes between blocks, and stay inside the user's available hours.",
    "Use about the requested hours per day. Weekends: 'same' = a normal day, 'light' = about half, 'off' = no blocks at all (empty blocks list).",
    "Titles: at most 60 characters, topic first, e.g. 'Python: lists & dictionaries'. Details: 1-2 sentences saying exactly what to do and a well-known free resource by name. Never invent web addresses.",
    "Write in the user's language (Hinglish only if they wrote Hinglish, in Roman letters). Include every given date exactly once.",
  ].join("\n");
}

function chunkPrompt(req, chunk, earlier) {
  const days = chunk.map((d) => { const x = parseDate(d); return `${d} (${WEEKDAY[x.getDay()]})`; }).join(", ");
  return [
    `Goal: ${req.goal}`,
    `Whole plan: ${req.start_date} to ${req.end_date}. Plan ONLY these dates now: ${days}.`,
    `Available hours: ${req.day_start} to ${req.day_end}. About ${req.hours_per_day} hours per day. Weekends: ${req.weekends}.`,
    req.notes ? `The user also said: ${req.notes}` : "",
    earlier.length ? `Already planned (continue from here, don't repeat):\n${earlier.slice(-14).map((e) => `- ${e.date}: ${e.theme}`).join("\n")}` : "This is the start of the plan: begin with the foundations.",
  ].filter(Boolean).join("\n");
}

/**
 * Check and clean what the model wrote: dates in range, valid times inside the window, no overlaps.
 * @returns {{days:{date,theme,blocks:{start,end,title,details}[]}[]}}
 */
function normalize(raw, chunk, req) {
  const want = new Set(chunk);
  const lo = toMin(req.day_start), hi = toMin(req.day_end);
  const byDate = new Map();
  for (const d of (raw && raw.days) || []) {
    if (!d || !want.has(d.date) || byDate.has(d.date)) continue;
    const blocks = [];
    for (const b of Array.isArray(d.blocks) ? d.blocks : []) {
      if (!b || !TIME.test(String(b.start)) || !TIME.test(String(b.end))) continue;
      let s = Math.max(lo, toMin(b.start)), e = Math.min(hi, toMin(b.end));
      if (e - s < 15) continue;
      if (blocks.some((x) => s < toMin(x.end) && e > toMin(x.start))) continue; // overlaps an earlier block
      blocks.push({ start: toTime(s), end: toTime(e), title: clean(b.title, 80) || clean(d.theme, 80), details: clean(b.details, 500) });
    }
    blocks.sort((x, y) => toMin(x.start) - toMin(y.start));
    byDate.set(d.date, { date: d.date, theme: clean(d.theme, 80) || "Study", blocks });
  }
  return { days: chunk.filter((d) => byDate.has(d)).map((d) => byDate.get(d)), missing: chunk.filter((d) => !byDate.has(d)) };
}
const clean = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

/** Write the plan with the model, a week at a time. Days the model skipped are asked for once more. */
async function generate(provider, req, { signal, models, onProgress = () => {} } = {}) {
  const all = dates(req.start_date, req.end_date);
  const parts = chunks(all, 7);
  const days = [];
  let ms = 0;
  for (let i = 0; i < parts.length; i++) {
    onProgress(i + 1, parts.length);
    let todo = parts[i];
    for (let attempt = 0; attempt < 2 && todo.length; attempt++) {
      const r = await provider.generateJson({ system: systemPrompt(), text: chunkPrompt(req, todo, days), schema: SCHEMA, signal, models, timeoutMs: 60000 });
      ms += r.ms || 0;
      const n = normalize(r.data, todo, req);
      days.push(...n.days);
      todo = n.missing;
    }
    if (todo.length) throw new Error(`The AI didn't plan ${todo.join(", ")}. Try again.`);
  }
  days.sort((a, b) => (a.date < b.date ? -1 : 1));
  return { days, ms };
}

function events(days) {
  const out = [];
  for (const d of days) for (const b of d.blocks) out.push({ date: d.date, ...b, theme: d.theme });
  return out;
}

// ------------------------------------------------------------------ .ics
const esc = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const utc = (date, time) => {
  const [y, m, d] = date.split("-").map(Number), [h, mi] = time.split(":").map(Number);
  return new Date(y, m - 1, d, h, mi).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
};
/** Lines longer than 75 bytes are folded (RFC 5545), without splitting a character. */
function fold(line) {
  if (Buffer.byteLength(line) <= 75) return line;
  const out = [];
  let cur = "";
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > (out.length ? 74 : 75)) { out.push(cur); cur = ""; }
    cur += ch;
  }
  out.push(cur);
  return out.join("\r\n ");
}

function toIcs(evts, { name, now = new Date() } = {}) {
  let tz = "";
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { /* unknown */ }
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Jonathan//Schedule//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${esc(name)}`];
  if (tz) lines.push(`X-WR-TIMEZONE:${tz}`);
  for (const e of evts) {
    // The same plan imported twice updates instead of duplicating: the id comes from what the event is.
    const uid = crypto.createHash("sha1").update([name, e.date, e.start, e.title].join("|")).digest("hex").slice(0, 24);
    lines.push("BEGIN:VEVENT", `UID:${uid}@jonathan.local`, `DTSTAMP:${stamp}`, `DTSTART:${utc(e.date, e.start)}`, `DTEND:${utc(e.date, e.end)}`, `SUMMARY:${esc(e.title)}`);
    if (e.details) lines.push(`DESCRIPTION:${esc(e.details)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** A short overview for the answer card: one line per day. */
function overview(days) {
  const hours = (d) => d.blocks.reduce((s, b) => s + toMin(b.end) - toMin(b.start), 0) / 60;
  return days.map((d) => {
    const x = parseDate(d.date);
    const h = hours(d);
    const when = d.blocks.length ? `${d.blocks[0].start}–${d.blocks[d.blocks.length - 1].end}, ${Math.round(h * 10) / 10} h` : "rest day";
    return `- **${WEEKDAY[x.getDay()]} ${x.getDate()} ${MONTH[x.getMonth()]}:** ${d.theme} (${when})`;
  }).join("\n");
}

module.exports = { dates, chunks, normalize, generate, events, toIcs, overview, SCHEMA, systemPrompt, chunkPrompt, DAY };

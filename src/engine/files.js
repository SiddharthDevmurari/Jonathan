// Find a file by (fuzzy) name, the reliable way:
//   1. walk the user's own folders (Desktop, Downloads, Documents, OneDrive…), a folder hint first
//   2. ask the Windows Search index
// Only if both fail does the caller fall back to the taskbar search UI.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFile } = require("node:child_process");
const { norm } = require("./apps");

const SKIP_DIRS = /^(node_modules|\.git|\.venv|venv|__pycache__|appdata|\$recycle\.bin|site-packages|\.cache|\.npm|\.vscode|dist|build)$/i;
const EXECUTABLE = /\.(exe|msi|bat|cmd|ps1|vbs|vbe|js|jse|wsf|scr|com|lnk|reg|hta|cpl|msc|jar)$/i;

function knownFolders() {
  const home = os.homedir();
  const one = process.env.OneDrive || process.env.OneDriveConsumer || "";
  const f = {
    desktop: [path.join(home, "Desktop"), one && path.join(one, "Desktop")],
    downloads: [path.join(home, "Downloads")],
    documents: [path.join(home, "Documents"), one && path.join(one, "Documents")],
    pictures: [path.join(home, "Pictures"), one && path.join(one, "Pictures")],
    videos: [path.join(home, "Videos")],
    music: [path.join(home, "Music")],
    onedrive: [one],
  };
  for (const k of Object.keys(f)) f[k] = f[k].filter((p) => p && fs.existsSync(p));
  return f;
}

/** "desktop pe", "in downloads", "documents folder" → "desktop" | "downloads" | … */
function folderHint(text) {
  const t = String(text || "").toLowerCase();
  if (/\bdesktop\b/.test(t)) return "desktop";
  if (/\bdownloads?\b/.test(t)) return "downloads";
  if (/\bdocuments?\b|\bdocs folder\b/.test(t)) return "documents";
  if (/\bpictures?\b|\bphotos? folder\b/.test(t)) return "pictures";
  if (/\bvideos? folder\b|\bvideos\b/.test(t)) return "videos";
  if (/\bmusic\b/.test(t)) return "music";
  if (/\bonedrive\b/.test(t)) return "onedrive";
  return null;
}

/** How well a wanted file name matches a real file name. 0..1 */
function fileScore(wanted, actual) {
  const w = wanted.toLowerCase().trim(), a = actual.toLowerCase();
  if (w === a) return 1;
  const wExt = path.extname(w), aExt = path.extname(a);
  if (wExt && wExt !== aExt) return 0; // an extension was given: it must match
  const wb = norm(wExt ? w.slice(0, -wExt.length) : w), ab = norm(aExt ? a.slice(0, -aExt.length) : a);
  if (!wb || !ab) return 0;
  if (wb === ab) return 0.97;
  const wc = wb.replace(/ /g, ""), ac = ab.replace(/ /g, "");
  if (wc === ac) return 0.95;
  if (ac.startsWith(wc) && wc.length >= 4) return 0.8 + 0.1 * (wc.length / ac.length);
  const wt = wb.split(" "), at = ab.split(" ");
  if (wt.every((x) => at.includes(x))) return 0.78 + 0.1 * (wt.length / at.length);
  if (wc.length >= 5 && ac.includes(wc)) return 0.72;
  return 0;
}

const FILLER = /^(the|my|a|an|this|that|file|named|called|open|kholo|khol|do|please|pls|wo|woh|vo|wala|wali|mera|meri|desktop|downloads?|documents?|pe|par|se|me|mein|in|on|from|ki|ka|ke)$/i;

/** "the SAS NOTESS.pdf" → ["the SAS NOTESS.pdf", "SAS NOTESS.pdf", "NOTESS.pdf"]: every tail of the words, filler-only tails dropped. */
function nameVariants(raw) {
  const s = String(raw || "").trim().replace(/^["'“]|["'”]$/g, "");
  const ext = path.extname(s);
  const words = (ext ? s.slice(0, -ext.length) : s).split(/\s+/).filter(Boolean);
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const tail = words.slice(i);
    if (tail.every((w) => FILLER.test(w))) break;
    if (i > 0 && !FILLER.test(words[i - 1])) { /* still try: the user may have said extra words */ }
    out.push(tail.join(" ") + ext);
  }
  return out.length ? out : [s];
}

/** Best score of a real file name against any variant; shorter tails are slightly discounted. */
function bestScore(variants, actual) {
  let best = 0;
  variants.forEach((v, i) => { const sc = fileScore(v, actual) - (i ? 0.02 * Math.min(i, 3) : 0); if (sc > best) best = sc; });
  return best;
}

/** Walk folders breadth-first with a time and size budget. */
function walk(roots, wanted /* variants */, { maxDepth = 5, budgetMs = 2500, maxEntries = 40000 } = {}) {
  const t0 = Date.now();
  const hits = [];
  let seen = 0;
  const queue = roots.map((r) => ({ dir: r, depth: 0 }));
  const visited = new Set();
  while (queue.length && Date.now() - t0 < budgetMs && seen < maxEntries) {
    const { dir, depth } = queue.shift();
    if (visited.has(dir.toLowerCase())) continue;
    visited.add(dir.toLowerCase());
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      seen++;
      if (e.isDirectory()) {
        if (depth < maxDepth && !SKIP_DIRS.test(e.name) && !e.name.startsWith(".")) queue.push({ dir: path.join(dir, e.name), depth: depth + 1 });
        continue;
      }
      const s = bestScore(wanted, e.name);
      if (s >= 0.72) hits.push({ path: path.join(dir, e.name), name: e.name, score: s, depth });
    }
  }
  return hits;
}

/** Windows Search index (covers everything the user has indexed). */
function searchIndex(variants, timeoutMs = 6000) {
  const wanted = variants[variants.length > 1 ? 1 : 0] || variants[0];
  const base = path.basename(wanted).replace(/'/g, "''").replace(/[%_\[\]]/g, "");
  if (!base.trim()) return Promise.resolve([]);
  const script = [
    "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8",
    "$c = New-Object -ComObject ADODB.Connection; $r = New-Object -ComObject ADODB.Recordset",
    "$c.Open(\"Provider=Search.CollatorDSO;Extended Properties='Application=Windows';\")",
    `$r.Open("SELECT TOP 20 System.ItemPathDisplay FROM SYSTEMINDEX WHERE System.FileName LIKE '%${base}%' AND System.FileAttributes <> ALL BITWISE 16", $c)`,
    "while (-not $r.EOF) { $r.Fields.Item('System.ItemPathDisplay').Value; $r.MoveNext() }",
  ].join("; ");
  return new Promise((resolve) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true, timeout: timeoutMs }, (err, stdout) => {
      if (err) return resolve([]);
      const out = String(stdout).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      resolve(out.map((p) => ({ path: p, name: path.basename(p), score: bestScore(variants, path.basename(p)) })).filter((h) => h.score >= 0.72));
    });
  });
}

/**
 * @returns {Promise<{best?:object, candidates:object[], searched:string}>}
 */
async function findFile(wanted, hint) {
  const variants = nameVariants(wanted);
  const folders = knownFolders();
  const order = [];
  if (hint && folders[hint]) order.push(...folders[hint]);
  for (const k of ["desktop", "downloads", "documents", "onedrive", "pictures", "videos", "music"]) for (const p of folders[k]) if (!order.includes(p)) order.push(p);

  // 1. The hinted folder alone, shallow: the common case ("on desktop") answers in milliseconds.
  let hits = hint && folders[hint] ? walk(folders[hint], variants, { maxDepth: 1, budgetMs: 800 }) : [];
  let searched = hint ? hint : "your folders";
  // 2. All user folders, deeper.
  if (!hits.some((h) => h.score >= 0.95)) hits = hits.concat(walk(order, variants));
  // 3. The Windows Search index.
  if (!hits.length) { hits = await searchIndex(variants); searched = "your folders and the Windows search index"; }

  const byPath = new Map();
  for (const h of hits) if (!byPath.has(h.path.toLowerCase())) byPath.set(h.path.toLowerCase(), h);
  const inHint = (p) => hint && folders[hint] && folders[hint].some((f) => p.toLowerCase().startsWith(f.toLowerCase() + path.sep));
  const list = [...byPath.values()].sort((a, b) => b.score - a.score || (inHint(b.path) ? 1 : 0) - (inHint(a.path) ? 1 : 0) || (a.depth || 0) - (b.depth || 0));
  const [a, b] = list;
  let best = null;
  const direct = (p) => hint && folders[hint] && folders[hint].some((f) => path.dirname(p).toLowerCase() === f.toLowerCase());
  const hinted = list.filter((h) => direct(h.path));
  if (hinted.length > 1 && hinted[0].score - hinted[1].score >= 0.05) hinted.length = 1;
  if (a && a.score >= 0.95 && !(b && b.score >= 0.95 && !inHint(a.path))) best = a;
  else if (hinted.length === 1 && hinted[0].score >= 0.8) best = hinted[0]; // the only match in the folder they named
  else if (a && !b && a.score >= 0.8) best = a;
  if (best && list.some((h) => h !== best && h.score >= best.score - 0.005 && inHint(h.path) === inHint(best.path))) best = null; // two equally good files
  return { best, candidates: list.slice(0, 6), searched };
}

/** Shorten a path for speech/display: C:\Users\me\Desktop\a.pdf → Desktop\a.pdf */
function shortPath(p) {
  const home = os.homedir();
  return p.toLowerCase().startsWith(home.toLowerCase()) ? p.slice(home.length + 1) : p;
}

/** Pull a file request out of a sentence: "open the SAS NOTESS.pdf file located on desktop" → { name, folder } */
const EXT = "pdf|docx?|xlsx?|pptx?|txt|csv|rtf|odt|md|json|html?|png|jpe?g|gif|webp|bmp|svg|mp4|mkv|avi|mov|mp3|wav|m4a|zip|rar|7z|ipynb|py|java|c|cpp|js|ts";
function fileRequest(text) {
  const t = String(text || "").trim();
  const m = t.match(new RegExp(`^(?:please\\s+|pls\\s+)?(?:open|launch|show|start)\\s+(.+?\\.(?:${EXT}))(?=[\\s,."'”]|$)`, "i"))
    || t.match(new RegExp(`^(.+?\\.(?:${EXT}))(?=[\\s,"'”]).*?\\b(?:kholo|khol\\s*do|open\\s*karo|chalao)\\b`, "i"));
  if (!m) return null;
  return { name: m[1].replace(/^["“']|["”']$/g, "").trim(), folder: folderHint(t) };
}

module.exports = { findFile, fileScore, nameVariants, fileRequest, folderHint, shortPath, EXECUTABLE, knownFolders };

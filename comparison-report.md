# Freefall vs Jiwa: comparison report

> **What this is.** A side-by-side comparison of two open-source OpenAI Skydive alternatives, written to plan
> my own Windows-first, free-first project. **Sources:** only `free-fall-context.md` (Freefall 0.3.0, commit
> `67d3757`) and `jiwa-context.md` (Jiwa 0.5.0, commit `822228c`, plus the 0.6.0 diff), both from 18 Dec 2026.
> Section numbers like **FF§7** and **J§7** point into those files. **[opinion]** marks judgments. "Not
> documented" means the context file doesn't say, not that the feature is missing.

---

## 1. Summary

| | **Freefall** | **Jiwa** |
|---|---|---|
| In one line | A Mac-first agent platform: Python brain + native clients, streamed text commands, heavy safety and tooling | A Windows-first consumer app: one Electron process, one JSON tool, Hinglish voice, and a practical local guard |
| Best at | Architecture, safety depth, modes (dry-run/background/guide), observability, MCP, model breadth | A real Windows product (GUI, wake word, voice, overlay), Hindi/Hinglish, simple design, per-step verification |
| Worst at | Windows is terminal-only; huge and complex; confirmations break voice use on Windows | A model's invalid tool call kills the session; hands-free disables all approvals; ~25 openable apps; no logs |
| Fit for my goal **[opinion]** | The **brain and safety** to copy | The **Windows shell and UX** to copy |

---

## 2. Key facts

| | Freefall | Jiwa |
|---|---|---|
| Version (18 Dec 2026) | 0.3.0 | 0.5.0 (0.6.0 released 18 Dec) |
| License | MIT | MIT |
| Created | 15 Dec 2026 | 17 Dec 2026 |
| Stars / forks / open issues+PRs | ~29,000 / 5,000 / 1,779 | 118 / 25 / 11 |
| Languages | Python (brain), Swift (Mac), Rust (Win/Linux clients + partial brain port) | JavaScript (Electron 45), PowerShell (speech, UIA), a little Python (Linux) |
| Size | ~29.9k Python + ~25k Swift + Rust | ~23.3k JS in `app/`, plus 4.8k JS in scripts |
| Tests | ~2,000 Python tests, 226 test files, a fixture app | 693 tests (682 pass here; 9 need folders missing from the repo) |
| Processes | 2+ (brain + client) over a local WebSocket | 1 Electron app + PowerShell helpers |
| Install | Mac app; Windows MSI with embedded Python + Rust client; Linux AppImage | Windows NSIS setup / portable zip; Mac arm64 DMG |
| Signed builds | No (Gatekeeper/SmartScreen friction) | No (Smart App Control blocks it, issue #1) |
| Benchmarks published | Yes (30 fixture tasks, 12 safety checks, latencies) | No (only a cost calculator) |
| Telemetry | None | None in 0.5.0; optional GA4, off by default, in 0.6.0 |
| Relation | — | Jiwa's code contains a dev-only "Freefall" offline regression (`app/lab.py`), so its authors tested against Freefall's bridge (J§2.1) |

---

## 3. Feature matrix

✅ = has it, ◐ = partial or limited, ❌ = doesn't have it, ? = not documented.

### 3.1 Platforms and UI
| Feature | Freefall | Jiwa |
|---|---|---|
| Windows GUI app (tray, windows) | ❌ terminal client only (PR #2129 unmerged) | ✅ dashboard + floating bar + tray |
| macOS app | ✅ flagship menu-bar app | ◐ Apple silicon, ad-hoc signed, no wake word |
| Linux | ◐ AppImage terminal client (X11 + Wayland) | ◐ code exists, no Jiwa release |
| Global hotkey | ✅ Mac ⌃Space push-to-talk; ❌ Windows | ✅ Ctrl+Space (with fallbacks) opens the bar |
| Wake word | ❌ | ✅ "Hey Jiwa" offline (Windows, en-US grammar) |
| Cursor buddy / companion | ✅ Mac only (7 states, flies to the target) | ❌ (click pulse ring and pointer-logo labels only) |
| Overlay drawing (point, box, arrow, label) | ✅ Mac (Windows TODO) | ✅ label, box, line, numbered badges |
| Answer card / markdown answers | ✅ Mac | ◐ short text replies, status cards |
| Confirmation UI | ✅ countdown pill (Mac); ❌ stdin prompt on Windows (#2131) | ✅ approval sheet with target crop + exact text; voice "Allow" for low-risk steps |
| Onboarding | ✅ 6 steps incl. dry run with no key | ✅ setup window, key auto-detect, practice tasks |
| Spoken replies (TTS) | ✅ Mac | ✅ Windows System.Speech; Gemini audio in 0.6.0 |
| Theme / UI translations | ? | ✅ light/dark, many UI languages (`i18n.js`) |

### 3.2 Modes
| Mode | Freefall | Jiwa |
|---|---|---|
| Dry-run (plan, don't act) | ✅ default | ❌ (no dry run even in the CLI) |
| Background (act without moving your pointer) | ✅ Mac AX; Windows UIA with `--private` | ❌ always drives the real pointer and keys |
| Drive (real mouse and keyboard) | ✅ Mac; refused by the headless Windows client | ✅ the only mode |
| Guide (point and explain only) | ✅ | ◐ "point at X" and labels, but no separate mode |
| Private mode (one app only, fails closed) | ✅ | ❌ |
| Hands-free | ◐ only by `--no-confirm` (still asks on quit/close) | ✅ Approvals = Never, plus a prompt paragraph (skips all asking) |

### 3.3 Voice and language
| Feature | Freefall | Jiwa |
|---|---|---|
| Push-to-talk | ✅ Mac; `--voice` in the Python CLI | ✅ bar mic button and hotkey |
| Continuous / live voice | ✅ Live mode (Gemini Live, OpenAI Realtime, Qwen Omni) | ✅ Gemini Live (default), OpenAI Realtime, MiniCPM-o |
| Starts planning before you finish talking | ✅ partial transcripts + "addressed to me?" decider | ◐ live models process audio as it streams |
| On-device STT | ✅ ONNX parakeet / canary / whisper (+ whisper.cpp server) | ◐ whisper-server supported, **not shipped** in the installer |
| Hindi / Hinglish | ◐ any input language; command words stay English | ✅ Hinglish → English command layer, Hinglish replies in Latin script |
| Offline commands with no AI | ✅ instant commands (only in `serve`) | ✅ 11 wake commands + local shortcuts (open, type, scroll, tabs, numbers) |
| Barge-in (interrupt by talking) | ✅ duplex Live variant | ✅ speech interrupts the turn |

### 3.4 Perception and action
| Feature | Freefall | Jiwa |
|---|---|---|
| Screen capture | ScreenCaptureKit / Windows.Graphics.Capture / X11 / PipeWire; change-gated | `getDisplayMedia` → ≤1440 px JPEG; 1 fps exact-string dedupe in live |
| Multi-monitor | ✅ executor is multi-display aware | ❌ primary display only |
| Accessibility tree | ✅ AX / UIA / AT-SPI, element table sent as `#N` ids | ◐ UIA/AX/AT-SPI map used locally; names sent only if "Share button names" is on |
| Act by element id | ✅ `press #12`, `type #7 "…"`, stale-target check | ◐ "show numbers" → "click 5" for the user; the model clicks pixels, snapped to controls |
| Model output format | **Plain-text lines**, one command each, run as they stream | **One JSON tool** `desktop{steps[1..8]}`, native function calling or Ollama `format` |
| Coordinates | Screenshot pixels (or a 0–1000 grid for some models) | 0–1000 normalized grid |
| Streaming execution | ✅ each line runs while the model is still writing | ❌ waits for the whole tool call |
| Per-step verification | ◐ waits for the screen to change, then next turn | ✅ frame diff after each step ("changed" / "no visible change"), skips the rest if unverified |
| Stuck / repeat detection | ✅ skips a third identical attempt | ✅ repeat blocker after "no visible change" + duplicate-batch skip |
| Open apps by name | ◐ `open` only in the app client (not Windows CLI) | ◐ ~25 fixed apps; anything else fails the session |
| Human-like pointer motion | ? | ✅ curved Fitts's-law path |
| Pointer/grounding model | ✅ optional Dexter-1 pointer lane | ❌ (OCR label matching only) |
| Error on invalid model output | ◐ malformed lines are refused; stuck detector | ❌ **validation error ends the session** |

### 3.5 Safety
| Feature | Freefall | Jiwa |
|---|---|---|
| Layered gate | ✅ deny → always-confirm → risk score → floor → unknown focus | ✅ needsReview → cost kind → mode → approval binding |
| Risk from a model | ✅ decider score (with a timeout and heuristic fallback) | ❌ local word lists only; the model's `effect` can only add caution |
| Risky control names always ask | ✅ floor ("Send", "Delete", "Pay") | ✅ control's own accessibility name, multilingual incl. some Hindi |
| Enter/Space with unknown focus asks | ✅ | ✅ unknown app → "unknown"; messenger → "send"; terminal → "run" |
| Voice can't approve dangerous steps | ? (voice confirm PR unmerged) | ✅ "needs a hand" for pay/delete/run/unknown |
| Approval bound to target + re-check | ✅ stale-target check on elements | ✅ control + window + exact words + pixel-patch re-check |
| Hard deny rules | ✅ shell text, sudo-like, destructive PowerShell/Defender | ◐ prompt forbids terminal commands; paste/Enter in terminal = "run" (asks) |
| Kill switch | ✅ Esc×2; `--live` refuses to start without the hook | ✅ Esc (global), Stop button, tray, "stop" |
| Takeover pauses the agent | ✅ tagged agent events | ✅ pointer moved / typing / bar focused |
| Keys go only to the intended window | ◐ Background mode targets the app | ✅ keyboard target binding |
| Password fields | ✅ never read; **masked in frames on Mac** | ◐ skipped in the UIA map; **not masked in frames** |
| Prompt-injection rule | ✅ | ✅ (plus "untrusted" header on control hints) |
| Safety in hands-free | ✅ the floor stays unless `--no-confirm` | ❌ Approvals = Never skips every question (issue #2) |
| Fails closed | ✅ no answer in 60 s = no; no UI = deny | ✅ approval expires; patch mismatch = stop |

### 3.6 Models and cost
| Feature | Freefall | Jiwa |
|---|---|---|
| Providers | OpenAI, Anthropic, Gemini, Gemini Computer Use, OpenRouter, DeepSeek, Ollama, LM Studio, vLLM, OpenAI-compatible, Vercel, ChatGPT plan via Codex, fake demo | Gemini Live, Gemini (OpenAI-compat), OpenAI Responses + Realtime, OpenRouter (+ live), Vercel, DeepSeek, TrustedRouter, custom, Ollama, on-device Qwen3-VL-2B, MiniCPM-o, ChatGPT plan via Codex |
| Anthropic / Claude | ✅ direct API | ◐ via OpenRouter / TrustedRouter only |
| Default model | `openrouter:anthropic/claude-haiku-5.5` (paid) | Gemini Live `gemini-4-live` (free tier works) |
| Separate fast "decider" model | ✅ | ❌ |
| Bundled local model | ❌ (BYO Ollama etc.) | ✅ Qwen3-VL-2B via llama-server (from source; not in installer) |
| Local model quality | ❌ qwen2.5vl:7b failed the line grammar **[observed]** | ◐ qwen2.5vl:7b gave valid JSON but bad plans **[observed]** |
| Works on my free Gemini key **[observed]** | ✅ `gemini-3.1-flash-lite` planned WhatsApp correctly | ✅ `gemini-4-live` ~0.5–1.5 s/step; ❌ `gemini-4-neon` HTTP 429 |
| Cost guidance | ✅ $/task in benchmarks | ✅ $/hour calculator (`scripts/costs.js`) |

### 3.7 Privacy, ops and extras
| Feature | Freefall | Jiwa |
|---|---|---|
| Disclosure before first frame | ✅ one screen + "Screen → provider" indicator | ✅ per-option text in setup ("Your voice and screen go to Google") |
| Key storage | Keychain / env vars, `redact.py` | Electron safeStorage (DPAPI), env vars stripped from child processes |
| Env key overrides pasted key | ◐ doctor says "key not set" even when overridden (confusing) | ❌ silently blocks pasting **[observed]** |
| Local trace / logs | ✅ JSONL + six clocks per action, `replay`, `bench` | ❌ no logs at all |
| Diagnostics command | ✅ `doctor`, `readiness.json` | ❌ |
| MCP server | ✅ stdio + HTTP | ❌ |
| Tasks / memory | ✅ SQLite tasks, notes, per-app notes | ◐ free-text preferences only |
| Saved routines | ✅ routines (roles/labels, no coordinates) | ✅ workflows (≤8 local command lines) |
| Self-update | ✅ Ed25519-signed manifest, no downgrades | ◐ electron-updater + sha512, consent prompt, no signature |
| Wire protocol | ✅ JSON Schema, tested on 4 implementations, HMAC owner handshake | ➖ not needed (single process, IPC) |
| Offline test fakes | ✅ fakes for every OS seam + fixture app | ✅ fakes for drivers and providers |

---

## 4. Similarities

1. **Same goal and category:** talk (or type), the AI looks at the screen and operates mouse and keyboard; MIT; launched within two days of each other (Dec 2026).
2. **Model-agnostic with thin adapters:** both support OpenAI, Gemini, OpenRouter, DeepSeek, Vercel, Ollama and other OpenAI-compatible servers, and the **ChatGPT plan through the Codex CLI**.
3. **Realtime voice path:** both have a Gemini Live / OpenAI Realtime mode where one model hears you and acts through tools.
4. **Accessibility-first targeting** (AX / UIA / AT-SPI) with pixel coordinates as the fallback, and redaction of what's sent.
5. **Layered local safety** that never trusts the model alone: risky control names always ask, Enter with unknown focus is treated as risky, approvals expire, and silence means no.
6. **Takeover detection plus an Esc kill switch.**
7. **Prompt-injection stance:** screen text is untrusted data, never instructions.
8. **Instant local commands** that skip the model for common requests.
9. **Saved, replayable procedures** (Freefall routines / Jiwa workflows).
10. **No telemetry by default**, keys never in logs or errors, pinned and verified downloads.
11. **Big offline test suites built on fakes.**
12. **Same weak spots:** unsigned builds; small local vision models plan badly **[observed]**; no published real-world Windows evaluation.

## 5. Key differences

| Topic | Freefall | Jiwa | Who's better **[opinion]** |
|---|---|---|---|
| Architecture | Separate brain + per-OS native clients over a schema'd WebSocket | One Electron app | Freefall for scale; **Jiwa for a solo builder** |
| Action format | Streamed text lines | JSON tool calls | **Jiwa** (robust, schema-validated); Freefall is faster to first action |
| Speed trick | Run each line while the model writes; decider in parallel | Batch up to 8 steps, local fast paths | Freefall |
| Verification | Next turn sees the new frame | Frame diff after every step + repeat blocker | **Jiwa** |
| Windows experience | Terminal only, stdin confirmations | Full GUI, wake word, voice, overlay | **Jiwa** |
| Mac experience | Flagship app with buddy | Secondary | Freefall |
| Background mode | Yes | No | Freefall |
| Dry-run / guide modes | Yes | No | Freefall |
| Hands-free safety | Floor stays | Everything skipped | Freefall |
| Hindi / Hinglish | Generic | First-class | **Jiwa** |
| Wake word | No | Yes (offline, en-US) | Jiwa |
| Observability | Six clocks, JSONL, replay, doctor | Nothing | Freefall |
| Agent integration | MCP server | None | Freefall |
| Failure behaviour | Refuses a bad line, keeps going | Bad tool call ends the session | Freefall |
| Complexity | 3 languages, ~55k+ lines | 1 language, ~23k lines | Jiwa |
| Community | Huge, chaotic (1,779 open items in 3 days) | Tiny, two authors | — |

---

## 6. What NEITHER project has (gaps for my project) **[opinion]**

Ordered by value for my goal ("open Chrome, open WhatsApp, send hi to Rahul" on Windows, free, by voice).

| # | Missing in both | Evidence | What my project should do |
|---|---|---|---|
| 1 | **A cursor buddy on Windows** | FF buddy is Mac-only (FF§1.1); Jiwa has only a pulse ring (J§1.1) | A click-through, always-on-top overlay buddy that flies to the target, shows states (listening, thinking, acting, waiting for "yes") and speaks short status |
| 2 | **Open ANY installed app by name** | FF `open` needs the app client (FF§13.7); Jiwa ~25 fixed apps, MyASUS failed (J§13.7) | An app index from the Start menu (`Get-StartApps` AUMIDs + .lnk targets) with fuzzy and Hinglish matching ("my asus", "armoury kholo"), launched via `shell:AppsFolder` |
| 3 | **Deep links before pixels** | Only `mailto:`/URLs (FF§4) and YouTube/Google URLs (J§10) | An intent layer that tries app URI schemes and web URLs first (e.g. WhatsApp `whatsapp://send?…`, `ms-settings:` pages, `spotify:`), and the GUI only when no link exists |
| 4 | **Offline Hindi/Hinglish voice on Windows** | FF has no wake word; Jiwa wake word and dictation are en-US only (J§6.1) | A local multilingual STT on the RTX 5060 (whisper / parakeet ONNX) plus a custom wake word that also accepts Hindi phrasing |
| 5 | **Turning model mistakes into feedback, not failures** | Jiwa ends the session (J§3.4); FF refuses lines but small models still loop (FF§13.5) | Return every validation error as a tool result with a hint ("app not in index; try search"), with a retry budget and a "say what went wrong" message to the user |
| 6 | **Free-tier aware model routing** | FF default is paid; Jiwa hit HTTP 429 on `gemini-4-neon` (J§13.9) | Detect 429/quota, fall back across free models (Live → flash-lite → local Ollama), show "Using fallback model" |
| 7 | **Recipient / content check for messages** | Both ask before "send" but neither checks *who* gets it | Before sending, read the open chat's title via UIA/OCR and confirm "Rahul ko 'hi' bhejun? haan/nahin" by voice; refuse if the name doesn't match |
| 8 | **Personal knowledge (contacts, aliases, habits)** | FF has notes, Jiwa has free-text preferences | A small local memory: "Rahul = Rahul Sharma on WhatsApp", favourite apps, preferred browser, with opt-in, stored locally |
| 9 | **Real Windows app evaluation suite** | FF benchmarks are 30 simulated fixture tasks; Jiwa has none | A repeatable eval set on real apps (Chrome, WhatsApp, Explorer, Settings, Store apps), run in dry-run and live; publish success, safety, latency per free model |
| 10 | **Password masking in frames on Windows** | FF masks on Mac only; Jiwa doesn't mask (J§7) | Black out UIA password fields (and known secret apps) in every frame before upload; send no frame if unsure |
| 11 | **Signed Windows builds** | Both unsigned | Plan code signing early (SignPath for OSS or Azure Trusted Signing) |
| 12 | **Hindi/Indic safety vocabulary** | Jiwa has few Hindi words (issue #2); FF lists none | Risk words in Hindi, Hinglish and Devanagari ("bhejo", "delete karo", "pay karo", "bhugtan") with tests |
| 13 | **Undo / action timeline** | Neither documents undo; FF has replay of logs | A visible step timeline with "undo last" where possible (Ctrl+Z, close the opened app, delete the draft) |
| 14 | **A GUI-grounding model that runs well on an 8 GB GPU** | FF's pointer lane is optional and external; Jiwa ships Qwen3-VL-2B but it's weak | Combine UIA element ids (no grounding needed) with a small GUI-grounding VLM only for non-accessible apps, tested on my RTX 5060 |
| 15 | **Scheduled or proactive tasks** | Not documented in either | Later: "har subah 9 baje mail check karo" style scheduled routines, always under the same safety gate |

---

## 7. Recommended combination for my project **[opinion]**

| Area | Take from | Why |
|---|---|---|
| App shell (tray, bar, dashboard, overlay, wake word, status cards) | **Jiwa** | Already a working Windows product |
| Action format | **Jiwa's JSON tool**, plus Freefall's `#N` element ids | Robust parsing + accessibility-first targeting |
| Execution loop | **Jiwa's guard** (aim → bind target → patch re-check → act → verify → repeat blocker) | Strong per-step verification |
| Speed | **Freefall's** instant commands + start-before-you-finish voice + decider | Lowest latency |
| Modes | **Freefall's** dry-run, background (UIA patterns), guide, private | Safety and "don't steal my mouse" |
| Safety gate | **Freefall's** layers and floor + **Jiwa's** cost classifier and "needs a hand" | Floor that survives hands-free; local, explainable risk |
| Confirmations | Jiwa's approval sheet + voice "haan/nahin", never stealing focus | Fixes Freefall #2131 |
| Hinglish | **Jiwa's** command layer, romanizer and reply rule | Built for my users |
| Observability | **Freefall's** JSONL trace, six clocks, `doctor` | Jiwa had nothing to debug with **[observed]** |
| Integration | **Freefall's** MCP server | Lets Claude Code / other agents drive it |
| Updates and supply chain | **Freefall's** signed updates and exact pins | Safer than Jiwa's unsigned path |
| New (in neither) | Section 6: buddy, app index, deep links, offline Hindi voice, errors-as-feedback, free-model fallback, recipient check, memory, real eval | My differentiators |

---

## 8. Caveats

- Both projects were 1–3 days old when read; facts may already have changed.
- Freefall was not run on this PC beyond the CLI (no Rust client built); Jiwa was run and dry-run tested. Hands-on
  claims come from each context file's §13.
- "Not documented" (?) items may exist in code I didn't read.

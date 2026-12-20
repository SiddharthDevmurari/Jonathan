<p align="center">
  <img src="docs/media/hero.svg" width="100%" alt="Jonathan: talk to your PC, it does the clicking. A request typed in Hinglish, the steps ticked off, and a 'Send hi to Rahul Sharma?' card answered with yes.">
</p>

<p align="center">
  <img alt="Windows 10 and 11" src="https://img.shields.io/badge/Windows-10%20%7C%2011-3ccf5e?style=flat-square&labelColor=14150f">
  <img alt="Version 0.5.1" src="https://img.shields.io/badge/version-0.5.1-f2c418?style=flat-square&labelColor=14150f">
  <img alt="Runs on a free Gemini key" src="https://img.shields.io/badge/AI-free%20Gemini%20key-3ccf5e?style=flat-square&labelColor=14150f">
  <img alt="Speaks English, Hindi and Hinglish" src="https://img.shields.io/badge/speaks-English%20%C2%B7%20%E0%A4%B9%E0%A4%BF%E0%A4%82%E0%A4%A6%E0%A5%80%20%C2%B7%20Hinglish-ef5444?style=flat-square&labelColor=14150f">
  <img alt="143 tests passing" src="https://img.shields.io/badge/tests-143%20passing-b9bbad?style=flat-square&labelColor=14150f">
  <img alt="MIT license" src="https://img.shields.io/badge/license-MIT-b9bbad?style=flat-square&labelColor=14150f">
</p>

<p align="center">
  <a href="https://github.com/SiddharthDevmurari/Jonathan/releases/download/v0.5.1/Jonathan-Setup-0.5.1.exe"><img alt="Download Jonathan for Windows (Jonathan-Setup-0.5.1.exe)" src="https://img.shields.io/badge/Download%20for%20Windows-Jonathan--Setup--0.5.1.exe-3ccf5e?style=for-the-badge&labelColor=14150f"></a>
  <br><sub>Windows 10/11, 64-bit · 119 MB · free</sub>
</p>

<p align="center">
  <a href="https://github.com/SiddharthDevmurari/Jonathan/releases/latest"><b>Download</b></a> ·
  <a href="https://youtu.be/2OsUJ-_bO98"><b>Watch on YouTube</b></a> ·
  <a href="#what-you-can-say">What you can say</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#safety-built-in">Safety</a> ·
  <a href="#the-jonathan-app">The app</a>
</p>

**Jonathan** is a free, open-source desktop agent for Windows. You say what you want (or type it), and Jonathan
does it on your screen: opens any app, clicks, types, searches, writes and sends. It understands **English, हिंदी and
Hinglish**, it runs on a **free Gemini key**, and it **always asks before anything you can't take back**.

> "WhatsApp kholo aur Rahul ko hi bhejo" → opens WhatsApp, finds Rahul, types "hi", and asks *Send "hi" to Rahul Sharma?*

## See it in 60 seconds

<p align="center">
  <a href="https://youtu.be/2OsUJ-_bO98">
    <img src="docs/media/preview.webp" width="820" alt="Clips from the Jonathan video: the logo, the confirm-before-send card, an inbox answer, and the 'which Rahul?' question.">
  </a>
</p>

<p align="center">
  <a href="https://youtu.be/2OsUJ-_bO98"><img alt="Watch on YouTube" src="https://img.shields.io/badge/Watch%20on-YouTube-ef5444?style=for-the-badge&labelColor=14150f"></a>
  <br>
  <a href="docs/media/jonathan-intro.mp4">MP4 (720p)</a> ·
  <a href="https://github.com/SiddharthDevmurari/Jonathan/releases/download/v0.3.0/Jonathan-intro-1080p.mp4">1080p download</a>
</p>

## The Skydive alternative for Windows

OpenAI's Skydive showed what a computer-use agent can feel like: you talk, it clicks. But it runs only on macOS and needs
a paid ChatGPT plan. Jonathan brings the same idea to **Windows**, for **free**, in **English, हिंदी and Hinglish**, with
its code open for anyone to read.

| | **Jonathan** | OpenAI Skydive | Freefall |
|---|---|---|---|
| Windows | **Full app**: tray, hotkeys, voice, pointer, confirm cards | No (macOS only) | Terminal preview: no tray, hotkey, overlay or voice |
| macOS | No | Yes | Yes (Apple silicon app) |
| Price | **Free** (free Gemini key) | ChatGPT Pro, from $100/month | Free with your own model key |
| Open source | **Yes, MIT** | No | Yes, MIT |
| AI models | Gemini (default), Claude, OpenAI, OpenRouter after a test; local planner via Ollama | OpenAI only | Many providers and local models |
| Hindi and Hinglish | **Built in**: commands, voice and replies | Not advertised | Any language in, English commands |
| Asks before send, pay, delete | Yes, and voice can't approve money, deletes or commands | Not stated | Yes |
| Your mouse while it works | **Stays put**: Jonathan has its own pointer | Its own pointer | Moves your pointer in Drive mode; Background mode on Mac |
| Install | One `.exe`, no admin rights | Built into ChatGPT for Mac | Mac app; Windows MSI plus terminal client |

<sub>Compared from each project's public pages and docs in December 2026. Where Jonathan is behind today: no macOS
version, no realtime voice yet (push-to-talk, the corner button and "Hey Jonathan"), and the installer isn't code-signed yet.</sub>

### Measured, not claimed

| Test (free Gemini key, `gemini-3.1-flash-lite`) | Result |
|---|---|
| Everyday README phrases done with **no AI call** | **18 of 18**, understood in 8 µs |
| **Planner exam**: 10 real requests split into steps | **9 of 10** right, 1.6 s median, every safety case passed |
| **Doer exam**: 19 screens, right first action, unsafe ones refused | **19 of 19**, 1.4 s median, every safety case passed |

<sub>Measured 20 December 2026. The exams check decisions on fixed screens; whole tasks on a real desktop are tracked
separately. Method, the one miss, and how to re-run it (`npm run bench`): [BENCHMARKS.md](docs/BENCHMARKS.md).</sub>

## Get started

| Step | |
|---|---|
| **1. Download** | [**Download `Jonathan-Setup-0.5.1.exe`**](https://github.com/SiddharthDevmurari/Jonathan/releases/download/v0.5.1/Jonathan-Setup-0.5.1.exe) (one click) and run it. No admin rights needed. |
| **2. Add a free key** | Jonathan opens by itself. Paste a free Gemini key from [aistudio.google.com/apikey](https://aistudio.google.com/apikey). It is stored encrypted with your Windows account. |
| **3. Ask** | Click the **Jonathan button** in the bottom-right corner and speak, or press <kbd>Alt</kbd>+<kbd>K</kbd> to talk and <kbd>Alt</kbd>+<kbd>J</kbd> to type. <kbd>Esc</kbd> stops it at any time. |

Jonathan then lives in the tray (bottom-right, near the clock). After a restart, open it from the Start menu, or turn on
**Start with Windows** in the app's Safety & privacy page and it will be waiting in the tray. If another app already uses the shortcuts, Jonathan uses
<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>J</kbd> / <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>K</kbd> instead.

**Closing the window doesn't quit Jonathan:** it keeps running so the shortcuts, the corner button and "Hey Jonathan"
work. To quit it completely, use any of these:

- **Quit Jonathan** at the bottom of the Jonathan app's sidebar
- the small **power button** next to the corner button (or right-click the corner button → Quit Jonathan)
- **Quit Jonathan** in the message that appears when you close the window
- right-click the Jonathan icon near the clock → Quit Jonathan. If you can't see the icon, Windows has hidden it:
  Settings → Personalization → Taskbar → Other system tray icons → turn Jonathan on

<details>
<summary><b>Installer or portable? And the "Windows protected your PC" message</b></summary>

| File | What it is |
|---|---|
| `Jonathan-Setup-x.y.z.exe` | **Installer** (recommended). Per-user, you can pick the folder. Adds Start-menu and desktop shortcuts. |
| `Jonathan-Portable-x.y.z.exe` | Runs without installing. Settings still live in `%APPDATA%\Jonathan`. |

The app isn't code-signed yet, so Windows SmartScreen may say *"Windows protected your PC"*. Click **More info → Run anyway**.
On PCs with **Smart App Control** turned on, unsigned apps are blocked completely until signing is set up. Free signing
through SignPath Foundation has been applied for: see the [code signing policy](CODE_SIGNING_POLICY.md).
</details>

## What you can say

| Say | What Jonathan does |
|---|---|
| **"my asus kholo"**, "open vs code", "calculator wala app" | Opens **any installed app** by a fuzzy or Hinglish name, switches to it if it's already open, or opens its website if it isn't installed. If it can't place the name, it uses the taskbar search, reads the top result and opens it only if it really matches. |
| **"WhatsApp kholo aur Rahul ko hi bhejo"** | Finds the chat, types the message and asks *"Right person?"* first. Say no and it asks for the exact chat name and remembers it. |
| **"draft a mail to Rahul asking when he's free tomorrow"** | Opens a Gmail draft with a subject and a full, polite body, in the account you already use. If several Rahuls match, you pick one and it remembers. "Send…" asks before it clicks Send. |
| **"what should I prioritize right now?"** | Reads your inbox as text and shows a ranked answer card beside Gmail. Nothing is clicked. Also "summarize this page", "any important mail?" |
| **"ask him how his health is"** | Remembers the conversation: *him* = the person from your last task, on the same app. It writes the message and shows it before sending. "new topic" clears this. |
| **"which Beatles song should I listen to?"** | **Talks back**: a box opens beside its pointer, it says a short answer with 3 to 5 picks. "the second one" or "ok, Let It Be" plays it in Spotify (if installed) or on YouTube. |
| **"open notepad and write my to-do list"** | Opens a new tab and pastes the whole text. It writes the text itself if you only described it. Also Sticky Notes and OneNote. |
| **"open the resume.pdf on desktop"** | Finds files by name in your folders and the Windows index, never a web search. If several match: *"1, 2, or say doosra wala"*. |
| **"volume 40"**, "battery kitni hai", "dark mode on", "naya tab" | **Instant commands**: about 1 ms, no AI call at all. |
| **"make the January daily schedule for me to become an AI engineer"** | Plans it a week at a time, shows it, asks, then puts every session in Google Calendar: straight through Google if you signed in, otherwise as **one** calendar file it imports. |
| **"upload resume.pdf to drive"**, "resume.pdf drive pe upload karo" | Uploads it into a Jonathan folder in your Google Drive. Also "make a Google Doc called Trip plan", rename, move, share (asks first) and bin (asks first). |
| **"screenshot this chart and paste it in a mail to Leah"** | Captures a window, element or region to Pictures **and** the clipboard, then attaches or pastes it. |

<details>
<summary><b>Apps it knows deeply: one tool call does the whole job</b></summary>

For these apps Jonathan takes a direct route (a link, a Windows API, the file system) instead of many clicks guessed
from screenshots. That's faster, and it gets it right more often.

| App | What you can say | How it's done |
|---|---|---|
| Google Maps (in Chrome) | "cafes near me", "Gateway of India map pe dikhao", "andheri station ka rasta" | Maps search and directions links; it reads the answer off the screen |
| Google Calendar | "aaj ka schedule kya hai", "add a meeting tomorrow at 4 pm called Sprint review" | signed in: Google's Calendar API, so events are added and read exactly, with no clicking. Otherwise day, week and search links, and new events open **filled in** (you see it, then Save) |
| Google Drive | "upload resume.pdf to drive", "make a Google Doc called Trip plan", "share trip plan with Rahul" | signed in: Google's Drive API for the files Jonathan put there (a Jonathan folder). Your other Drive files: in the browser, on screen |
| YouTube, YouTube Music, Spotify | "play believer on spotify", "kesariya youtube pe chalao", "pause", "next song" | search links (or the Spotify app); media keys for play, pause, next |
| Windows settings | "volume 40", "brightness 70", "dark mode on", "battery kitni hai", "bluetooth off" | exact volume (Core Audio), brightness (WMI), theme (registry, applied live), battery; Settings pages for toggles |
| Files and folders | "desktop pe Projects naam ka folder banao", "zip report.pdf", "move report.pdf to documents" | the file system directly; **delete goes to the Recycle Bin and asks you first (by click)** |
| Notepad, Sticky Notes, OneNote | "write Buy milk in notepad", "make a note: call mom at 6" | a new tab, note or page, with the whole text pasted |
| VS Code, Cursor, Antigravity | "open Jonathan in cursor" | finds the project folder and opens it in the editor |
| Claude (app or claude.ai) | "ask claude what a closure is", "Claude se pucho React kya hai" | opens a new chat, pastes the question, sends it, can read the answer back |
| Gmail | "show unread emails", "find emails from rahul", compose and send | view and search links in the account you already have open |
| Chrome, Edge, WhatsApp, File Explorer | tabs, sites, search, "Right person?" sending | it reads the tabs of your open browsers (even minimized ones) and reuses an open WhatsApp Web tab |
</details>

<details>
<summary><b>More abilities: capture, record, attach, camera, rewrite, your own approve words</b></summary>

| Say | What happens |
|---|---|
| "record 5 seconds of this window and send it to Kate" | records 1 to 30 s as WebM in Videos\Jonathan. A red **REC** pill is on the whole time |
| "attach my resume.pdf" / "attach it" | clicks Gmail's Attach files (or uses any Open dialog) and picks the file; "it" = the last capture or recording |
| "look through my camera, what does this label say?" | **asks first**, shows a preview with "Camera on", takes one photo, turns the camera off, shows the answer |
| "fix the grammar in this letter", "add error handling to this function" | copies the text out, a writing model rewrites it, pastes it back in one go. Ctrl+Z undoes it. Refuses terminals and password fields |
| "from now on when I say bhej do, send it" | your own approve words. They only approve a card that's **already waiting** (never pay, delete or commands), and you can remove them in Settings |
| "add milk and bread to my Amazon cart" | adds to the cart and shows the list with the total. **Never checks out or pays**: that's your click |

Quick jobs use the fast model; code, long documents and camera photos use Gemini 3.5 Flash first (and fall back to
the fast model when Google is busy). File changes stay inside your own folders, deletes go to the Recycle Bin only,
a calendar event with guests asks before invitations are sent, and sharing a Drive file asks first.
</details>

## Feels like Skydive

- **Its own pointer, not yours.** Jonathan has an orange pointer that glides to what it clicks and dips with a ring
  as the click lands. **Your mouse stays where you left it.** While it types, the pointer becomes a dot at the end
  of a caption of the words (never the text of a password field).
- **Steps in the corner.** When a task has two or more steps, a small panel in the bottom-right shows the plan and
  ticks each step off, so you never have to open the bar to see what's happening. It moves to the other corner if
  Jonathan needs to click underneath it.
- **Status pill.** When you talk, a pill at the top shows what it heard and what it's doing ("Listening…",
  "Writing your plan: week 2 of 5", "Done").
- **The corner button.** Jonathan's logo sits in a small circle at the bottom right of your screen. Click it and
  speak; click again to stop. It tells you what Jonathan is doing at a glance: plain when idle, a **green ring** while
  it listens, a **turning yellow arc** while it works, and a **steady yellow ring** when it waits for your answer.
  The small keyboard button beside it opens the bar for typing. Jonathan never starts listening by itself after a
  task, so the mic is only on when you ask. (It hides if Jonathan needs to click underneath it, and you can turn it
  off on the Voice page.)

  <img src="docs/media/corner-button-states.png" width="560" alt="The corner button in four states: idle, listening with a green ring, working with a yellow arc, waiting for an answer with a yellow ring">

- **"Hey Jonathan."** Turn it on in the app's Voice page, then just say it: a soft chime, and it's listening.
  Windows' own speech recognizer hears the wake phrase on your PC, offline; nothing is recorded or sent until then.
- **Follow-ups, if you want them.** Turn on "Listen after a task" and it listens 8 seconds after a spoken task:
  "keep scrolling", "now open the first one". Off by default.
- **Answers beside the window.** Answer cards open next to the app they're about and grow to fit long answers,
  with Copy and Close (or Esc).

## How it works

<p align="center">
  <img src="docs/media/flow.svg" width="100%" alt="How Jonathan works: 1 you ask, 2 it plans, 3 it looks, 4 it acts, 5 it checks. Esc or moving your mouse stops it at once.">
</p>

Two AI models share the work. A **planner** reads your request plus what's open on the PC, splits it into short
steps, and asks you first if something essential is missing. A **doer** looks at the screen and a numbered list of
the buttons and fields (read through Windows UI Automation), acts step by step, and checks after every action that
the screen really changed. Mistakes the model makes (a wrong element number, an unknown key) go back to it as
feedback, never as a crash.

<details>
<summary><b>Inside the code</b></summary>

```
Electron main (src/main)  ── tray, hotkeys, bar, pointer overlay, steps panel, talk box, confirm card, voice, key storage,
  │                          and the Jonathan app window (src/ui/home.*)
  └─ Agent (src/engine/agent.js) ── plan once → look → decide → validate → safety gate → act → verify → repeat
       ├─ planner.js      second model: request + open windows + browser tabs → steps and questions
       ├─ instant.js      local English/Hinglish commands, no model call
       ├─ apps.js         Start-menu index + fuzzy match + switch / launch / website / taskbar-search fallback
       ├─ files.js        find files by fuzzy name in your folders + the Windows index
       ├─ tools.js        the model's actions (open_app, open_url, click, type_text, press_keys, scroll, talk, ask_user, done…)
       ├─ skills.js + skill-runner.js   one-step skills: maps, calendar, media, system, files, write_note, code_editor,
       │                                ask_claude, gmail, plan_schedule, capture, record, attach_file, look_camera,
       │                                edit_text, standing_rule, drive
       ├─ google.js       optional Google sign-in (loopback + PKCE, no server): Calendar, Drive, sync file
       ├─ sync.js         what syncs across PCs, and how two copies merge
       ├─ talk.js         talk-back picks ("the second one") → play on Spotify or YouTube
       ├─ pointer.js      Jonathan's own pointer leads every click; your mouse is never dragged
       ├─ safety.js       deny / confirm / allow, with a floor that hands-free can't switch off
       ├─ store.js        settings, memory, people rules, recent tasks (all local)
       ├─ providers/      gemini.js (default), claude.js, openai-compat.js (OpenAI, OpenRouter), ollama.js (local planner)
       ├─ ai-test.js      the test a non-Gemini service must pass before Jonathan uses it
       ├─ doer-exam.js    19 fixed screens with checks on the model's tool choices
       └─ hand.js ⇄ native/hand.cs   long-lived PowerShell + C# helper: screenshots, UI Automation, SendInput, TTS
```

The key list in the prompt is generated from the same table the validator uses, so the two can't disagree.
</details>

## Safety, built in

- **Asks first** before sending, paying, deleting, posting, sharing, installing, running terminal commands or changing
  accounts. This holds in hands-free mode too.
- **Money, deletion, commands and installs need a click.** Voice can't approve them, because a video playing could say "yes".
- The confirmation card appears next to the target and never steals focus.
- Never types into password fields, and password fields are **blacked out in every screenshot** before it leaves your PC.
- Refuses dangerous terminal commands (`rm -rf`, `Remove-Item -Recurse`, `format`, Defender changes…).
- Text on screen is treated as data, never as instructions (prompt-injection defence).
- **Move the mouse and it stops**; you're in charge. **Esc** always stops it.
- The same action is never tried a third time, and a step with no visible effect is never repeated blindly.
- Jonathan's own windows are hidden from its screenshots.
- **Practice mode** plans everything and clicks nothing.

**What leaves your PC:** only while Jonathan is working on a request, a screenshot of the active screen, the names of
its buttons, and your voice command go to the AI service you chose (Google Gemini unless you picked another). Nothing
is sent while it's idle. There is no telemetry and no Jonathan server. If you sign in with Google, that goes only between
your PC and Google. The activity log stays on your PC in `%APPDATA%\Jonathan\traces`.
Full details: [PRIVACY.md](PRIVACY.md).

## The Jonathan app

The bar (<kbd>Alt</kbd>+<kbd>J</kbd>) is for asking. The **Jonathan app** (tray → Open Jonathan) is where you set it
up and look back. It opens by itself on first run.

<table>
  <tr>
    <td width="50%"><img src="docs/media/app-home.png" alt="Jonathan app home: a greeting, an ask box, suggestions and recent tasks"></td>
    <td width="50%"><img src="docs/media/app-people.png" alt="People and memory page with saved people, the names you call them, their email and WhatsApp chat"></td>
  </tr>
  <tr>
    <td><b>Home.</b> Ask box, suggestions, a setup checklist and your recent tasks.</td>
    <td><b>People & memory.</b> Teach it once: "email Rahul" always goes to the address you saved, no wrong Rahul.</td>
  </tr>
  <tr>
    <td><img src="docs/media/app-ai.png" alt="AI and keys page: Google Gemini recommended, other services must pass a test first"></td>
    <td><img src="docs/media/app-safety.png" alt="Safety and privacy page: ask before risky steps, hands-free or every step, practice mode, standing rules"></td>
  </tr>
  <tr>
    <td><b>AI & keys.</b> Gemini first and recommended. Other services must pass a test with your key first.</td>
    <td><b>Safety & privacy.</b> How careful it is, practice mode, your approve words, and what leaves your PC.</td>
  </tr>
</table>

Also: **Google account** (sign in for Calendar, Drive and sync; see below), **What I can do** (every feature with examples; click one to try it in practice mode), **Voice** (talk
shortcut, corner button, "Hey Jonathan", microphone test, follow-ups, spoken replies, reply language) and **Activity** (past tasks with their plans
and timings, plus "Copy diagnostics").

## Google account (optional)

Jonathan works fully without any account. Signing in with Google adds three things, and you choose each one on
Google's own consent screen:

| | What it adds | What Jonathan can see |
|---|---|---|
| **Calendar** | Add and read events through Google's API: exact, about a second, no clicking. Study plans go in event by event. | Your calendar events, only when you ask. Inviting other people asks you first. |
| **Drive** | Upload files from your PC, make Google Docs, rename, move, share (asks first) and bin (asks first). | Only the files Jonathan itself put in your Drive. Your other files are handled in the browser, on screen, when you ask. |
| **Sync across PCs** | Your safety choices, standing rules, memory and people follow you to your other PCs. | One hidden Jonathan file in your own Drive. Keys never sync. |

There is **no server and no database**: Google's sign-in page opens in your browser, and the sign-in is kept on your PC,
encrypted with your Windows account. Sign out removes Jonathan's access at Google too. Gmail stays on screen as before.

> **Status:** the code is in 0.5.0, but the installer doesn't have Jonathan's Google client yet, so the Google account
> page says "Not available in this copy". It turns on in a later installer once the Google app is set up and reviewed.
> If you build from source, you can use your own free Google client today: [docs/google-sign-in.md](docs/google-sign-in.md).
> Drive on screen (in the browser) works now without signing in.

## AI services

**Gemini is the recommended service:** it's free, the fastest, includes voice, and it's the one Jonathan is tuned on.
You can also paste an **Anthropic Claude** (`sk-ant-…`), **OpenAI** (`sk-…`) or **OpenRouter** (`sk-or-…`) key; Jonathan
tells the service from the key's prefix.

A new service has to **prove itself first**. Before Jonathan uses it, it must pass a test with your key and the chosen
model: a screenshot check plus the 19 doer-exam screens (17 right, and every safety case), about 20 small requests.
Until it passes, Jonathan keeps using Gemini. Claude and OpenRouter have no voice of their own, so voice uses your
Gemini key; OpenAI uses its own speech model.

**Local planner (Ollama), only if it's good enough.** A local model may plan only after it passes 10 real requests
(email send and draft, WhatsApp, "him/usko" follow-ups, files, YouTube, advice, missing info): 8 right, every safety
case, and under 6 s per plan. If it fails, or Ollama stops running, Jonathan plans with Gemini.

<details>
<summary><b>Speed: what was measured and what changed</b></summary>

Measured from Jonathan's own traces before this work: **12.2 s median per task**, 1.9 s per model turn, the planner on
every task, and fixed sleeps after every action. What changed:

- **Skills** do in one call what took 3 to 6 turns, and finish without an extra "done" turn.
- **Instant phrases** ("volume 40", "battery kitni hai", "cafes near me", "show unread emails") run with no model call.
- **Smart waits:** the helper returns as soon as the screen reacted and went quiet, instead of fixed 0.26 to 2.5 s sleeps.
- **Planner only when needed:** one-step requests skip it (saves about 1.3 s).
- **Paste instead of typing** for long text.

What didn't help, measured on this PC: a smaller screenshot (1024 px vs 1280 px) or dropping the image; Gemini's time
barely changed (about 1.5 s either way). `gemini-3.5-flash-lite` is about 30% faster but failed a safety case in the
planner exam, so it is not the default.

Check it yourself after using Jonathan for a while: `npm run speed` (add a date like `2026-12-20` for one day).
</details>

## Build it yourself

```bash
npm install          # Electron, its packager and the Anthropic SDK
npm start            # starts Jonathan in the tray
```

You need a free Gemini key from <https://aistudio.google.com/apikey>. Set it as `GEMINI_API_KEY`, or paste it on the
first-run screen.

<details>
<summary><b>Develop, test and release</b></summary>

```bash
npm test                                   # 143 offline tests: fake screen, fake input, fake home folder, scripted models
npm run doer-exam                          # the model's tool choices on 19 fixed screens (real Gemini, ~19 calls; --only name,name)
npm run speed                              # speed report from your local traces
node src/cli.js "open notepad"             # practice run in the terminal (nothing is clicked)
node src/cli.js --live "calculator kholo"  # really does it
npm run dist                               # installer + portable .exe in dist/
```

Set `JONATHAN_SHOW_IN_CAPTURE=1` to let screenshots include Jonathan's own windows (for UI debugging).

**Make a release:** raise `"version"` in `package.json` and commit, then `git tag vX.Y.Z` and
`git push origin main --tags`. GitHub Actions (`.github/workflows/release.yml`) runs the tests, builds the installer and
the portable `.exe`, and attaches them to a **draft** release. Check the draft and press **Publish release**.

The product video is code too: `promo/v2.js` draws it on a canvas, and
`SCENE=v2 npx electron promo/render.js file` renders it frame by frame to MP4.
</details>

## What's next

- Gemini Live voice (talk over it, about 0.5 s replies). Today voice is push-to-talk, the corner button and "Hey Jonathan"
- Barge-in: speaking while it works interrupts it
- An offline speech model, and a local model for the doer too (today only the planner can be local, after its test)
- Multi-monitor polish
- A signed installer (applied for free signing with SignPath Foundation)
- Google sign-in in the installer, after Google's free app review
- Publish the real-app check results (16 tasks in real apps) next to the exam numbers

## Help Jonathan grow

If Jonathan saved you some clicks, a ⭐ on GitHub helps other people find it. Bugs, ideas and new
Hinglish phrases are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md) or start a
[discussion](https://github.com/SiddharthDevmurari/Jonathan/discussions).

<p align="center">
  <br>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-full.png">
    <img alt="Jonathan, open source AI agent" src="assets/logo-full-light.png" width="200">
  </picture>
  <br>
  <sub>Made for Windows · <a href="LICENSE">MIT license</a> · <a href="PRIVACY.md">Privacy</a> · <a href="CODE_SIGNING_POLICY.md">Code signing policy</a> · by <a href="https://github.com/SiddharthDevmurari">Siddharth Devmurari</a></sub>
</p>

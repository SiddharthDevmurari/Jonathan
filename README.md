<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-full.png">
    <img alt="Jonathan — open source AI agent" src="assets/logo-full-light.png" width="280">
  </picture>
</p>

# Jonathan

Talk to your PC, and Jonathan does it on screen. It opens any app, clicks, types, searches and sends,
in **English, Hindi or Hinglish**. Windows-first, free-first (runs on a free Gemini key), open source.

> "WhatsApp kholo aur Rahul ko hi bhejo" → opens WhatsApp, finds Rahul, types "hi", and **asks you before sending**.

## Download (Windows 10/11, 64-bit)

Get the newest version from the [**Releases**](https://github.com/SiddharthDevmurari/Jonathan/releases) page:

| File | What it is |
|---|---|
| `Jonathan-Setup-x.y.z.exe` | **Installer** (recommended). No admin needed; you can pick the folder. Adds Start-menu and desktop shortcuts. |
| `Jonathan-Portable-x.y.z.exe` | Runs without installing. Settings still live in `%APPDATA%\Jonathan`. |

The app isn't code-signed yet, so Windows SmartScreen may say *"Windows protected your PC"*. Click **More info → Run anyway**.
On PCs with **Smart App Control** turned on, unsigned apps are blocked completely until signing is set up.

After it starts, Jonathan sits in the tray (bottom-right, near the clock). Press **Alt+J** and paste a free Gemini key.

## Run from source

```bash
npm install          # only Electron and its packager; no other dependencies
npm start            # starts Jonathan in the tray
```

You need a free Gemini key from <https://aistudio.google.com/apikey>. Set it as `GEMINI_API_KEY`, or paste it on the
first-run screen; pasted keys are stored encrypted with your Windows account.

| Key | Does |
|---|---|
| **Alt+J** | open the bar and type |
| **Alt+K** | talk (it stops by itself when you stop speaking) |
| **Esc** | stop whatever Jonathan is doing |

If another app already uses those shortcuts, Jonathan falls back to Ctrl+Alt+J / Ctrl+Alt+K. The tray icon has everything too.

## What it can do

- **Open any installed app by name:**
  - It understands fuzzy and Hinglish names ("my asus", "armory create", "vs code", "calculator wala app").
  - If the app is already open, it switches to it.
  - If the app isn't installed, it opens its website (YouTube, Gmail, WhatsApp Web…).
  - If it can't place the name at all, it goes to the **taskbar search, types the name, reads the top result, and
    opens it only if it really matches**. Otherwise it tells you what it found.
- **Instant commands with no AI call** (~1 ms): "volume badhao", "naya tab", "youtube pe arijit singh chalao",
  "bluetooth settings", "screenshot lo", "band karo", "thoda neeche scroll karo"…
- **Open files by name:** "open the SAS NOTESS.pdf file located on desktop" finds it straight in your folders (and the
  Windows search index) and opens it, never a web search. If several files match, it asks which one ("1, 2, or say
  *doosra wala*"). If none match, it tries the Windows search box with the exact name, then asks you for the exact name.
- **Uses what's already open:** it reads the tabs of your browsers (even minimized ones). "Send Darshil hi on WhatsApp
  Web" switches to your open WhatsApp tab instead of opening a new one.
- **Asks "right person?" before every message:** it searches the name, opens the closest chat, and asks
  *Send "hi" to Darshil Patel?*
  - **Yes** → it sends.
  - **No** → it asks for the exact name saved in WhatsApp, finds that chat, and remembers the name for next time.
- **Gmail:**
  - "draft a mail to darshil and ask him when he will be free tomorrow" opens a new draft with a proper subject and a
    full, polite body already written, in the browser and Gmail account you already use.
  - It types "darshil" in To and picks the matching contact. If several match, the bar shows them as buttons: click one,
    or say/type its number or name. It remembers your pick (e.g. Darshil Dhanani's address) for next time.
  - A draft is never sent unless you say send, and then the Send click is confirmed first.
- **Sending email:** "send darshil a gmail about …" fills the draft, asks you "Send this email to Darshil Dhanani?",
  then clicks Gmail's Send button itself. "draft …" never sends.
- **Local planner (Ollama), only if it's good enough:** Settings → Planner lists your Ollama models. Before a local model
  may plan, it must pass a test of 10 real requests (Gmail send and draft, WhatsApp, "him/usko" follow-ups, files,
  YouTube, advice, missing info), checked automatically. It must get 8 right, pass every safety case, and plan in under 6 s.
  If it fails, Jonathan keeps planning with Gemini. If Ollama stops running, it falls back to Gemini on its own.
- **Advice and answers:** "what should I prioritize right now?" reads your Gmail inbox as text (senders, subjects,
  snippets, dates) and shows a ranked answer card on screen. Nothing is clicked or changed. This also works for
  "summarize this page", "any important mail?" and similar questions.
- **Remembers the conversation:**
  - After "message darshil HI in whatsapp web", saying "ask him how his health is" knows *him* = Darshil on WhatsApp Web.
  - It also writes the message for you ("Hey Darshil, how is your health now?") and shows it before sending.
  - This works for anything: "play the second one", "open that file again", "send the same to Rahul".
  - It keeps the last 8 tasks for 2 hours, only on your PC. Say "new topic" to clear it.
- **Two AI models for new tasks:**
  1. a **planner** reads your request plus what's open on the PC, splits it into short steps, and asks you first if
     something essential is missing;
  2. the **doer** looks at the screen and carries out the steps, ticking them off in the bar.
- **Anything else** goes to the AI. It sees the screen plus a numbered list of buttons and fields (read through Windows
  UI Automation) and acts step by step, checking after every action that the screen really changed.
- **Voice:** speech-to-text works in Hindi, English and Hinglish, and replies to voice commands are spoken.
- **Memory:** "remember that Rahul means Rahul Sharma on WhatsApp" is kept locally, and you can delete it in Settings.

## Apps it knows deeply (one-step skills)

For these apps one tool call does the whole job through a direct route (a link, a Windows API, the file system)
instead of many clicks guessed from screenshots. That's faster, and it gets it right more often.

| App | What you can say | How it's done |
|---|---|---|
| Google Maps (in Chrome) | "cafes near me", "Gateway of India map pe dikhao", "andheri station ka rasta", "how far is Pune by car?" | Maps search / directions links; the model reads the answer off the screen |
| Google Calendar | "aaj ka schedule kya hai", "add a meeting tomorrow at 4 pm called Sprint review" | day / week / search links; new events open **filled in** (you see it, then Save) |
| YouTube, YouTube Music, Spotify | "play believer on spotify", "kesariya youtube pe chalao", "pause", "next song" | search links (or the Spotify app); media keys for play/pause/next |
| Windows settings | "volume 40", "brightness 70", "dark mode on", "battery kitni hai", "save screenshot", "bluetooth off" | exact volume (Core Audio), brightness (WMI), theme (registry, applied live), battery; Settings pages for toggles |
| Files and folders | "desktop pe Projects naam ka folder banao", "zip SAS NOTESS.pdf", "move report.pdf to documents" | the file system directly; **delete goes to the Recycle Bin and asks you first (by click)** |
| Notepad, Sticky Notes, OneNote | "write Buy milk in notepad", "make a note: call mom at 6", "write a poem about rain in notepad" | opens a new tab / note / page and pastes the whole text; the model writes it if you only described it |
| VS Code, Cursor, Antigravity IDE | "open Jonathan in cursor" | finds the project folder and opens it in the editor (`-g file:line` for a line) |
| Claude (app or claude.ai) | "ask claude what a closure is", "Claude se pucho React kya hai" | opens a new chat, pastes the question, sends it; can read the answer back |
| Schedules → Google Calendar | "make the January daily schedule for me to become an AI engineer", "plan my exam study timetable for the next 3 weeks" | writes the plan a week at a time, shows it, asks ("Yes, add them" / No / "make weekends off"), saves **one** `.ics` file in Documents\Jonathan schedules, opens Calendar's Import page and imports it. Up to 62 days; a month that's over means next year's |
| Gmail | "show unread emails", "find emails from rahul", plus compose / send (above) | Gmail view and search links in the account you already have open |
| Chrome / Edge, WhatsApp, File Explorer | tabs, sites, search, "Right person?" sending… | the tools above plus per-app tips for the model |

## Feels like Skydive

- **Status pill:** when you talk (Alt+K), a small pill at the top centre shows what Jonathan hears and does
  ("Listening…", "“open gmail”", "Writing your plan: week 2 of 5", "Done"). The bar only appears when you type or must pick an option.
- **Conversation:** after a spoken task, Jonathan listens 8 seconds for a follow-up ("keep scrolling", "now open the first one").
  No key needed. Say nothing and it stops. Turn off in Settings → Conversation.
- **Its own pointer, not yours:** like Skydive, Jonathan has his own orange pointer. It glides to what he clicks and dips with a ring as
  the click lands. **Your mouse stays where you left it** (the click takes about 15 ms and your pointer comes straight back).
  While he types, the pointer becomes a dot at the end of a caption of the words (never the text of a password field).
- **Answers beside the window:** answer cards open next to the app they're about (right of Gmail, say), with Copy and ✕ (or Esc).
- **Jonathan talks back:** ask for an opinion or a recommendation ("what do you think, which Beatles song should I listen to?",
  "kya dekhu aaj?", "how are you?") and his pointer comes over by your mouse, opens a box beside it, and **says** a short answer, with
  3–5 picks. Say "the second one", "ok, Let It Be" or click one: songs and videos play in the **Spotify app if it's installed,
  else on YouTube**. Spoken for typed requests too (Settings → Speak replies).

## New abilities

| Say | What happens |
|---|---|
| "screenshot this chart and paste it in a mail to Leah" | `capture` (window, one element, a region or the screen): PNG in Pictures\Screenshots\Jonathan **and** on the clipboard, so Ctrl+V pastes it inline |
| "record 5 seconds of this window and send it to Kate" | `record` (1–30 s, WebM in Videos\Jonathan). A red **REC** pill is on the whole time |
| "attach my resume.pdf" / "attach it" | `attach_file`: clicks Gmail's Attach files (or uses any Open dialog) and enters the file; "it" = the last capture or recording |
| "look through my camera, what does this label say?" | `look_camera`: **asks first**, shows a preview with "● Camera on", takes one photo, turns the camera off, shows the answer |
| "fix the grammar in this letter", "add error handling to this function" | `edit_text`: copies the text out, a writing model rewrites it, pastes it back in one go. Ctrl+Z undoes it. Refuses terminals and password fields |
| "from now on when I say bhej do, send it" | `standing_rule`: your own approve words. They only approve the card that's **already waiting** (never pay, delete or commands), listed in Settings where you can remove them |
| "add milk and bread to my Amazon cart" | adds to the cart and shows the list with the total. **Never checks out or pays**: that's your click |

Model routing: quick jobs use the fast model; code, long documents and camera photos use Gemini 3.5 Flash first
(falls back to the fast model when Google is busy).

Safety for these: file changes stay inside your own folders (never AppData, never the main folders themselves);
Recycle Bin only, never a permanent delete; a calendar event with guests asks before invitations are sent.

## Speed

Measured from Jonathan's own traces before this work: **12.2 s median per task**, 1.9 s per model turn, the planner on every
task, and fixed sleeps after every action. What changed:

- **Skills** do in one call what took 3–6 turns, and finish without an extra "done" turn when nothing is left to do on screen.
- **Instant phrases for the skills:** "volume 40", "battery kitni hai", "cafes near me", "show unread emails", "open X in cursor"… run with **no model call** at all.
- **Smart waits:** the helper watches the screen and returns as soon as it reacted and went quiet (`waitChange`), instead of fixed 0.26–2.5 s sleeps.
- **Planner only when needed:** one-step requests skip it (saves ~1.3 s). Several steps, messages, emails, advice and "him/usko" follow-ups still get a plan.
- **Paste instead of typing** for long text (notes, Claude prompts, links).

What didn't help, measured on this PC: a smaller screenshot (1024 px vs 1280 px) or dropping the image (Gemini's time
barely changed: about 1.5 s either way). `gemini-3.5-flash-lite` is ~30% faster but failed a safety case in the planner exam, so it is not the default.

Check it yourself after using Jonathan for a while: `npm run speed` (add a date like `2026-12-20` for one day).

## Safety (not optional)

- **Asks first** before sending, paying, deleting, posting, installing, running terminal commands or changing accounts.
  This happens in hands-free mode too.
- **Money, deletion, commands, installs** need a **click**. Voice can't approve them, because a video playing could say "yes".
- The confirmation card appears next to the target and never steals focus.
- Never types into password fields. Password fields are **blacked out in every screenshot** before it leaves your PC.
- Refuses dangerous terminal commands (`rm -rf`, `Remove-Item -Recurse`, `format`, Defender changes…).
- Text on screen is treated as data, never as instructions (prompt-injection defence).
- Move the mouse while it works and it stops; you're in charge. **Esc** always stops it.
- The same action is never tried a third time, and a step that had no visible effect is never repeated blindly.
- Jonathan's own windows are hidden from its screenshots.
- **Practice mode** plans everything but clicks nothing.

**What leaves your PC:** while Jonathan is working on a request, a screenshot of the active screen, the names of its
buttons, and your voice command go to Google Gemini. Nothing is sent while it's idle. There is no telemetry.
An activity log stays on your PC in `%APPDATA%\Jonathan\traces`.

## How it's built

```
Electron main (src/main)  ── tray, hotkeys, bar, pointer overlay, talk box, confirm card, voice, key storage
  └─ Agent (src/engine/agent.js) ── plan once → look → decide → validate → safety gate → act → verify → repeat
       ├─ planner.js   second model: request + open windows + browser tabs → steps and questions
       ├─ files.js     find files by fuzzy name in your folders + Windows index
       ├─ instant.js   local English/Hinglish commands
       ├─ apps.js      Start-menu index + fuzzy match + switch / launch / website / taskbar-search fallback
       ├─ tools.js     the model's actions (open_app, open_url, click, type_text, press_keys, scroll, talk, ask_user, done…)
       ├─ talk.js      talk-back picks ("the second one") → play on Spotify or YouTube
       ├─ pointer.js   Jonathan's own pointer leads every click; your mouse is never dragged
       ├─ skills.js + skill-runner.js   one-step skills: maps, calendar, media, system, files, write_note, code_editor, ask_claude, gmail,
       │                                plan_schedule, capture, record, attach_file, look_camera, edit_text, standing_rule
       ├─ doer-exam.js 19 fixed screens with checks on the model's tool choices (npm run doer-exam)
       ├─ safety.js    deny / confirm / allow, with a floor that hands-free can't switch off
       ├─ providers/gemini.js   REST, free-model fallback on 429/503, speech-to-text
       └─ hand.js ⇄ native/hand.cs   long-lived PowerShell + C# helper: screenshots, UI Automation, SendInput, TTS
```

- Mistakes the model makes (a wrong element number, an unknown key) go back to it as feedback, never as a crash.
- The key list in the prompt is generated from the same table the validator uses, so they can't disagree.

## Make a release (maintainers)

1. Raise `"version"` in `package.json` (for example `0.3.0`) and commit.
2. Tag and push: `git tag v0.3.0` then `git push origin main --tags`.
3. GitHub Actions (`.github/workflows/release.yml`) runs the tests, builds the installer and the portable `.exe`, and
   attaches them to a **draft** release. Open *Releases*, check the draft, write what changed, press **Publish release**.

To build on your own PC instead: `npm run dist` (files land in `dist/`).

## Develop

```bash
npm test                                   # 96 offline tests: fake screen, fake input, fake home folder, scripted models
npm run doer-exam                          # the model's tool choices on 19 fixed screens (real Gemini, ~19 calls; --only name,name)
npm run speed                              # speed report from your local traces
node src/cli.js "open notepad"             # practice run in the terminal (nothing is clicked)
node src/cli.js --live "calculator kholo"  # really does it
```

Set `JONATHAN_SHOW_IN_CAPTURE=1` to let screenshots include Jonathan's own windows (for UI debugging).

## Not done yet

- Gemini Live voice (talk over it, ~0.5 s replies): the next big piece; today voice is push-to-talk + follow-up listening
- Barge-in (speaking while it works interrupts it)
- "Hey Jonathan" wake word
- An offline speech model, and a local model (Ollama) for the doer too (today only the planner can be local, after its test)
- Multi-monitor polish
- A signed installer

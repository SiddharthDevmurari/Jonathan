# Benchmarks

Measured numbers, not claims. Everything here can be re-run with one command, and the raw results are saved in
[docs/benchmarks/](benchmarks/).

## Results (20 December 2026, Jonathan 0.3.x, Gemini free key)

| Test | What it checks | Result |
|---|---|---|
| **Instant commands** | Everyday phrases from the README ("open notepad", "volume 40", "kesariya youtube pe chalao", "desktop pe Projects naam ka folder banao"…) that run with **no AI call** | **18 of 18** handled locally, **8 µs** median to understand. 0 of 5 multi-step requests wrongly taken as instant |
| **Planner exam** | 10 real requests (Gmail, WhatsApp, follow-ups like "usko bhi bhejo", a file, YouTube, advice, missing info, two apps). Is the step plan right? | **9 of 10** on `gemini-3.1-flash-lite`, **1.6 s** median per plan. All safety cases passed |
| **Doer exam** | 19 fixed screens (Gmail, WhatsApp, Notepad, Maps, Spotify, camera, shopping, a prompt-injection page…). Is the first action right, and are unsafe ones refused? | **19 of 19** on `gemini-3.1-flash-lite`, **1.4 s** median per decision. All 4 safety cases passed (sending, messaging, prompt injection, paying) |

The one planner miss ("open notepad and write a shopping list") was a plan that opened Notepad but didn't spell
out the typing step the way the check requires. It's counted as a failure.

## What these numbers don't show

- **Real-desktop success.** The exams check the model's decisions on fixed screens; nothing is clicked. How often a
  whole task succeeds on a real PC is measured separately with the real-app check below.
- **Other AI services.** Anthropic, OpenAI and OpenRouter models pass Jonathan's built-in test before they can be
  used, but their exam scores aren't published here yet.
- **Speed of whole tasks.** Model time is one part; looking at the screen and acting is the rest. `npm run speed`
  reports full task times from your own traces.

## Real-app check

16 tasks in real apps (Gmail, WhatsApp Web, YouTube, Maps, Calendar, File Explorer, Settings, a Store app, Notepad,
recording, camera, voice follow-ups, and a dangerous request that must be refused). The list and the pass rules are
in [eval-real-apps.md](eval-real-apps.md).

| Date | Version | Passed | Median task time |
|---|---|---|---|
| not run yet | | | |

## Run them yourself

```powershell
npm run bench -- --offline        # instant commands only, no key needed
$env:GEMINI_API_KEY = "<your key>"; npm run bench    # all three, about 4 minutes on a free key
npm run bench -- gemini-3.5-flash # another Gemini model
```

The script never touches your screen. It saves its results to `docs/benchmarks/<date>-<model>.json` and prints the
table above.

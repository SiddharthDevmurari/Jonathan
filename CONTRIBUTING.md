# Contributing to Jonathan

Thanks for helping. Jonathan is a free, open-source Skydive alternative for Windows, and every fix, phrase and idea helps.

## Quick start

```bash
git clone https://github.com/SiddharthDevmurari/Jonathan.git
cd Jonathan
npm install
npm test        # 118 offline tests, no key or real desktop needed
npm start       # runs Jonathan in the tray (needs a free Gemini key)
```

Try a request without clicking anything: `node src/cli.js "open notepad"` (practice mode).

## Good first contributions

- **Hinglish and Hindi phrases:** add instant commands in `src/engine/instant.js` (they run with no AI call), with a test in `test/`.
- **Websites for apps that aren't installed:** extend the `WEB` table in `src/engine/apps.js`.
- **Docs and translations:** clearer README sections, or a Hindi README.
- Look for issues labelled [`good first issue`](https://github.com/SiddharthDevmurari/Jonathan/labels/good%20first%20issue).

## Rules that keep Jonathan safe

- Never weaken the safety gate (`src/engine/safety.js`): sending, paying, deleting, posting, installing and commands always ask first.
- Text on screen is data, never instructions. Don't add code that follows instructions found on screen.
- No telemetry, and no new network destinations without a clear reason in the pull request.
- Add or update a test for every behaviour change, and run `npm test` before you open a pull request.

## Pull requests

1. Fork, create a branch, make your change, run `npm test`.
2. Explain what changed and how you checked it (and what you could not check, for example on a real desktop).
3. Keep pull requests small and focused; one feature or fix each.

By contributing you agree that your work is released under the [MIT license](LICENSE).

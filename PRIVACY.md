# Privacy

Jonathan runs on your PC. It has **no telemetry, no analytics and no accounts**. The project has no server.

## What leaves your PC, and when

Jonathan sends data only to the AI service **you** choose and give a key for (Google Gemini by default; Anthropic, OpenAI or OpenRouter if you add their key), and only while it is doing a task you asked for:

| What | Sent to | When |
|---|---|---|
| Screenshots of your screen (password fields are blacked out first) | your AI service | while a task runs |
| The text of your request, and names of buttons on screen | your AI service | while a task runs |
| Your voice recording | your AI service (Gemini or OpenAI) to turn it into text | only after you press the talk shortcut or say "Hey Jonathan" |
| Your camera picture | your AI service | only when you ask it to look through the camera, after it asks you |

Each service handles that data under its own privacy policy: [Google Gemini API](https://ai.google.dev/gemini-api/terms), [Anthropic](https://www.anthropic.com/legal/privacy), [OpenAI](https://openai.com/policies/privacy-policy), [OpenRouter](https://openrouter.ai/privacy). On Gemini's free plan, Google may use what you send to improve its products.

If you choose a local planner (Ollama), planning stays on your PC.

## What stays on your PC

- **"Hey Jonathan"** is recognized by Windows' built-in speech recognizer, offline. Nothing is recorded or sent until you have said it.
- Your keys, encrypted with your Windows account.
- Your memory, people rules, settings and activity traces, in `%APPDATA%\Jonathan`. Traces are text only (no screenshots) and can be deleted any time.

## Uninstalling

Use Windows Settings → Apps → Jonathan → Uninstall. To remove your data as well, delete the `%APPDATA%\Jonathan` folder.

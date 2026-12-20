# Privacy

Jonathan runs on your PC. It has **no telemetry, no analytics and no Jonathan accounts**. The project has no server. Signing in with Google is optional; see below.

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

## Signing in with Google (optional)

You can sign in with your Google account on the **Google account** page. It goes only between your PC and Google: there is no Jonathan server, and the project's author never sees your account or your data. You choose what to allow on Google's own consent screen:

| Permission | What Jonathan does with it |
|---|---|
| Your name and email address | Shows who is signed in. |
| Google Calendar events (if you allow it) | Adds the events you ask for and reads your calendar when you ask what's on it. Inviting other people always asks you first. |
| Drive files Jonathan creates (if you allow Drive) | Uploads the files you ask for (never from app data, hidden folders, or key files), makes Google Docs, and moves, renames, shares or bins those same files. Google doesn't let Jonathan see any Drive file it didn't create; for those it works in Drive on screen, only when you ask. Sharing and the bin always ask you first. |
| Drive app folder (if you allow Sync) | Keeps one hidden file, `jonathan-sync.json`, in your own Google Drive with your safety choices, memory and people rules, so your other PCs get them. Jonathan can't see any of your other Drive files. Keys are never synced. |

The sign-in is stored on your PC, encrypted with your Windows account. **Sign out** on that page tells Google to drop Jonathan's access and deletes the sign-in from your PC; you can also remove Jonathan at [myaccount.google.com/permissions](https://myaccount.google.com/permissions). Data from Google is used only for these features and is never sold, shared or used for ads, in line with the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including its Limited Use requirements.

## What stays on your PC

- **"Hey Jonathan"** is recognized by Windows' built-in speech recognizer, offline. Nothing is recorded or sent until you have said it.
- Your keys and your Google sign-in, encrypted with your Windows account.
- Your memory, people rules, settings and activity traces, in `%APPDATA%\Jonathan`. Traces are text only (no screenshots) and can be deleted any time.

## Uninstalling

Use Windows Settings → Apps → Jonathan → Uninstall. To remove your data as well, delete the `%APPDATA%\Jonathan` folder.

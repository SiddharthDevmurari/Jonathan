# Setting up "Sign in with Google"

Jonathan signs in like other desktop apps: Google's own sign-in page opens in the browser, and the answer comes back to
a one-time address on the user's PC (`http://127.0.0.1:<port>`, with PKCE). There is **no server and no database**.
The sign-in is stored on the user's PC, encrypted with their Windows account. Calendar goes straight to Google's
Calendar API; Sync keeps one hidden file in the user's own Google Drive (the app data folder); Drive works directly on
the files Jonathan itself put in Drive, and on screen in the browser for everything else.

What you need once, as the maintainer: a free Google Cloud project with a **Desktop app** OAuth client. It costs nothing.

## 1. Create the Google Cloud project

1. Open [console.cloud.google.com](https://console.cloud.google.com) and create a project named `Jonathan`.
2. **APIs & Services → Library**: enable **Google Calendar API** and **Google Drive API**.
3. **Google Auth Platform → Branding**: app name `Jonathan`, your support email, the app logo (`assets/logo-128.png`),
   home page `https://github.com/SiddharthDevmurari/Jonathan`, privacy policy
   `https://github.com/SiddharthDevmurari/Jonathan/blob/main/PRIVACY.md`.
4. **Audience**: choose **External**. While the app is in **Testing**, only the test users you list (up to 100) can sign in.
   Add your own Google account and your friends' as test users.
5. **Data access**: add these scopes:
   - `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile` (who is signed in)
   - `.../auth/calendar.events` (Calendar: add and read events; Google calls this a *sensitive* scope)
   - `.../auth/drive.file` (Drive: only files Jonathan itself puts in Drive; Google lists it as non-sensitive)
   - `.../auth/drive.appdata` (Sync: only Jonathan's own hidden folder; Google lists it as non-sensitive)
6. **Clients → Create client → Application type: Desktop app**, name `Jonathan Desktop`. Download the JSON file.

## 2. Use it on your own PC (running from source)

Save the downloaded file as `google-client.json` in the project folder (it is in `.gitignore`, so it never gets
committed), or in `%APPDATA%\Jonathan\google-client.json`. Restart Jonathan; **Settings → Google account** now shows
**Sign in with Google**.

Environment variables work too: `JONATHAN_GOOGLE_CLIENT_ID` and `JONATHAN_GOOGLE_CLIENT_SECRET`.

## 3. Put it in the installer

On GitHub: **Settings → Secrets and variables → Actions → New repository secret**, add `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET` from the JSON file. The release build writes `google-client.json` into the installer. Without
the secrets the build still works; Google sign-in just shows "not available in this copy".

Google treats a Desktop app's client secret as not confidential (anyone can read it from an installed app), so
shipping it in the installer is normal. It stays out of the public repo anyway, because secret scanners flag it.

## 4. Things to know

- **Testing mode signs people out after 7 days.** Google ends refresh tokens after 7 days for apps in Testing that ask
  for more than name and email. Jonathan then shows "signed out" and the user signs in again. Publishing the app
  (below) removes this limit.
- **Publishing to everyone** (Audience → Publish app): because Calendar is a sensitive scope, Google reviews the app
  first. The review is free. Google asks for the privacy policy, a short video showing the sign-in and how Calendar is
  used, and why each scope is needed. Until it passes, users outside the test list see "Google hasn't verified this app".
  Google's rules change, so check its current verification page before you submit.
- **Drive is a hybrid.** With `drive.file`, Google only lets Jonathan see files it created (uploads, new Docs, its
  `Jonathan` folder). Renaming, moving, sharing or binning the user's *other* files happens on screen in the browser.
  Seeing all Drive files would need the restricted `drive` scope (a paid security assessment above 100 users).
- **Gmail is not part of this.** Gmail API access is a *restricted* scope that needs a paid security assessment above
  100 users, so Jonathan keeps doing Gmail on screen, which needs no Google permission.
- **What syncs**: safety mode, spoken replies, follow-up listening, reply language, standing rules, planner, screen
  marks; plus memory and people. Never keys, and never per-PC settings (wake word, corner button, start with Windows,
  shortcuts, AI service choice).
- **How sync merges**: each part (settings, memory, people) keeps the time it last changed and the newer copy wins.
  The first sync on a PC adds both sides together, so signing in on a second PC never wipes the first PC's data.

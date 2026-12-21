# Gut Log for Android: install & update guide

Gut Log runs as a regular Android app with a **"Log a BM" home-screen widget**. It isn't in the Play Store; you install it straight from this repo's GitHub release.

**Download link (always the newest version):**
https://github.com/Bergie15/crohns-tracker/releases/download/android-latest/gut-log.apk

You can also find it on the [Releases page](https://github.com/Bergie15/crohns-tracker/releases/tag/android-latest), or tap **Download for Android** on the web app's **Settings** tab.

---

## First install

1. **Allow Chrome to install apps** (one time).
   On a Samsung phone: **Settings → Apps → ⋮ (top right) → Special access → Install unknown apps → Chrome → turn on "Allow from this source"**.
   On other phones, search Settings for **"unknown apps"**. If you use a different browser, allow that browser instead.
2. **Samsung only:** if the install is blocked even with that setting on, turn off **Settings → Security and privacy → Auto Blocker**.
3. On the phone, open the download link above. Chrome saves `gut-log.apk`.
4. Open the downloaded file (from Chrome's download message, or **Files → Downloads**) and tap **Install**.
5. If **Google Play Protect** says the app is unrecognized, tap **More details → Install anyway**. It warns about any app that doesn't come from the Play Store.
6. Open **Gut Log** from your app drawer.

You can turn the "unknown apps" and Auto Blocker settings back off afterwards. You'll need them on again for each update.

## Move your entries from the web version (one time)

The app keeps its own private copy of your log, so bring existing entries over once:

1. In the **web version**: **Settings → Download backup (JSON)**.
2. In the **app**: **Settings → Restore / merge from backup**, then pick that file.

Restoring merges, so it never deletes anything already in the app.

## Add the widgets

There are two; use either or both.

1. Long-press an empty spot on the home screen and tap **Widgets**.
2. Find **Gut Log** and drag **"Gut Log · quick"** (4×2) or **"Gut Log · full"** (4×4) onto the screen.
3. Long-press a widget to resize it.

Both show your day at the top: **"3 today · last 8:14"** with Normal / Watch / Blood in the app's colors, and the next infusion or appointment underneath. Tap the header to open the app. They follow your phone's light or dark mode.

**Quick (4×2):** tap a stool type (1–7 or **Gas**) and it's logged right away, timed at the tap. A bar shows "✓ Logged type 6 at 8:14" with **Undo** for two minutes.
- **Cramp** asks how bad (Mild / Moderate / Severe) and logs it.
- **Details** opens the full form in the app.

**Full (4×4):** the **Stress** row under the header rates today from Very low to Very high; tap again to change it.

Pick a type, then pain, urgency, and blood or mucus, then **Log ✓**.
- **When** logs it **15m / 30m / 1h ago** if you're catching up.
- The **Bowel / Cramp** switch at the top turns it into a cramp logger; the pain row becomes severity.
- **More…** opens the full form in the app with your picks filled in (for color, other symptoms and notes). **Clear** resets.
- After logging, the same "✓ Logged …" bar with **Undo** appears.

Widget entries are stored on the phone right away and show up in the app the next time you open it. Undo works even if the app has already picked the entry up.

---

## Updating

1. Turn **Install unknown apps** for Chrome back on (and Auto Blocker off, on Samsung) if you turned them off.
2. Open the same download link: https://github.com/Bergie15/crohns-tracker/releases/download/android-latest/gut-log.apk
3. Open the file and tap **Update** (or **Install**).

Updates install over the existing app, and **your data stays**. Don't uninstall first: uninstalling deletes the app's data.

To see which version you have, the [release page](https://github.com/Bergie15/crohns-tracker/releases/tag/android-latest) says which build is newest.

If the widget looks wrong after an update, remove it (long-press → **Remove**) and add it again.

---

## Your data

- Everything stays on your phone. The app has **no internet permission**, so it can't send anything anywhere.
- The app keeps a second copy in its private files, which Android's own phone backup (Google or Samsung Cloud) includes.
- To show your doctor: **Insights → Doctor report → Save as PDF** opens Android's print screen. Pick **Save as PDF** at the top, tap the PDF button, and save it to Downloads or Drive; then attach it to an email or text, or upload it to your patient portal. Nothing is uploaded by Gut Log.
- **Automatic backup (recommended):** open **Settings** (⚙ on Today) → **Automatic backup** → **Choose where to save**, then pick **Drive** in the save screen and tap **Save**.
  - After that, Gut Log updates that file about 15 seconds after you log something, and when you open the app if the last backup is more than a day old. The Drive app does the uploading; Gut Log still never goes online.
  - Settings shows when the last backup happened. Today shows a red chip if it stops working (for example, if Drive no longer lets Gut Log write the file); tap it and choose the file again.
  - **Lock the backup file with a passcode** makes the file unreadable to anyone with access to your Drive. Write the passcode down: a locked backup can't be opened without it.
  - To restore (e.g. on a new phone): **Settings → Restore / merge from backup**, pick the file from Drive, and enter the passcode if it's locked.
- For a one-off copy: **Settings → Download backup (JSON)** opens a "Save to…" picker, so you can save it to Downloads or Google Drive. **Download spreadsheet (CSV)** is handy for your doctor.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| **"App not installed"** or "conflicts with an existing package" when updating | The download may be incomplete: delete it and download again. **Don't uninstall the app to get around this**, because that deletes your data. Back up first (Settings → Download backup) if you ever must. |
| Install button greyed out / "blocked" | Check **Install unknown apps** for your browser, and **Auto Blocker** on Samsung (see First install). |
| Widget says **"Can't load widget"** or looks outdated | Remove the widget and add it again. If it persists, install the latest version. |
| Widget entries aren't in History | Open the app; they're added when it opens. |
| Lost entries after moving to a new phone | Restore from your latest backup file: **Settings → Restore / merge from backup**. |

---

## For the repo owner: how builds work

- Every push that changes the app (`android/`, `index.html`, `css/`, `js/`, `icons/`) runs the **Android app** workflow in [Actions](https://github.com/Bergie15/crohns-tracker/actions). Pushes to `main` also sign the app and replace `gut-log.apk` on the **android-latest** release.
- The signing key is stored encrypted in `android/keystore.p12.enc` and unlocked by the `ANDROID_KEYSTORE_PASSWORD` repository secret (Settings → Secrets and variables → Actions).
- **Keep that password safe** (e.g. in a password manager) and don't delete the secret or the `.enc` file. Every update must be signed with the same key, or Android refuses to install it over the existing app.

# crohns-tracker — Gut Log

Track Crohn's symptoms during a flare. Gut Log is a small, private web app for logging bowel movements using the **Bristol stool scale** (pain, urgency, blood, mucus, etc.), plus **food, drinks, stress and sleep** — and it points out foods that tend to come before bad days.

- **Private:** everything is stored in your browser on your device. Nothing is uploaded.
- **Works offline** and can be installed to your phone's home screen like an app.
- **No build step:** plain HTML/CSS/JS, so GitHub Pages serves it as-is.

## Features

- **Log** — switch between four kinds of entry:
  - **Bowel** — date/time, Bristol type (1–7, illustrated), pain 0–10, urgency, abnormalities (bright red blood, dark blood, black/tarry, mucus, pus, undigested food, greasy/floating, foul smell, straining, incomplete emptying, gas), color, notes. Shows what you ate in the hours before.
  - **Food** — time, meal, foods (with suggestions from past entries), tags (dairy, gluten, high fiber, beans, onion/garlic, spicy, fried/fatty, red meat, processed, sugar, caffeine, alcohol) auto-filled from what you type, portion, notes.
  - **Drink** — type and amount in oz, with today's running total.
  - **Check-in** — once a day: stress (1–5), hours slept, sleep quality.
- **History** — everything grouped by day with a filter; tap any entry to edit or delete it.
- **Triggers** — for every food, tag and drink, compares bowel movements in the hours after having it with all other bowel movements, and lists possible triggers, foods that look fine, and foods without enough data yet. Also compares high-stress and poor-sleep days.
- **Insights** — summaries for Today, 7, 30, 90 days or all time: BMs per day (average and most in one day), average Bristol type and pain, **how many days** had pain (any / moderate / severe), blood, mucus, urgency, accidents, loose or hard stool, no BM, and each Bristol type; plus daily charts, type mix, time-of-day breakdown, abnormality counts, food & fluid totals and a daily table. Averages only count days since your first entry.
- **Data** — download a JSON backup, export a CSV for a spreadsheet or your doctor, restore/merge from a backup, set the food reaction window, light/dark theme.

## Hosting on GitHub Pages

1. Merge this branch into `main`.
2. In the repo on GitHub go to **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to *Deploy from a branch*, pick **`main`** and **`/ (root)`**, then **Save**.
4. After a minute the app is live at `https://<your-username>.github.io/crohns-tracker/`.

### Install on your phone

- **iPhone (Safari):** open the link → Share → **Add to Home Screen**.
- **Android (Chrome):** open the link → ⋮ menu → **Install app** / **Add to Home screen**.

> Your data lives in that browser/app on that device. Use **Data → Download backup** regularly, and **Restore** to move to a new phone. Clearing browser data will erase entries that haven't been backed up.

## Running locally

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

## Project layout

```
index.html            App shell and views
css/styles.css        Styles (light + dark)
js/app.js             All app logic and the data model
sw.js                 Service worker for offline use (bump CACHE when shipping changes)
manifest.webmanifest  Install metadata
icons/                App icons
```

## Android app & widget

📲 **[Install & update guide →](ANDROID.md)** · [Download the latest APK](https://github.com/Bergie15/crohns-tracker/releases/download/android-latest/gut-log.apk)

The `android/` folder wraps the same web app in a small native Android app (no internet permission, so it can't send data anywhere) and adds a **"Log a BM" home-screen widget** that is the whole stool log form, so the app never has to open: Bristol type (1–7), pain (0–10), urgency (none/some/urgent/accident), blood (bright red, dark/maroon, black/tarry), other symptoms (mucus, pus, undigested food, greasy, foul smell, straining, incomplete, gas) and color, then **Log ✓**. The entry is timed when you tap Log and the widget confirms it. **More…** opens the full form with your selections filled in (for notes). The widget is about 4×5 cells. Widget entries are held in the app's private files and added to the main log the next time the app opens.

Data lives in the app's private storage, with a second copy in its private files that Android's own device backup includes. Backups and CSV exports open the system "Save to…" picker (Downloads, Drive, etc.).

**Building:** GitHub Actions (`.github/workflows/android.yml`) compiles the app on every push. On `main` it also signs it and publishes `gut-log.apk` to the **android-latest** release.

One-time setup:
1. Repo **Settings → Secrets and variables → Actions → New repository secret**: name `ANDROID_KEYSTORE_PASSWORD`, value a long password you save in your password manager.
2. Re-run the latest "Android app" workflow (or push to `main`). The first run creates the signing key, encrypts it with that password and commits it as `android/keystore.p12.enc`. Every later build uses the same key, so updates install over the old version without losing data. **Don't lose the password:** without it, future updates can't be installed over the existing app.

**Installing and updating:** see **[ANDROID.md](ANDROID.md)** for step-by-step instructions: download link, the phone settings to allow the install, adding the widget, moving entries from the web version, updating, and troubleshooting.

## How trigger analysis works

- **Reaction window:** a bowel movement counts as "after" a food if it happened **2–24 hours** after eating it (adjustable on the Data tab). Food-related symptoms such as diarrhea from fermentation typically show up 2–8 hours after eating and FODMAP-type reactions 4–24 hours after, while symptoms in the first hour are usually the gastrocolic reflex moving *earlier* food along. Whole-gut transit (food appearing in stool) is longer, about 24–72 hours.
- **Problem bowel movement:** loose (type 6–7), pain 4+, blood or mucus, or urgent/accident.
- For each food/tag/drink, the share of problem BMs after it is compared with the share at other times, using only the period while food was being logged. A food is a **possible trigger** when it's been had 3+ times and its rate is at least 15 points higher; **probably fine** when it's been had 5+ times and isn't higher.
- These are patterns, not proof: flares, foods eaten together, and small numbers can all mislead.

## Disclaimer

This is a personal log, not medical advice. Contact your care team for heavy bleeding, black/tarry stool, fever, severe or worsening pain, or signs of dehydration.

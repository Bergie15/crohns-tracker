# Gut Log (crohns-tracker)

A private tracker for Crohn's symptoms: log bowel movements on the **Bristol stool scale** with pain, urgency, blood and other symptoms, plus **food, drinks, stress and sleep**. It shows trends and flags foods that tend to come before bad days.

**Private by design:** all data stays on your device. Nothing is uploaded.

## Get it

- **Android app + widget (recommended):** [Download](https://github.com/Bergie15/crohns-tracker/releases/download/android-latest/gut-log.apk) · [Install & update guide](ANDROID.md)
- **Web app (any phone or computer):** https://bergie15.github.io/crohns-tracker/. On iPhone use Share → Add to Home Screen.

The Android app and the web app keep separate data. Move entries between them with **Data → Download backup** in one, then **Restore** in the other.

## What it does

| Tab | |
|---|---|
| **Log** | Bowel movement, food (auto-tagged: dairy, gluten, spicy…), drink, daily stress/sleep check-in |
| **History** | Everything by day; tap to edit or delete |
| **Triggers** | Compares bowel movements 2–24 h after each food with all others, and lists possible triggers |
| **Insights** | Today / 7 / 30 / 90 days / all time: BMs per day, Bristol mix, pain, days with blood, charts |
| **Data** | Backup & restore, CSV export for your doctor, reaction window, theme |

**Android widget:** the whole stool log form on your home screen (type, pain, urgency, blood, symptoms, color), timed when you tap **Log ✓**. The app never has to open.

## How it's built

- **Web app:** plain HTML/CSS/JS (`index.html`, `css/`, `js/app.js`), no build step. GitHub Pages serves `main`. Run locally with `python3 -m http.server`.
- **Android:** `android/` wraps the same web app in a native shell with no internet permission, plus the widget. GitHub Actions builds every push; pushes to `main` publish a signed APK to the [android-latest release](https://github.com/Bergie15/crohns-tracker/releases/tag/android-latest). Signing details are in [ANDROID.md](ANDROID.md#for-the-repo-owner-how-builds-work).

## Triggers, briefly

A bowel movement counts as a **problem** if it's loose (type 6–7), pain 4+, has blood or mucus, or is urgent. A food is flagged as a **possible trigger** once you've had it 3+ times and problems are at least 15 points more common afterwards than at other times. Expect about 2 weeks of logging before results mean much. These are patterns, not proof.

---

*Not medical advice.* Contact your care team for heavy bleeding, black/tarry stool, fever, or severe or worsening pain.

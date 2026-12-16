# Gut Log (crohns-tracker)

A private tracker for Crohn's symptoms: log bowel movements on the **Bristol stool scale** with pain, urgency, blood and other symptoms, plus gas-only trips, **cramping, food, drinks, stress, sleep and infusions**. It shows trends, flags foods that tend to come before bad days, and makes a one-page report for your doctor.

**Private by design:** all data stays on your device; the app itself never goes online. In the Android app, **automatic backup** keeps a copy in a file you choose (e.g. in Google Drive, which uploads it), optionally locked with a passcode.

## Get it

- **Android app + widget (recommended):** [Download](https://github.com/Bergie15/crohns-tracker/releases/download/android-latest/gut-log.apk) · [Install & update guide](ANDROID.md)
- **Web app (any phone or computer):** https://bergie15.github.io/crohns-tracker/. On iPhone use Share → Add to Home Screen.

The Android app and the web app keep separate data. Move entries between them with **Settings → Download backup** in one, then **Restore** in the other.

## What it does

Three tabs and one **+** button:

| | |
|---|---|
| **Today** | A row of chips for the day (cramping, meals, fluids, check-in, next infusion, next appointment; tap one to open it), the stool logger (tap a Bristol type or **Gas only**, add urgency, blood, mucus and pain, then **Log**), and a timeline of everything logged that day. Pick an earlier day from the date strip. The gear opens **Settings** |
| **Calendar** | **Month:** appointments, tests, meds pickups and trips (multi-day events as bars), logged and upcoming infusions, and two bubbles per day: bowel movements (colored by how the day went) and cramping (purple). Tap a day for a pop-up with its details. **List:** everything logged, by day; tap to edit |
| **Insights** | **Overview:** three headline numbers (bowel movements a day, liquid a day, days with blood) against the previous period, one chart, then folding sections for pain, cramping, infusion cycle, food and drinks, stool types, time of day and a daily table. **Food triggers:** foods that are well tolerated vs. foods to watch (problems within 2–24 h), plus stress/sleep/pain connections. The **doctor report** is at the top and bottom |
| **+** | Add anything: bowel movement, cramping or a drink (both save right in the sheet), food, check-in, infusion or event |
| **Settings** | Automatic backup (Android), backup & restore, CSV export, infusion schedule (default every 8 weeks), reaction window, theme |

**Doctor report:** a one-page summary for 14/30/90 days compared with the period before: stool frequency, liquid stools, blood, urgency, night-time bowel movements, pain, red flags, infusions and your questions. Print or save as PDF. Or **share it as a link**: the report travels inside the link (optionally locked with a passcode, and set to expire after 1–7 days), opens in any browser via `share.html`, and is never stored on a server.

**Android widgets:** a small **quick** widget (tap a stool type to log it now, with Undo; plus cramp and water) and a **full** one (type, pain, urgency, blood/mucus, "15 min ago" timing, or cramping). Both show today's count, how the day is going and the next infusion or appointment. The app never has to open.

## How it's built

- **Web app:** plain HTML/CSS/JS (`index.html`, `css/`, `js/app.js`; the doctor report and share links are in `js/report.js`, the link viewer is `share.html`), no build step. GitHub Pages serves `main`. Run locally with `python3 -m http.server`.
- **Android:** `android/` wraps the same web app in a native shell with no internet permission, plus the widget. GitHub Actions builds every push; pushes to `main` publish a signed APK to the [android-latest release](https://github.com/Bergie15/crohns-tracker/releases/tag/android-latest). Signing details are in [ANDROID.md](ANDROID.md#for-the-repo-owner-how-builds-work).

## Triggers, briefly

A bowel movement counts as a **problem** if it's loose (type 6–7), pain 4+, has blood or mucus, or is urgent. A food is flagged as a **possible trigger** once you've had it 3+ times and problems are at least 15 points more common afterwards than at other times. Expect about 2 weeks of logging before results mean much. These are patterns, not proof.

---

*Not medical advice.* Contact your care team for heavy bleeding, black/tarry stool, fever, or severe or worsening pain.

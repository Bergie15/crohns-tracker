# Gut Log (crohns-tracker)

A private tracker for Crohn's symptoms: log bowel movements on the **Bristol stool scale** with pain, urgency, blood and other symptoms, plus gas-only trips, **cramping, food, drinks, stress, sleep and infusions**. It shows trends, flags foods that tend to come before bad days, and makes a one-page report for your doctor.

**Private by design:** all data stays on your device. Nothing is uploaded.

## Get it

- **Android app + widget (recommended):** [Download](https://github.com/Bergie15/crohns-tracker/releases/download/android-latest/gut-log.apk) · [Install & update guide](ANDROID.md)
- **Web app (any phone or computer):** https://bergie15.github.io/crohns-tracker/. On iPhone use Share → Add to Home Screen.

The Android app and the web app keep separate data. Move entries between them with **Settings → Download backup** in one, then **Restore** in the other.

## What it does

| Tab | |
|---|---|
| **Today** | Tap a Bristol type (or **Gas only**, which counts as a bowel movement), add details (urgency, blood, mucus, pain) and **Log**; one-tap **cramping** (mild/moderate/severe); plus the day's food, fluids, stress/sleep check-in and next infusion. **+** opens full forms (food, drink, check-in, cramping, infusion, appointment/event) |
| **Calendar** | Month view of appointments, tests, meds pickups and trips (**+** to add; multi-day events show as bars), logged and upcoming infusions, and a colored count of each day's bowel movements. Tap a day for details. Today shows what's **coming up** in the next 2 weeks |
| **History** | Everything by day; tap to edit or delete |
| **Insights** | Totals for urgency, blood and mucus, trend line, symptom calendar, infusion-cycle comparison, and the **doctor report** |
| **Triggers** | Foods that are well tolerated vs. foods to watch (problems within 2–24 h), plus stress/sleep/pain connections |
| **Settings** | Backup & restore, CSV export, infusion schedule (default every 8 weeks), reaction window, theme |

**Doctor report:** a one-page summary for 14/30/90 days compared with the period before: stool frequency, liquid stools, blood, urgency, night-time bowel movements, pain, red flags, infusions and your questions. Print or save as PDF. Or **share it as a link**: the report travels inside the link (optionally locked with a passcode, and set to expire after 1–7 days), opens in any browser via `share.html`, and is never stored on a server.

**Android widget:** the whole stool log form on your home screen (type or gas only, pain, urgency, blood, symptoms, color), timed when you tap **Log ✓**, plus a **Cramp** button that logs cramping using the pain row as severity. The app never has to open.

## How it's built

- **Web app:** plain HTML/CSS/JS (`index.html`, `css/`, `js/app.js`; the doctor report and share links are in `js/report.js`, the link viewer is `share.html`), no build step. GitHub Pages serves `main`. Run locally with `python3 -m http.server`.
- **Android:** `android/` wraps the same web app in a native shell with no internet permission, plus the widget. GitHub Actions builds every push; pushes to `main` publish a signed APK to the [android-latest release](https://github.com/Bergie15/crohns-tracker/releases/tag/android-latest). Signing details are in [ANDROID.md](ANDROID.md#for-the-repo-owner-how-builds-work).

## Triggers, briefly

A bowel movement counts as a **problem** if it's loose (type 6–7), pain 4+, has blood or mucus, or is urgent. A food is flagged as a **possible trigger** once you've had it 3+ times and problems are at least 15 points more common afterwards than at other times. Expect about 2 weeks of logging before results mean much. These are patterns, not proof.

---

*Not medical advice.* Contact your care team for heavy bleeding, black/tarry stool, fever, or severe or worsening pain.

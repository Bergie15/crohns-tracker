# Gut Log (crohns-tracker)

A private tracker for Crohn's symptoms: log bowel movements on the **Bristol stool scale** with pain, urgency, blood (and where you saw it: bowl, toilet paper, stool or mucus) and other symptoms, plus gas-only trips, **cramping, daily stress and infusions**, and keep a list of foods that agitate a flare. It shows trends and makes a report for your doctor.

**Private by design:** all data stays on your device; the app itself never goes online. In the Android app, **automatic backup** keeps a copy in a file you choose (e.g. in Google Drive, which uploads it), optionally locked with a passcode.

## Get it

- **Android app + widget (recommended):** [Download](https://github.com/Bergie15/crohns-tracker/releases/download/android-latest/gut-log.apk) · [Install & update guide](ANDROID.md)
- **Web app (any phone or computer):** https://bergie15.github.io/crohns-tracker/. On iPhone use Share → Add to Home Screen.

The Android app and the web app keep separate data. Move entries between them with **Settings → Download backup** in one, then **Restore** in the other.

## What it does

Four tabs and one **+** button:

| | |
|---|---|
| **Today** | A row of chips for the day (cramping, next infusion, next appointment; tap one to open it), a **stress** slider (1 very low to 5 very high, one rating per day), the stool logger (tap a Bristol type or **Gas only**, add urgency, mucus, pain and **Blood** (where you saw it and its color), then **Log**), and a timeline of everything logged that day. Pick an earlier day from the date strip. The gear opens **Settings** |
| **Calendar** | **Month:** appointments, tests, meds pickups and trips (multi-day events as bars), logged and upcoming infusions, and two bubbles per day: bowel movements (colored by how the day went) and cramping (purple). Tap a day for a pop-up with its details. **List:** everything logged, by day; tap to edit |
| **Insights** | **Overview:** three headline numbers (bowel movements a day, liquid a day, days with blood) against the previous period, one chart, then folding sections for pain, cramping, infusion cycle, stool types, time of day and a daily table. The **doctor report** is at the top and bottom |
| **Flare foods** | **Check a food:** type any food to see if it's one to hold off on in a flare or usually easier (or already on your list). **Meal guide:** for each group, foods to hold off on and gentler picks. Two lists of your own: **Can't tolerate** (foods you can't eat at any time) and **Bothers me in a flare**; both print on the doctor report. Type to add (commas add several), or tap a common trigger food to add it, grouped as Everyday, Birthday and American holidays (New Year's, Game day, Valentine's Day, St. Patrick's Day, Easter, Cinco de Mayo, Memorial Day, 4th of July, Labor Day, Halloween, Thanksgiving, Christmas), listed in the order they come up; the next holiday opens first from 3 weeks out. Tap × to remove. The list prints on the doctor report |
| **+** | Add anything: bowel movement, cramping or stress (both save right in the sheet), infusion or event |
| **Settings** | Automatic backup (Android), backup & restore, CSV export, infusion schedule (default every 8 weeks), theme |

**Doctor report:** a summary for 14/30/90 days compared with the period before, in the order doctors ask: frequency (and liquid stools), urgency, pain, blood, mucus, the last infusion, and time of day; then red flags, infusion cycles, stress, your flare foods and your questions. **Save as PDF** opens the print screen (choose *Save as PDF*), so you can email it, text it or upload it to a patient portal.

**Android widgets:** a small **quick** widget (tap a stool type to log it now, with Undo; plus cramp) and a **full** one (type, pain, urgency, blood/mucus, "15 min ago" timing, or cramping, plus a 5-step stress row for today). Both show today's count, how the day is going and the next infusion or appointment. The app never has to open.

## How it's built

- **Web app:** plain HTML/CSS/JS (`index.html`, `css/`, `js/app.js`; the doctor report and the backup encryption are in `js/report.js`), no build step. GitHub Pages serves `main`. Run locally with `python3 -m http.server`.
- **Android:** `android/` wraps the same web app in a native shell with no internet permission, plus the widget. GitHub Actions builds every push; pushes to `main` publish a signed APK to the [android-latest release](https://github.com/Bergie15/crohns-tracker/releases/tag/android-latest). Signing details are in [ANDROID.md](ANDROID.md#for-the-repo-owner-how-builds-work).

## Triggers, briefly

A bowel movement counts as a **problem** if it's loose (type 6–7), pain 4+, has blood or mucus, or is urgent. Expect about 2 weeks of logging before trends mean much.

---

*Not medical advice.* Contact your care team for heavy bleeding, black/tarry stool, fever, or severe or worsening pain.

package io.github.bergie15.gutlog

import android.content.Context
import android.text.format.DateFormat
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.TextStyle
import java.time.temporal.ChronoUnit
import java.util.Locale

/**
 * What the widgets' header says about today: how many bowel movements, when
 * the last one was, how the day is going (the same rule as the app's Today
 * screen), and the next infusion or appointment.
 */
class Today(
    val count: Int,
    val lastTime: String,
    val status: Int,      // 0 nothing yet, 1 normal, 2 watch, 3 blood noted
    val next: String,
    val stress: Int       // today's stress 1-5, 0 = not rated
) {
    /** "3 today · last 8:14 AM" */
    fun headline(): String =
        if (count == 0) "None today" else "$count today · last $lastTime"

    fun statusLabel(): String = when (status) {
        3 -> "Blood"
        2 -> "Watch"
        1 -> "Normal"
        else -> ""
    }

    fun statusColor(context: Context): Int = context.getColor(
        when (status) {
            3 -> R.color.widget_danger
            2 -> R.color.widget_warn
            else -> R.color.widget_accent
        }
    )

    companion object {
        private const val PREFS = "widget_summary"
        private const val KEY = "summary"
        private val BLOOD = setOf("blood_bright", "blood_dark", "black_tarry", "pus",
            "blood_bowl", "blood_paper", "blood_stool", "blood_mucus")

        /** Upcoming infusion and events, sent by the app (see Bridge.setSummary). */
        fun saveSummary(context: Context, json: String) {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, json).apply()
        }

        fun load(context: Context): Today {
            val zone = ZoneId.systemDefault()
            val today = LocalDate.now(zone)
            val gone = Store.deletedIds(context)
            val bms = ArrayList<JSONObject>()
            val seen = HashSet<String>()
            val dayId = "day-$today"
            var stress = 0
            fun collect(arr: JSONArray?) {
                if (arr == null) return
                for (i in 0 until arr.length()) {
                    val e = arr.optJSONObject(i) ?: continue
                    val id = e.optString("id")
                    // Later copies (the widget's queue) win over the app's stored one.
                    if (id == dayId) { stress = e.optInt("stress", 0).coerceIn(0, 5); continue }
                    if (e.optString("type") != "bm" || id in gone || !seen.add(id)) continue
                    val day = try { Instant.parse(e.optString("ts")).atZone(zone).toLocalDate() } catch (_: Exception) { null }
                    if (day == today) bms.add(e)
                }
            }
            collect(try { JSONObject(Store.read(context) ?: "{}").optJSONArray("entries") } catch (_: Exception) { null })
            collect(try { JSONArray(Store.pending(context)) } catch (_: Exception) { null })

            var lastTime = ""
            var status = 0
            if (bms.isNotEmpty()) {
                val last = bms.maxByOrNull { it.optString("ts") }!!
                lastTime = DateFormat.getTimeFormat(context).format(java.util.Date(Instant.parse(last.optString("ts")).toEpochMilli()))
                val abn = bms.flatMap { e -> e.optJSONArray("abnormalities")?.let { a -> (0 until a.length()).map { a.optString(it) } } ?: emptyList() }
                status = when {
                    abn.any { it in BLOOD } -> 3
                    bms.size >= 6 || bms.any { it.optInt("bristol") >= 6 || it.optInt("urgency") >= 2 || it.optInt("pain") >= 7 } -> 2
                    else -> 1
                }
            }
            return Today(bms.size, lastTime, status, nextLine(context, today), stress)
        }

        /** "Infusion in 12 days · GI visit Mon 10:15 AM" */
        private fun nextLine(context: Context, today: LocalDate): String {
            val s = try {
                JSONObject(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null) ?: return "")
            } catch (_: Exception) { return "" }
            val parts = ArrayList<String>()
            val due = try { LocalDate.parse(s.optString("infDue")) } catch (_: Exception) { null }
            if (due != null) {
                val days = ChronoUnit.DAYS.between(today, due)
                parts.add(when {
                    days < 0 -> "Infusion overdue ${-days} ${if (days == -1L) "day" else "days"}"
                    days == 0L -> "Infusion today"
                    days == 1L -> "Infusion tomorrow"
                    else -> "Infusion in $days days"
                })
            }
            val events = s.optJSONArray("events")
            if (events != null) {
                for (i in 0 until events.length()) {
                    val e = events.optJSONObject(i) ?: continue
                    val start = try { LocalDate.parse(e.optString("date")) } catch (_: Exception) { continue }
                    val end = try { LocalDate.parse(e.optString("endDate")) } catch (_: Exception) { start }
                    if (end.isBefore(today)) continue
                    val days = ChronoUnit.DAYS.between(today, start)
                    val day = when {
                        days <= 0 -> "today"
                        days == 1L -> "tomorrow"
                        days < 7 -> start.dayOfWeek.getDisplayName(TextStyle.SHORT, Locale.getDefault())
                        else -> "${start.month.getDisplayName(TextStyle.SHORT, Locale.getDefault())} ${start.dayOfMonth}"
                    }
                    val time = e.optString("time").takeIf { Regex("\\d{2}:\\d{2}").matches(it) }?.let {
                        val t = LocalTime.parse(it)
                        " " + DateFormat.getTimeFormat(context).format(java.util.Date(today.atTime(t).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()))
                    } ?: ""
                    parts.add("${e.optString("title").take(30)} $day$time")
                    break
                }
            }
            return parts.joinToString(" · ")
        }

        /** Redraw every Gut Log widget. */
        fun updateWidgets(context: Context) {
            BristolWidget.updateAll(context)
            QuickWidget.updateAll(context)
        }
    }
}

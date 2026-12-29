package io.github.bergie15.gutlog

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

/** What's currently selected on one widget, kept between taps. */
class Draft(
    var type: Int = 0,         // 1-7 Bristol type, 8 = gas only, 0 = nothing picked
    var pain: Int = 0,         // pain, or cramp severity in cramp mode
    var urgency: Int = 0,
    var abn: Int = 0,          // bit i = ABNORMALITIES[i]
    var color: Int = -1,       // index into COLORS, -1 = none
    var message: String = "",  // "Type 6 logged 8:14 AM", shown with Undo
    var mode: Int = 0,         // full widget: MODE_BM or MODE_CRAMP; quick widget: 1 = choosing cramp severity
    var whenIdx: Int = 0,      // index into AGO_MINUTES
    var lastId: String = "",   // the entry Undo would remove
    var lastAt: Long = 0L
) {
    fun reset() {
        type = 0
        pain = 0
        urgency = 0
        abn = 0
        color = -1
        whenIdx = 0
    }

    /** Remember a logged entry so Undo can take it back. */
    fun logged(entry: JSONObject, msg: String) {
        lastId = entry.optString("id")
        lastAt = System.currentTimeMillis()
        message = msg
    }

    fun clearLogged() {
        lastId = ""
        lastAt = 0L
        message = ""
    }

    /** Undo is offered for a couple of minutes after logging. */
    fun canUndo(): Boolean = lastId.isNotEmpty() && System.currentTimeMillis() - lastAt < UNDO_MS

    fun abnormalities(): List<String> = ABNORMALITIES.filterIndexed { i, _ -> abn and (1 shl i) != 0 }

    fun colorId(): String? = COLORS.getOrNull(color)

    /** An entry in the same shape the web app stores. */
    fun toEntry(millis: Long): JSONObject {
        val iso = iso(millis)
        return JSONObject()
            .put("id", UUID.randomUUID().toString())
            .put("type", "bm")
            .put("ts", iso)
            .put("bristol", if (type == GAS_ONLY) 0 else type)
            .put("pain", pain)
            .put("urgency", urgency)
            .put("abnormalities", JSONArray(abnormalities()))
            .put("color", colorId() ?: JSONObject.NULL)
            .put("notes", "")
            .put("source", "widget")
            .put("createdAt", iso)
            .put("updatedAt", iso)
    }

    /** A cramping entry; the pain row doubles as severity (0 = not rated). */
    fun toCrampEntry(millis: Long): JSONObject = crampEntry(millis, if (pain > 0) pain else null)

    companion object {
        const val GAS_ONLY = 8
        const val MODE_BM = 0
        const val MODE_CRAMP = 1
        const val UNDO_MS = 2 * 60 * 1000L
        // The full widget's "When" row: now, or this many minutes ago.
        val AGO_MINUTES = intArrayOf(0, 15, 30, 60)

        private fun iso(millis: Long): String = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
            .apply { timeZone = TimeZone.getTimeZone("UTC") }
            .format(java.util.Date(millis))

        fun crampEntry(millis: Long, severity: Int?): JSONObject {
            val iso = iso(millis)
            return JSONObject()
                .put("id", UUID.randomUUID().toString())
                .put("type", "cramp")
                .put("ts", iso)
                .put("severity", severity ?: JSONObject.NULL)
                .put("duration", JSONObject.NULL)
                .put("location", JSONObject.NULL)
                .put("notes", "")
                .put("source", "widget")
                .put("createdAt", iso)
                .put("updatedAt", iso)
        }

        /**
         * Today's stress (1-5), as the app stores it: one entry per day with
         * the id "day-YYYY-MM-DD". The app merges it into an existing day.
         */
        fun stressEntry(stress: Int): JSONObject {
            val today = java.time.LocalDate.now()
            val now = iso(System.currentTimeMillis())
            val midnight = today.atStartOfDay(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli()
            return JSONObject()
                .put("id", "day-$today")
                .put("type", "day")
                .put("date", today.toString())
                .put("ts", iso(midnight))
                .put("stress", stress)
                .put("notes", "")
                .put("source", "widget")
                .put("createdAt", now)
                .put("updatedAt", now)
        }

        // Same ids as the web app's ABNORMALITIES and COLORS. New ids go at the
        // end so the bits of drafts already saved keep their meaning.
        val ABNORMALITIES = listOf(
            "blood_bright", "blood_dark", "black_tarry", "mucus", "pus",
            "undigested", "greasy", "foul", "straining", "incomplete", "gas",
            "blood_bowl", "blood_paper", "blood_stool", "blood_mucus"
        )
        val COLORS = listOf("brown", "light_brown", "dark_brown", "yellow", "green", "red", "black", "pale")

        private const val PREFS = "widget_drafts"

        fun load(context: Context, id: Int): Draft {
            val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            return Draft(
                p.getInt("type_$id", 0), p.getInt("pain_$id", 0), p.getInt("urg_$id", 0),
                p.getInt("abn_$id", 0), p.getInt("color_$id", -1), p.getString("msg_$id", "") ?: "",
                p.getInt("mode_$id", 0), p.getInt("when_$id", 0), p.getString("last_$id", "") ?: "",
                p.getLong("lastAt_$id", 0L)
            )
        }

        fun save(context: Context, id: Int, d: Draft) {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putInt("type_$id", d.type).putInt("pain_$id", d.pain).putInt("urg_$id", d.urgency)
                .putInt("abn_$id", d.abn).putInt("color_$id", d.color).putString("msg_$id", d.message)
                .putInt("mode_$id", d.mode).putInt("when_$id", d.whenIdx).putString("last_$id", d.lastId)
                .putLong("lastAt_$id", d.lastAt)
                .apply()
        }

        fun clear(context: Context, id: Int) {
            val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val e = p.edit()
            listOf("type", "pain", "urg", "abn", "color", "msg", "mode", "when", "last", "lastAt").forEach { e.remove("${it}_$id") }
            e.apply()
        }
    }
}

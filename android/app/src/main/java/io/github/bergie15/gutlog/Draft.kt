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
    var type: Int = 0,
    var pain: Int = 0,
    var flags: Int = 0,
    var message: String = "",
    var messageAt: Long = 0
) {
    fun reset() {
        type = 0
        pain = 0
        flags = 0
    }

    fun urgency(): Int = when {
        flags and BristolWidget.FLAG_ACCIDENT != 0 -> 3
        flags and BristolWidget.FLAG_URGENT != 0 -> 2
        else -> 0
    }

    fun abnormalities(): List<String> = buildList {
        if (flags and BristolWidget.FLAG_BLOOD != 0) add("blood_bright")
        if (flags and BristolWidget.FLAG_MUCUS != 0) add("mucus")
    }

    /** An entry in the same shape the web app stores. */
    fun toEntry(millis: Long): JSONObject {
        val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
            .apply { timeZone = TimeZone.getTimeZone("UTC") }
            .format(java.util.Date(millis))
        return JSONObject()
            .put("id", UUID.randomUUID().toString())
            .put("type", "bm")
            .put("ts", iso)
            .put("bristol", type)
            .put("pain", pain)
            .put("urgency", urgency())
            .put("abnormalities", JSONArray(abnormalities()))
            .put("color", JSONObject.NULL)
            .put("notes", "")
            .put("source", "widget")
            .put("createdAt", iso)
            .put("updatedAt", iso)
    }

    companion object {
        private const val PREFS = "widget_drafts"

        fun load(context: Context, id: Int): Draft {
            val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            return Draft(
                p.getInt("type_$id", 0), p.getInt("pain_$id", 0), p.getInt("flags_$id", 0),
                p.getString("msg_$id", "") ?: "", p.getLong("msgAt_$id", 0)
            )
        }

        fun save(context: Context, id: Int, d: Draft) {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putInt("type_$id", d.type).putInt("pain_$id", d.pain).putInt("flags_$id", d.flags)
                .putString("msg_$id", d.message).putLong("msgAt_$id", d.messageAt)
                .apply()
        }

        fun clear(context: Context, id: Int) {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .remove("type_$id").remove("pain_$id").remove("flags_$id")
                .remove("msg_$id").remove("msgAt_$id")
                .apply()
        }
    }
}

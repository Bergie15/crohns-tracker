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
    var pain: Int = 0,
    var urgency: Int = 0,
    var abn: Int = 0,          // bit i = ABNORMALITIES[i]
    var color: Int = -1,       // index into COLORS, -1 = none
    var message: String = ""
) {
    fun reset() {
        type = 0
        pain = 0
        urgency = 0
        abn = 0
        color = -1
    }

    fun abnormalities(): List<String> = ABNORMALITIES.filterIndexed { i, _ -> abn and (1 shl i) != 0 }

    fun colorId(): String? = COLORS.getOrNull(color)

    private fun iso(millis: Long): String = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        .apply { timeZone = TimeZone.getTimeZone("UTC") }
        .format(java.util.Date(millis))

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
    fun toCrampEntry(millis: Long): JSONObject {
        val iso = iso(millis)
        return JSONObject()
            .put("id", UUID.randomUUID().toString())
            .put("type", "cramp")
            .put("ts", iso)
            .put("severity", if (pain > 0) pain else JSONObject.NULL)
            .put("duration", JSONObject.NULL)
            .put("location", JSONObject.NULL)
            .put("notes", "")
            .put("source", "widget")
            .put("createdAt", iso)
            .put("updatedAt", iso)
    }

    companion object {
        const val GAS_ONLY = 8

        // Same ids, in the same order, as the web app's ABNORMALITIES and COLORS.
        val ABNORMALITIES = listOf(
            "blood_bright", "blood_dark", "black_tarry", "mucus", "pus",
            "undigested", "greasy", "foul", "straining", "incomplete", "gas"
        )
        val COLORS = listOf("brown", "light_brown", "dark_brown", "yellow", "green", "red", "black", "pale")

        private const val PREFS = "widget_drafts"

        fun load(context: Context, id: Int): Draft {
            val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            return Draft(
                p.getInt("type_$id", 0), p.getInt("pain_$id", 0), p.getInt("urg_$id", 0),
                p.getInt("abn_$id", 0), p.getInt("color_$id", -1), p.getString("msg_$id", "") ?: ""
            )
        }

        fun save(context: Context, id: Int, d: Draft) {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putInt("type_$id", d.type).putInt("pain_$id", d.pain).putInt("urg_$id", d.urgency)
                .putInt("abn_$id", d.abn).putInt("color_$id", d.color).putString("msg_$id", d.message)
                .apply()
        }

        fun clear(context: Context, id: Int) {
            val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val e = p.edit()
            listOf("type", "pain", "urg", "abn", "color", "msg").forEach { e.remove("${it}_$id") }
            e.apply()
        }
    }
}

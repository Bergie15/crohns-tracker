package io.github.bergie15.gutlog

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.time.Instant
import java.time.ZoneId

/**
 * A copy of the web app's data in the app's private files directory. It is
 * included in Android's automatic backup and lets the widget show today's
 * numbers without starting the app.
 */
object Store {
    private const val FILE = "gutlog-store.json"
    private val lock = Any()

    fun write(context: Context, json: String) = synchronized(lock) {
        val dir = context.filesDir
        val tmp = File(dir, "$FILE.tmp")
        tmp.writeText(json)
        if (!tmp.renameTo(File(dir, FILE))) {
            File(dir, FILE).writeText(json)
            tmp.delete()
        }
    }

    fun read(context: Context): String? = synchronized(lock) {
        val f = File(context.filesDir, FILE)
        if (f.exists()) f.readText() else null
    }

    data class Today(val count: Int, val lastMillis: Long?)

    fun today(context: Context): Today {
        val json = read(context) ?: return Today(0, null)
        return try {
            val entries = JSONObject(json).optJSONArray("entries") ?: return Today(0, null)
            val zone = ZoneId.systemDefault()
            val today = java.time.LocalDate.now(zone)
            var count = 0
            var last: Long? = null
            for (i in 0 until entries.length()) {
                val e = entries.optJSONObject(i) ?: continue
                if (e.optString("type") != "bm") continue
                val t = Instant.parse(e.optString("ts"))
                if (t.atZone(zone).toLocalDate() == today) {
                    count++
                    if (last == null || t.toEpochMilli() > last) last = t.toEpochMilli()
                }
            }
            Today(count, last)
        } catch (_: Exception) {
            Today(0, null)
        }
    }
}

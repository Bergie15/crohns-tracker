package io.github.bergie15.gutlog

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/**
 * App-private files, included in Android's automatic backup:
 *  - a copy of the web app's whole store (written by the app on every save)
 *  - entries logged from the widget that the app hasn't picked up yet
 */
object Store {
    private const val FILE = "gutlog-store.json"
    private const val PENDING = "widget-pending.json"
    private val lock = Any()

    private fun writeAtomic(context: Context, name: String, text: String) {
        val dir = context.filesDir
        val tmp = File(dir, "$name.tmp")
        tmp.writeText(text)
        if (!tmp.renameTo(File(dir, name))) {
            File(dir, name).writeText(text)
            tmp.delete()
        }
    }

    private fun readFile(context: Context, name: String): String? {
        val f = File(context.filesDir, name)
        return if (f.exists()) f.readText() else null
    }

    fun write(context: Context, json: String) = synchronized(lock) { writeAtomic(context, FILE, json) }

    fun read(context: Context): String? = synchronized(lock) { readFile(context, FILE) }

    // --- Widget entries waiting for the app ---

    private fun pendingArray(context: Context): JSONArray =
        try { JSONArray(readFile(context, PENDING) ?: "[]") } catch (_: Exception) { JSONArray() }

    fun addPending(context: Context, entry: JSONObject) = synchronized(lock) {
        val arr = pendingArray(context)
        arr.put(entry)
        writeAtomic(context, PENDING, arr.toString())
    }

    fun pending(context: Context): String = synchronized(lock) { pendingArray(context).toString() }

    /** Remove entries the app has saved into its own store. */
    fun ackPending(context: Context, idsJson: String) = synchronized(lock) {
        val done = try {
            val a = JSONArray(idsJson)
            (0 until a.length()).map { a.optString(it) }.toSet()
        } catch (_: Exception) { emptySet() }
        val arr = pendingArray(context)
        val keep = JSONArray()
        for (i in 0 until arr.length()) {
            val e = arr.optJSONObject(i) ?: continue
            if (e.optString("id") !in done) keep.put(e)
        }
        writeAtomic(context, PENDING, keep.toString())
    }

    // --- Summary for the widget ---

    data class Today(val count: Int, val lastMillis: Long?)

    fun today(context: Context): Today = synchronized(lock) {
        val zone = ZoneId.systemDefault()
        val today = LocalDate.now(zone)
        val seen = HashSet<String>()
        var count = 0
        var last: Long? = null
        fun scan(arr: JSONArray?) {
            if (arr == null) return
            for (i in 0 until arr.length()) {
                val e = arr.optJSONObject(i) ?: continue
                if (e.optString("type") != "bm" || !seen.add(e.optString("id"))) continue
                val t = try { Instant.parse(e.optString("ts")) } catch (_: Exception) { continue }
                if (t.atZone(zone).toLocalDate() == today) {
                    count++
                    if (last == null || t.toEpochMilli() > last!!) last = t.toEpochMilli()
                }
            }
        }
        try { scan(JSONObject(readFile(context, FILE) ?: "{}").optJSONArray("entries")) } catch (_: Exception) {}
        scan(pendingArray(context))
        Today(count, last)
    }
}

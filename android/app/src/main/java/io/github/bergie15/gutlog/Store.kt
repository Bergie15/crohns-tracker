package io.github.bergie15.gutlog

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * App-private files, included in Android's automatic backup:
 *  - a copy of the web app's whole store (written by the app on every save)
 *  - entries logged from the widget that the app hasn't picked up yet
 *  - ids of widget entries undone after the app already saved them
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

    /** Take back an entry the widget just logged. False if the app already has it. */
    fun removePending(context: Context, id: String): Boolean = synchronized(lock) {
        val arr = pendingArray(context)
        val keep = JSONArray()
        var found = false
        for (i in 0 until arr.length()) {
            val e = arr.optJSONObject(i) ?: continue
            if (e.optString("id") == id) found = true else keep.put(e)
        }
        if (found) writeAtomic(context, PENDING, keep.toString())
        found
    }

    // --- Widget entries undone after the app already saved them ---

    private const val DELETED = "widget-deleted.json"

    private fun deletedArray(context: Context): JSONArray =
        try { JSONArray(readFile(context, DELETED) ?: "[]") } catch (_: Exception) { JSONArray() }

    fun addDeleted(context: Context, id: String) = synchronized(lock) {
        val arr = deletedArray(context)
        arr.put(id)
        writeAtomic(context, DELETED, arr.toString())
    }

    fun deleted(context: Context): String = synchronized(lock) { deletedArray(context).toString() }

    fun deletedIds(context: Context): Set<String> = synchronized(lock) {
        val arr = deletedArray(context)
        (0 until arr.length()).map { arr.optString(it) }.toSet()
    }

    /** The app has removed these ids from its store. */
    fun ackDeleted(context: Context, idsJson: String) = synchronized(lock) {
        val done = try {
            val a = JSONArray(idsJson)
            (0 until a.length()).map { a.optString(it) }.toSet()
        } catch (_: Exception) { emptySet() }
        val arr = deletedArray(context)
        val keep = JSONArray()
        for (i in 0 until arr.length()) if (arr.optString(i) !in done) keep.put(arr.optString(i))
        writeAtomic(context, DELETED, keep.toString())
    }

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
}

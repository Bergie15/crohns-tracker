package io.github.bergie15.gutlog

import android.webkit.JavascriptInterface

/** Exposed to the web app as `window.GutLogAndroid`. */
class Bridge(private val activity: MainActivity) {

    /** Mirror the whole store to app-private storage and refresh widgets. */
    @JavascriptInterface
    fun persist(json: String) {
        Store.write(activity, json)
        Today.updateWidgets(activity)
    }

    /** Next infusion and upcoming events, for the widgets' header. */
    @JavascriptInterface
    fun setSummary(json: String) {
        Today.saveSummary(activity, json)
        Today.updateWidgets(activity)
    }

    /** Widget entries undone after the app saved them (JSON array of ids). */
    @JavascriptInterface
    fun takeDeleted(): String = Store.deleted(activity)

    /** The app has removed these ids from its store. */
    @JavascriptInterface
    fun ackDeleted(idsJson: String) {
        Store.ackDeleted(activity, idsJson)
    }

    /** The mirrored store, or "" if there isn't one. */
    @JavascriptInterface
    fun restore(): String = Store.read(activity) ?: ""

    /** Entries logged from the widget, as a JSON array. */
    @JavascriptInterface
    fun takePending(): String = Store.pending(activity)

    /** The app has saved these widget entries (JSON array of ids). */
    @JavascriptInterface
    fun ackPending(idsJson: String) {
        Store.ackPending(activity, idsJson)
    }

    @JavascriptInterface
    fun saveFile(name: String, mime: String, content: String) {
        activity.runOnUiThread { activity.saveFile(name, mime, content) }
    }

    /** Open Android's print screen for a page (the doctor report); it can save a PDF. */
    @JavascriptInterface
    fun printHtml(html: String, title: String) {
        activity.runOnUiThread { activity.printHtml(html, title) }
    }

    // --- Automatic backup ---

    /** Let the user pick (or create) the backup file, e.g. in Google Drive. */
    @JavascriptInterface
    fun chooseBackupFile(name: String) {
        activity.runOnUiThread { activity.chooseBackupFile(name) }
    }

    /** Overwrite the backup file. Returns "" on success, or a message. */
    @JavascriptInterface
    fun writeBackup(content: String): String = Backup.write(activity, content)

    /** The backup file's name, or "" when none is set. */
    @JavascriptInterface
    fun backupTarget(): String = Backup.label(activity)

    @JavascriptInterface
    fun clearBackupTarget() {
        Backup.forget(activity)
    }

    @JavascriptInterface
    fun quickDone(message: String) {
        activity.runOnUiThread { activity.quickDone(message) }
    }
}

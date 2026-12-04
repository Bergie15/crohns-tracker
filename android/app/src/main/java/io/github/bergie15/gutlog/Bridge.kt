package io.github.bergie15.gutlog

import android.webkit.JavascriptInterface

/** Exposed to the web app as `window.GutLogAndroid`. */
class Bridge(private val activity: MainActivity) {

    /** Mirror the whole store to app-private storage and refresh widgets. */
    @JavascriptInterface
    fun persist(json: String) {
        Store.write(activity, json)
        BristolWidget.updateAll(activity)
    }

    /** The mirrored store, or "" if there isn't one. */
    @JavascriptInterface
    fun restore(): String = Store.read(activity) ?: ""

    @JavascriptInterface
    fun saveFile(name: String, mime: String, content: String) {
        activity.runOnUiThread { activity.saveFile(name, mime, content) }
    }

    @JavascriptInterface
    fun quickDone(message: String) {
        activity.runOnUiThread { activity.quickDone(message) }
    }
}

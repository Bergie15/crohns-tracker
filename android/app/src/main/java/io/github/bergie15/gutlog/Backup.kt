package io.github.bergie15.gutlog

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns

/**
 * The automatic backup file: a document the user picked once (for example
 * in Google Drive) that the app overwrites with the latest data. The app
 * itself never goes online; whatever app owns the file (e.g. Drive) uploads it.
 */
object Backup {
    private const val PREFS = "backup"
    private const val KEY_URI = "uri"
    const val FLAGS = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun uri(context: Context): Uri? = prefs(context).getString(KEY_URI, null)?.let(Uri::parse)

    /** Remember the picked file and keep access to it after the app restarts. */
    fun remember(context: Context, uri: Uri) {
        try {
            context.contentResolver.takePersistableUriPermission(uri, FLAGS)
        } catch (_: SecurityException) {
            // Some providers don't offer lasting access; writes will then fail
            // after a restart and the app asks the user to pick the file again.
        }
        prefs(context).edit().putString(KEY_URI, uri.toString()).apply()
    }

    fun forget(context: Context) {
        val uri = uri(context)
        if (uri != null) {
            try {
                context.contentResolver.releasePersistableUriPermission(uri, FLAGS)
            } catch (_: Exception) {
            }
        }
        prefs(context).edit().remove(KEY_URI).apply()
    }

    /** The file's name as the user sees it, or "" when none is set. */
    fun label(context: Context): String {
        val uri = uri(context) ?: return ""
        return try {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            } ?: "your backup file"
        } catch (_: Exception) {
            "your backup file"
        }
    }

    /** Overwrite the backup file. Returns "" on success, or a message for the user. */
    fun write(context: Context, content: String): String {
        val uri = uri(context) ?: return "No backup file is chosen."
        val bytes = content.toByteArray()
        // "wt" truncates first; not every provider supports it, so try the
        // other overwrite modes before giving up.
        for (mode in arrayOf("wt", "rwt")) {
            try {
                val out = context.contentResolver.openOutputStream(uri, mode) ?: continue
                out.use { it.write(bytes) }
                return ""
            } catch (_: SecurityException) {
                return "Gut Log can no longer write to the backup file. Choose it again in Settings."
            } catch (_: java.io.FileNotFoundException) {
                return "The backup file is gone. Choose a new one in Settings."
            } catch (_: Exception) {
                // try the next mode
            }
        }
        return "Couldn't write the backup file. Choose it again in Settings."
    }
}

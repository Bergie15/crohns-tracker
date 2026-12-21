package io.github.bergie15.gutlog

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.print.PrintAttributes
import android.print.PrintManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.webkit.WebViewAssetLoader

/**
 * Hosts the Gut Log web app (bundled in assets) in a WebView. Everything is
 * served locally through WebViewAssetLoader; the app has no network access.
 */
class MainActivity : Activity() {

    private lateinit var web: WebView
    private var pageLoaded = false
    private data class QuickLog(
        val bristol: Int, val ts: Long, val pain: Int, val urgency: Int, val abnormalities: String, val color: String
    )
    private var pendingQuick: QuickLog? = null

    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingSave: String? = null
    private var printPage: WebView? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        web = WebView(this)
        setContentView(web)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            setSupportZoom(false)
        }
        web.addJavascriptInterface(Bridge(this), "GutLogAndroid")

        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.url.host == HOST) return false
                // Any outside link opens in the phone's browser instead.
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, request.url))
                } catch (_: ActivityNotFoundException) {
                }
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                pageLoaded = true
                runPendingQuick()
            }
        }

        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                view: WebView,
                callback: ValueCallback<Array<Uri>>,
                params: FileChooserParams
            ): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                val pick = Intent(Intent.ACTION_GET_CONTENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*")
                return try {
                    startActivityForResult(pick, REQ_OPEN)
                    true
                } catch (_: ActivityNotFoundException) {
                    fileCallback = null
                    false
                }
            }
        }

        // A recreated activity (e.g. dark mode switch) must not re-log.
        if (savedInstanceState == null) handleIntent(intent)
        web.loadUrl("https://$HOST/assets/index.html")
    }

    override fun onResume() {
        super.onResume()
        if (pageLoaded) web.evaluateJavascript("window.GutLog && GutLog.syncWidget()", null)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    private fun handleIntent(intent: Intent?) {
        if (intent?.action != ACTION_QUICK_LOG) return
        // The time of the tap is the time of the bowel movement.
        pendingQuick = QuickLog(
            intent.getIntExtra(EXTRA_BRISTOL, 0),
            System.currentTimeMillis(),
            intent.getIntExtra(EXTRA_PAIN, 0),
            intent.getIntExtra(EXTRA_URGENCY, 0),
            intent.getStringExtra(EXTRA_ABN) ?: "",
            intent.getStringExtra(EXTRA_COLOR) ?: ""
        )
        setIntent(Intent(this, MainActivity::class.java))
        if (pageLoaded) runPendingQuick()
    }

    private fun runPendingQuick() {
        val q = pendingQuick ?: return
        pendingQuick = null
        val abn = q.abnormalities.replace(Regex("[^a-z_,]"), "")
        val color = q.color.replace(Regex("[^a-z_]"), "")
        web.evaluateJavascript(
            "window.GutLog && GutLog.quickLog(${q.bristol}, ${q.ts}, ${q.pain}, ${q.urgency}, '$abn', '$color')", null
        )
    }

    /** Called from JS: let the user choose where to save an export. */
    fun saveFile(name: String, mime: String, content: String) {
        pendingSave = content
        val create = Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(mime.ifBlank { "application/octet-stream" })
            .putExtra(Intent.EXTRA_TITLE, name)
        try {
            startActivityForResult(create, REQ_SAVE)
        } catch (_: ActivityNotFoundException) {
            pendingSave = null
            Toast.makeText(this, "No app available to save files", Toast.LENGTH_LONG).show()
        }
    }

    /** Called from JS: pick the file automatic backups go to. */
    fun chooseBackupFile(name: String) {
        val create = Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/json")
            .putExtra(Intent.EXTRA_TITLE, name)
            .addFlags(Backup.FLAGS or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        try {
            startActivityForResult(create, REQ_BACKUP)
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "No app available to save files", Toast.LENGTH_LONG).show()
        }
    }

    /**
     * Called from JS: print a stand-alone page (the doctor report) through
     * Android's print screen, where "Save as PDF" makes a PDF file. The page
     * is loaded into its own WebView, which must stay alive until printing ends.
     */
    fun printHtml(html: String, title: String) {
        val name = title.ifBlank { "Bowel symptom summary" }
        val page = WebView(this)
        page.settings.javaScriptEnabled = false
        page.webViewClient = object : WebViewClient() {
            private var started = false
            override fun onPageFinished(view: WebView, url: String) {
                if (started) return
                started = true
                val printer = getSystemService(Context.PRINT_SERVICE) as PrintManager
                val attrs = PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.NA_LETTER).build()
                printer.print(name, view.createPrintDocumentAdapter(name), attrs)
            }
        }
        printPage = page
        page.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
    }

    /** Called from JS after a widget quick log: back to the home screen. */
    fun quickDone(message: String) {
        if (message.isNotBlank()) Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
        moveTaskToBack(true)
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        when (requestCode) {
            REQ_OPEN -> {
                val uri = if (resultCode == RESULT_OK) data?.data else null
                fileCallback?.onReceiveValue(uri?.let { arrayOf(it) })
                fileCallback = null
            }
            REQ_BACKUP -> {
                val uri = if (resultCode == RESULT_OK) data?.data else null
                if (uri != null) Backup.remember(this, uri)
                web.evaluateJavascript("window.GutLog && GutLog.backupChosen && GutLog.backupChosen(${uri != null})", null)
            }
            REQ_SAVE -> {
                val content = pendingSave
                pendingSave = null
                val uri = data?.data
                if (resultCode != RESULT_OK || uri == null || content == null) return
                try {
                    contentResolver.openOutputStream(uri, "wt")!!.use { it.write(content.toByteArray()) }
                    Toast.makeText(this, "Saved", Toast.LENGTH_SHORT).show()
                } catch (e: Exception) {
                    Toast.makeText(this, "Couldn't save the file", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    /** Back closes an open pop-up in the page first (the calendar day sheet). */
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (!pageLoaded) {
            defaultBack()
            return
        }
        web.evaluateJavascript("!!(window.GutLog && GutLog.back && GutLog.back())") { handled ->
            if (handled != "true") defaultBack()
        }
    }

    @Suppress("DEPRECATION")
    private fun defaultBack() {
        if (web.canGoBack()) web.goBack() else super.onBackPressed()
    }

    override fun onDestroy() {
        web.destroy()
        super.onDestroy()
    }

    companion object {
        const val HOST = "appassets.androidplatform.net"
        const val ACTION_QUICK_LOG = "io.github.bergie15.gutlog.QUICK_LOG"
        const val EXTRA_BRISTOL = "bristol"
        const val EXTRA_PAIN = "pain"
        const val EXTRA_URGENCY = "urgency"
        const val EXTRA_ABN = "abnormalities"
        const val EXTRA_COLOR = "color"
        private const val REQ_OPEN = 1
        private const val REQ_SAVE = 2
        private const val REQ_BACKUP = 3
    }
}

package io.github.bergie15.gutlog

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.text.format.DateFormat
import android.view.View
import android.widget.RemoteViews

/**
 * The small home-screen log (4 x 2). Tapping a Bristol type logs it right
 * away, timed at the tap, and offers Undo for two minutes. Cramp asks how bad
 * (mild, moderate, severe); Details opens the full form in the app; Water
 * logs 8 oz. Entries are queued in [Store] like the full widget's.
 */
class QuickWidget : AppWidgetProvider() {

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        ids.forEach { update(context, manager, it) }
    }

    override fun onDeleted(context: Context, ids: IntArray) {
        ids.forEach { Draft.clear(context, it) }
    }

    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
        if (intent.action?.startsWith(PREFIX) != true || id == AppWidgetManager.INVALID_APPWIDGET_ID) {
            super.onReceive(context, intent)
            return
        }
        val value = intent.getIntExtra(EXTRA_VALUE, 0)
        val d = Draft.load(context, id)
        val now = System.currentTimeMillis()
        val time = DateFormat.getTimeFormat(context).format(java.util.Date(now))
        when (intent.action) {
            ACTION_TYPE -> {
                val entry = Draft(type = value).toEntry(now)
                Store.addPending(context, entry)
                d.logged(entry, if (value == Draft.GAS_ONLY) context.getString(R.string.widget_gas_logged, time)
                else context.getString(R.string.widget_logged, value, time))
                d.mode = 0
            }
            ACTION_CRAMP -> { d.mode = 1; d.clearLogged() }
            ACTION_CANCEL -> d.mode = 0
            ACTION_SEVERITY -> {
                val entry = Draft.crampEntry(now, value)
                Store.addPending(context, entry)
                d.logged(entry, context.getString(R.string.widget_cramp_logged, time))
                d.mode = 0
            }
            ACTION_WATER -> {
                val entry = Draft.waterEntry(now, 8)
                Store.addPending(context, entry)
                d.logged(entry, context.getString(R.string.widget_water_logged, time))
            }
            ACTION_UNDO -> BristolWidget.undo(context, d)
            ACTION_DETAILS -> {
                d.mode = 0
                d.clearLogged()
                Draft.save(context, id, d)
                update(context, AppWidgetManager.getInstance(context), id)
                context.startActivity(Intent(context, MainActivity::class.java)
                    .setAction(MainActivity.ACTION_QUICK_LOG)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                return
            }
        }
        Draft.save(context, id, d)
        Today.updateWidgets(context)
    }

    companion object {
        private const val PREFIX = "io.github.bergie15.gutlog.quick."
        private const val ACTION_TYPE = PREFIX + "TYPE"
        private const val ACTION_CRAMP = PREFIX + "CRAMP"
        private const val ACTION_CANCEL = PREFIX + "CANCEL"
        private const val ACTION_SEVERITY = PREFIX + "SEVERITY"
        private const val ACTION_WATER = PREFIX + "WATER"
        private const val ACTION_UNDO = PREFIX + "UNDO"
        private const val ACTION_DETAILS = PREFIX + "DETAILS"
        private const val EXTRA_VALUE = "value"

        private val TYPE_IDS = intArrayOf(R.id.q1, R.id.q2, R.id.q3, R.id.q4, R.id.q5, R.id.q6, R.id.q7, R.id.q8)

        fun updateAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            manager.getAppWidgetIds(ComponentName(context, QuickWidget::class.java)).forEach { update(context, manager, it) }
        }

        private fun tap(context: Context, id: Int, action: String, value: Int, code: Int): PendingIntent {
            val intent = Intent(context, QuickWidget::class.java)
                .setAction(action)
                .setData(Uri.parse("gutlog://quick/$id/$action/$value"))
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
                .putExtra(EXTRA_VALUE, value)
            return PendingIntent.getBroadcast(
                context, id * 1000 + code, intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        private fun update(context: Context, manager: AppWidgetManager, id: Int) {
            val d = Draft.load(context, id)
            val v = RemoteViews(context.packageName, R.layout.widget_quick)

            BristolWidget.header(context, v, R.id.q_head, R.id.q_status, R.id.q_next)
            val open = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            v.setOnClickPendingIntent(R.id.q_header, PendingIntent.getActivity(context, 1, open, PendingIntent.FLAG_IMMUTABLE))

            TYPE_IDS.forEachIndexed { i, viewId ->
                v.setOnClickPendingIntent(viewId, tap(context, id, ACTION_TYPE, i + 1, i + 1))
            }
            v.setOnClickPendingIntent(R.id.q_cramp, tap(context, id, ACTION_CRAMP, 0, 100))
            v.setOnClickPendingIntent(R.id.q_details, tap(context, id, ACTION_DETAILS, 0, 101))
            v.setOnClickPendingIntent(R.id.q_water, tap(context, id, ACTION_WATER, 8, 102))
            v.setOnClickPendingIntent(R.id.qc_mild, tap(context, id, ACTION_SEVERITY, 3, 103))
            v.setOnClickPendingIntent(R.id.qc_mod, tap(context, id, ACTION_SEVERITY, 5, 104))
            v.setOnClickPendingIntent(R.id.qc_sev, tap(context, id, ACTION_SEVERITY, 8, 105))
            v.setOnClickPendingIntent(R.id.qc_cancel, tap(context, id, ACTION_CANCEL, 0, 106))
            v.setOnClickPendingIntent(R.id.q_undo, tap(context, id, ACTION_UNDO, 0, 107))

            // One of three bottom rows: actions, cramp severity, or "logged · Undo".
            val bar = when {
                d.mode == 1 -> R.id.q_choose
                d.canUndo() -> R.id.q_done
                else -> R.id.q_actions
            }
            listOf(R.id.q_actions, R.id.q_choose, R.id.q_done).forEach { v.setViewVisibility(it, if (it == bar) View.VISIBLE else View.GONE) }
            v.setTextViewText(R.id.q_msg, d.message)

            manager.updateAppWidget(id, v)
        }
    }
}

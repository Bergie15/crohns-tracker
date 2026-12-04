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
 * Home-screen widget for logging a bowel movement without opening the app:
 * pick a Bristol type, pain and symptoms, then tap Log. The entry is timed
 * when Log is tapped and queued in [Store]; the app adds it to the main log
 * the next time it opens.
 */
class BristolWidget : AppWidgetProvider() {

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
        when (intent.action) {
            ACTION_TYPE -> d.type = if (d.type == value) 0 else value
            ACTION_PAIN -> d.pain = value
            ACTION_FLAG -> {
                d.flags = d.flags xor value
                // Urgent and accident are two levels of the same thing.
                if (value == FLAG_URGENT && d.flags and FLAG_URGENT != 0) d.flags = d.flags and FLAG_ACCIDENT.inv()
                if (value == FLAG_ACCIDENT && d.flags and FLAG_ACCIDENT != 0) d.flags = d.flags and FLAG_URGENT.inv()
            }
            ACTION_CLEAR -> d.reset()
            ACTION_LOG -> {
                if (d.type in 1..7) {
                    val now = System.currentTimeMillis()
                    Store.addPending(context, d.toEntry(now))
                    d.message = context.getString(
                        R.string.widget_logged, d.type, DateFormat.getTimeFormat(context).format(java.util.Date(now))
                    )
                    d.messageAt = now
                    d.reset()
                }
            }
            ACTION_MORE -> {
                // Continue in the app with whatever is selected so far.
                val open = Intent(context, MainActivity::class.java)
                    .setAction(MainActivity.ACTION_QUICK_LOG)
                    .putExtra(MainActivity.EXTRA_BRISTOL, d.type)
                    .putExtra(MainActivity.EXTRA_PAIN, d.pain)
                    .putExtra(MainActivity.EXTRA_URGENCY, d.urgency())
                    .putExtra(MainActivity.EXTRA_ABN, d.abnormalities().joinToString(","))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                d.reset()
                Draft.save(context, id, d)
                context.startActivity(open)
                update(context, AppWidgetManager.getInstance(context), id)
                return
            }
        }
        Draft.save(context, id, d)
        // A Log updates every widget's "today" line; other taps only this one.
        if (intent.action == ACTION_LOG) updateAll(context)
        else update(context, AppWidgetManager.getInstance(context), id)
    }

    companion object {
        private const val PREFIX = "io.github.bergie15.gutlog.widget."
        private const val ACTION_TYPE = PREFIX + "TYPE"
        private const val ACTION_PAIN = PREFIX + "PAIN"
        private const val ACTION_FLAG = PREFIX + "FLAG"
        private const val ACTION_CLEAR = PREFIX + "CLEAR"
        private const val ACTION_LOG = PREFIX + "LOG"
        private const val ACTION_MORE = PREFIX + "MORE"
        private const val EXTRA_VALUE = "value"

        const val FLAG_BLOOD = 1
        const val FLAG_MUCUS = 2
        const val FLAG_URGENT = 4
        const val FLAG_ACCIDENT = 8

        private val TYPE_IDS = intArrayOf(R.id.b1, R.id.b2, R.id.b3, R.id.b4, R.id.b5, R.id.b6, R.id.b7)
        private val PAIN_IDS = mapOf(0 to R.id.p0, 2 to R.id.p2, 4 to R.id.p4, 6 to R.id.p6, 8 to R.id.p8, 10 to R.id.p10)
        private val FLAG_IDS = mapOf(
            FLAG_BLOOD to R.id.fBlood, FLAG_MUCUS to R.id.fMucus,
            FLAG_URGENT to R.id.fUrgent, FLAG_ACCIDENT to R.id.fAccident
        )
        private const val MESSAGE_MS = 10 * 60 * 1000L

        fun updateAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, BristolWidget::class.java))
            ids.forEach { update(context, manager, it) }
        }

        private fun tap(context: Context, id: Int, action: String, value: Int, code: Int): PendingIntent {
            val intent = Intent(context, BristolWidget::class.java)
                .setAction(action)
                .setData(Uri.parse("gutlog://widget/$id/$action/$value"))
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
                .putExtra(EXTRA_VALUE, value)
            return PendingIntent.getBroadcast(
                context, id * 100 + code, intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        private fun update(context: Context, manager: AppWidgetManager, id: Int) {
            val d = Draft.load(context, id)
            val v = RemoteViews(context.packageName, R.layout.widget_bristol)

            TYPE_IDS.forEachIndexed { i, viewId ->
                val type = i + 1
                v.setOnClickPendingIntent(viewId, tap(context, id, ACTION_TYPE, type, type))
                v.setInt(viewId, "setBackgroundResource",
                    if (d.type == type) R.drawable.widget_btn_on else R.drawable.widget_btn)
            }
            PAIN_IDS.forEach { (pain, viewId) ->
                v.setOnClickPendingIntent(viewId, tap(context, id, ACTION_PAIN, pain, 10 + pain))
                v.setInt(viewId, "setBackgroundResource",
                    if (d.pain == pain) R.drawable.widget_chip_on else R.drawable.widget_chip)
            }
            FLAG_IDS.forEach { (flag, viewId) ->
                v.setOnClickPendingIntent(viewId, tap(context, id, ACTION_FLAG, flag, 30 + flag))
                val on = d.flags and flag != 0
                v.setInt(viewId, "setBackgroundResource", when {
                    !on -> R.drawable.widget_chip
                    flag == FLAG_BLOOD -> R.drawable.widget_chip_flag
                    else -> R.drawable.widget_chip_on
                })
            }
            v.setOnClickPendingIntent(R.id.clear, tap(context, id, ACTION_CLEAR, 0, 50))
            v.setOnClickPendingIntent(R.id.more, tap(context, id, ACTION_MORE, 0, 51))
            v.setOnClickPendingIntent(R.id.log, tap(context, id, ACTION_LOG, 0, 52))

            val ready = d.type in 1..7
            v.setViewVisibility(R.id.log, if (ready) View.VISIBLE else View.GONE)
            v.setViewVisibility(R.id.logOff, if (ready) View.GONE else View.VISIBLE)

            val open = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            v.setOnClickPendingIntent(R.id.header, PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE))

            val recent = d.message.isNotEmpty() && System.currentTimeMillis() - d.messageAt < MESSAGE_MS
            v.setTextViewText(R.id.status, when {
                ready -> context.getString(R.string.type_name, d.type, context.resources.getStringArray(R.array.bristol_names)[d.type - 1])
                recent -> d.message
                else -> todayLine(context)
            })

            manager.updateAppWidget(id, v)
        }

        private fun todayLine(context: Context): String {
            val today = Store.today(context)
            if (today.count == 0) return context.getString(R.string.widget_none_today)
            return context.resources.getQuantityString(
                R.plurals.widget_today, today.count, today.count,
                DateFormat.getTimeFormat(context).format(java.util.Date(today.lastMillis ?: 0))
            )
        }
    }
}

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
 * Home-screen widget that is the whole bowel movement form: Bristol type,
 * pain, urgency, blood, other symptoms and color, then Log. The entry is
 * timed when Log is tapped and queued in [Store]; the app adds it to the main
 * log the next time it opens.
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
            ACTION_URGENCY -> d.urgency = value
            ACTION_ABN -> d.abn = d.abn xor (1 shl value)
            ACTION_COLOR -> d.color = if (d.color == value) -1 else value
            ACTION_CLEAR -> d.reset()
            ACTION_LOG -> {
                if (d.type in 1..Draft.GAS_ONLY) {
                    val now = System.currentTimeMillis()
                    Store.addPending(context, d.toEntry(now))
                    val time = DateFormat.getTimeFormat(context).format(java.util.Date(now))
                    d.message = if (d.type == Draft.GAS_ONLY) context.getString(R.string.widget_gas_logged, time)
                    else context.getString(R.string.widget_logged, d.type, time)
                    d.reset()
                }
            }
            ACTION_CRAMP -> {
                // Cramping is its own entry; the pain row is its severity.
                val now = System.currentTimeMillis()
                Store.addPending(context, d.toCrampEntry(now))
                d.message = context.getString(R.string.widget_cramp_logged, DateFormat.getTimeFormat(context).format(java.util.Date(now)))
                d.reset()
            }
            ACTION_MORE -> {
                // Continue in the app with whatever is selected so far.
                val open = Intent(context, MainActivity::class.java)
                    .setAction(MainActivity.ACTION_QUICK_LOG)
                    .putExtra(MainActivity.EXTRA_BRISTOL, d.type)
                    .putExtra(MainActivity.EXTRA_PAIN, d.pain)
                    .putExtra(MainActivity.EXTRA_URGENCY, d.urgency)
                    .putExtra(MainActivity.EXTRA_ABN, d.abnormalities().joinToString(","))
                    .putExtra(MainActivity.EXTRA_COLOR, d.colorId() ?: "")
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                d.reset()
                Draft.save(context, id, d)
                update(context, AppWidgetManager.getInstance(context), id)
                context.startActivity(open)
                return
            }
        }
        Draft.save(context, id, d)
        update(context, AppWidgetManager.getInstance(context), id)
    }

    companion object {
        private const val PREFIX = "io.github.bergie15.gutlog.widget."
        private const val ACTION_TYPE = PREFIX + "TYPE"
        private const val ACTION_PAIN = PREFIX + "PAIN"
        private const val ACTION_URGENCY = PREFIX + "URGENCY"
        private const val ACTION_ABN = PREFIX + "ABN"
        private const val ACTION_COLOR = PREFIX + "COLOR"
        private const val ACTION_CLEAR = PREFIX + "CLEAR"
        private const val ACTION_LOG = PREFIX + "LOG"
        private const val ACTION_MORE = PREFIX + "MORE"
        private const val ACTION_CRAMP = PREFIX + "CRAMP"
        private const val EXTRA_VALUE = "value"

        // Bristol 1-7, then "Gas only" (Draft.GAS_ONLY).
        private val TYPE_IDS = intArrayOf(R.id.b1, R.id.b2, R.id.b3, R.id.b4, R.id.b5, R.id.b6, R.id.b7, R.id.b8)
        private val PAIN_IDS = intArrayOf(
            R.id.p0, R.id.p1, R.id.p2, R.id.p3, R.id.p4, R.id.p5,
            R.id.p6, R.id.p7, R.id.p8, R.id.p9, R.id.p10
        )
        private val URGENCY_IDS = intArrayOf(R.id.u0, R.id.u1, R.id.u2, R.id.u3)
        // Same order as Draft.ABNORMALITIES.
        private val ABN_IDS = intArrayOf(
            R.id.a_blood_bright, R.id.a_blood_dark, R.id.a_black_tarry, R.id.a_mucus, R.id.a_pus,
            R.id.a_undigested, R.id.a_greasy, R.id.a_foul, R.id.a_straining, R.id.a_incomplete, R.id.a_gas
        )
        // Shown in red when selected, like in the app.
        private val FLAGGED = setOf("blood_bright", "blood_dark", "black_tarry", "pus")
        // Same order as Draft.COLORS.
        private val COLOR_IDS = intArrayOf(
            R.id.c_brown, R.id.c_light_brown, R.id.c_dark_brown, R.id.c_yellow,
            R.id.c_green, R.id.c_red, R.id.c_black, R.id.c_pale
        )
        private val COLOR_DOTS = intArrayOf(
            R.drawable.dot_brown, R.drawable.dot_light_brown, R.drawable.dot_dark_brown, R.drawable.dot_yellow,
            R.drawable.dot_green, R.drawable.dot_red, R.drawable.dot_black, R.drawable.dot_pale
        )
        private val COLOR_DOTS_ON = intArrayOf(
            R.drawable.dot_brown_on, R.drawable.dot_light_brown_on, R.drawable.dot_dark_brown_on, R.drawable.dot_yellow_on,
            R.drawable.dot_green_on, R.drawable.dot_red_on, R.drawable.dot_black_on, R.drawable.dot_pale_on
        )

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
                context, id * 1000 + code, intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        private fun RemoteViews.chip(viewId: Int, on: Boolean, flagged: Boolean = false) =
            setInt(viewId, "setBackgroundResource", when {
                !on -> R.drawable.widget_chip
                flagged -> R.drawable.widget_chip_flag
                else -> R.drawable.widget_chip_on
            })

        private fun update(context: Context, manager: AppWidgetManager, id: Int) {
            val d = Draft.load(context, id)
            val v = RemoteViews(context.packageName, R.layout.widget_bristol)

            TYPE_IDS.forEachIndexed { i, viewId ->
                val type = i + 1
                v.setOnClickPendingIntent(viewId, tap(context, id, ACTION_TYPE, type, type))
                v.setInt(viewId, "setBackgroundResource",
                    if (d.type == type) R.drawable.widget_btn_on else R.drawable.widget_btn)
            }
            PAIN_IDS.forEachIndexed { pain, viewId ->
                v.setOnClickPendingIntent(viewId, tap(context, id, ACTION_PAIN, pain, 100 + pain))
                v.chip(viewId, d.pain == pain)
            }
            URGENCY_IDS.forEachIndexed { level, viewId ->
                v.setOnClickPendingIntent(viewId, tap(context, id, ACTION_URGENCY, level, 200 + level))
                v.chip(viewId, d.urgency == level, flagged = level == 3)
            }
            ABN_IDS.forEachIndexed { i, viewId ->
                v.setOnClickPendingIntent(viewId, tap(context, id, ACTION_ABN, i, 300 + i))
                v.chip(viewId, d.abn and (1 shl i) != 0, flagged = Draft.ABNORMALITIES[i] in FLAGGED)
            }
            COLOR_IDS.forEachIndexed { i, viewId ->
                v.setOnClickPendingIntent(viewId, tap(context, id, ACTION_COLOR, i, 400 + i))
                v.setImageViewResource(viewId, if (d.color == i) COLOR_DOTS_ON[i] else COLOR_DOTS[i])
            }
            v.setOnClickPendingIntent(R.id.clear, tap(context, id, ACTION_CLEAR, 0, 500))
            v.setOnClickPendingIntent(R.id.more, tap(context, id, ACTION_MORE, 0, 501))
            v.setOnClickPendingIntent(R.id.log, tap(context, id, ACTION_LOG, 0, 502))
            v.setOnClickPendingIntent(R.id.cramp, tap(context, id, ACTION_CRAMP, 0, 503))

            val ready = d.type in 1..Draft.GAS_ONLY
            v.setViewVisibility(R.id.log, if (ready) View.VISIBLE else View.GONE)
            v.setViewVisibility(R.id.logOff, if (ready) View.GONE else View.VISIBLE)

            val open = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            v.setOnClickPendingIntent(R.id.header, PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE))

            v.setTextViewText(R.id.status, when {
                d.type == Draft.GAS_ONLY -> context.getString(R.string.widget_gas_status)
                ready -> context.getString(
                    R.string.type_name, d.type, context.resources.getStringArray(R.array.bristol_names)[d.type - 1]
                )
                d.message.isNotEmpty() -> d.message
                else -> context.getString(R.string.widget_pick_type)
            })

            manager.updateAppWidget(id, v)
        }
    }
}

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
 * The full home-screen log (4 x 4): Bristol type, pain, urgency, blood or
 * mucus and when it happened, then Log. A Bowel / Cramp switch turns the pain
 * row into cramp severity. Entries are queued in [Store]; the app adds them
 * to the main log the next time it opens. Undo takes the last one back.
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
        // Any tap other than Undo dismisses the "logged" bar.
        if (intent.action != ACTION_UNDO) d.clearLogged()
        when (intent.action) {
            ACTION_MODE -> { d.mode = value; d.pain = 0 }
            ACTION_TYPE -> d.type = if (d.type == value) 0 else value
            ACTION_PAIN -> d.pain = if (d.mode == Draft.MODE_CRAMP && d.pain == value) 0 else value
            ACTION_URGENCY -> d.urgency = value
            ACTION_ABN -> d.abn = d.abn xor (1 shl value)
            ACTION_WHEN -> d.whenIdx = value
            ACTION_CLEAR -> d.reset()
            ACTION_LOG -> log(context, d)
            ACTION_UNDO -> undo(context, d)
            ACTION_STRESS -> {
                // Replace any rating still waiting in the queue, then queue this one.
                val entry = Draft.stressEntry(value)
                Store.removePending(context, entry.optString("id"))
                Store.addPending(context, entry)
            }
            ACTION_MORE -> {
                // Continue in the app with whatever is selected so far.
                val open = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                if (d.mode == Draft.MODE_BM) {
                    open.setAction(MainActivity.ACTION_QUICK_LOG)
                        .putExtra(MainActivity.EXTRA_BRISTOL, d.type)
                        .putExtra(MainActivity.EXTRA_PAIN, d.pain)
                        .putExtra(MainActivity.EXTRA_URGENCY, d.urgency)
                        .putExtra(MainActivity.EXTRA_ABN, d.abnormalities().joinToString(","))
                        .putExtra(MainActivity.EXTRA_COLOR, "")
                }
                d.reset()
                Draft.save(context, id, d)
                update(context, AppWidgetManager.getInstance(context), id)
                context.startActivity(open)
                return
            }
        }
        Draft.save(context, id, d)
        Today.updateWidgets(context)
    }

    private fun log(context: Context, d: Draft) {
        val millis = System.currentTimeMillis() - Draft.AGO_MINUTES.getOrElse(d.whenIdx) { 0 } * 60_000L
        val time = DateFormat.getTimeFormat(context).format(java.util.Date(millis))
        if (d.mode == Draft.MODE_CRAMP) {
            val entry = d.toCrampEntry(millis)
            Store.addPending(context, entry)
            d.logged(entry, context.getString(R.string.widget_cramp_logged, time))
        } else {
            if (d.type !in 1..Draft.GAS_ONLY) return
            val entry = d.toEntry(millis)
            Store.addPending(context, entry)
            d.logged(entry, if (d.type == Draft.GAS_ONLY) context.getString(R.string.widget_gas_logged, time)
            else context.getString(R.string.widget_logged, d.type, time))
        }
        d.reset()
        d.pain = 0
    }

    companion object {
        private const val PREFIX = "io.github.bergie15.gutlog.widget."
        private const val ACTION_MODE = PREFIX + "MODE"
        private const val ACTION_TYPE = PREFIX + "TYPE"
        private const val ACTION_PAIN = PREFIX + "PAIN"
        private const val ACTION_URGENCY = PREFIX + "URGENCY"
        private const val ACTION_ABN = PREFIX + "ABN"
        private const val ACTION_WHEN = PREFIX + "WHEN"
        private const val ACTION_CLEAR = PREFIX + "CLEAR"
        private const val ACTION_LOG = PREFIX + "LOG"
        private const val ACTION_UNDO = PREFIX + "UNDO"
        private const val ACTION_MORE = PREFIX + "MORE"
        private const val ACTION_STRESS = PREFIX + "STRESS"
        private const val EXTRA_VALUE = "value"

        // Bristol 1-7, then "Gas only" (Draft.GAS_ONLY).
        private val TYPE_IDS = intArrayOf(R.id.b1, R.id.b2, R.id.b3, R.id.b4, R.id.b5, R.id.b6, R.id.b7, R.id.b8)
        private val PAIN_IDS = intArrayOf(
            R.id.p0, R.id.p1, R.id.p2, R.id.p3, R.id.p4, R.id.p5,
            R.id.p6, R.id.p7, R.id.p8, R.id.p9, R.id.p10
        )
        private val URGENCY_IDS = intArrayOf(R.id.u0, R.id.u1, R.id.u2, R.id.u3)
        // The first four of Draft.ABNORMALITIES: bright red, dark, black/tarry, mucus.
        private val ABN_IDS = intArrayOf(R.id.a_blood_bright, R.id.a_blood_dark, R.id.a_black_tarry, R.id.a_mucus)
        private val WHEN_IDS = intArrayOf(R.id.w0, R.id.w1, R.id.w2, R.id.w3)
        private val STRESS_IDS = intArrayOf(R.id.s1, R.id.s2, R.id.s3, R.id.s4, R.id.s5)

        fun updateAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            manager.getAppWidgetIds(ComponentName(context, BristolWidget::class.java)).forEach { update(context, manager, it) }
        }

        /** Undo the widget's last entry, whether or not the app has picked it up yet. */
        fun undo(context: Context, d: Draft) {
            if (d.lastId.isNotEmpty() && !Store.removePending(context, d.lastId)) Store.addDeleted(context, d.lastId)
            d.clearLogged()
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

        private fun RemoteViews.chip(viewId: Int, on: Boolean, onRes: Int = R.drawable.widget_chip_on) =
            setInt(viewId, "setBackgroundResource", if (on) onRes else R.drawable.widget_chip)

        /** Header shared by both widgets: today's count, status and what's next. */
        fun header(context: Context, v: RemoteViews, head: Int, status: Int, next: Int): Today {
            val t = Today.load(context)
            v.setTextViewText(head, t.headline())
            v.setTextViewText(status, t.statusLabel())
            v.setTextColor(status, t.statusColor(context))
            v.setTextViewText(next, t.next)
            v.setViewVisibility(next, if (t.next.isEmpty()) View.GONE else View.VISIBLE)
            return t
        }

        private fun update(context: Context, manager: AppWidgetManager, id: Int) {
            val d = Draft.load(context, id)
            val v = RemoteViews(context.packageName, R.layout.widget_bristol)
            val cramp = d.mode == Draft.MODE_CRAMP

            val today = header(context, v, R.id.head, R.id.status, R.id.next)
            STRESS_IDS.forEachIndexed { i, viewId ->
                val on = today.stress == i + 1
                v.setOnClickPendingIntent(viewId, tap(context, id, ACTION_STRESS, i + 1, 700 + i))
                v.chip(viewId, on, R.drawable.widget_chip_cramp_on)
                v.setTextColor(viewId, context.getColor(if (on) R.color.widget_cramp_text else R.color.widget_text))
            }
            val open = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            v.setOnClickPendingIntent(R.id.header, PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE))

            v.setOnClickPendingIntent(R.id.m_bm, tap(context, id, ACTION_MODE, Draft.MODE_BM, 600))
            v.setOnClickPendingIntent(R.id.m_cramp, tap(context, id, ACTION_MODE, Draft.MODE_CRAMP, 601))
            v.setInt(R.id.m_bm, "setBackgroundResource", if (cramp) R.drawable.widget_seg else R.drawable.widget_seg_on)
            v.setInt(R.id.m_cramp, "setBackgroundResource", if (cramp) R.drawable.widget_seg_on else R.drawable.widget_seg)

            v.setViewVisibility(R.id.types_row, if (cramp) View.GONE else View.VISIBLE)
            v.setViewVisibility(R.id.bm_only, if (cramp) View.GONE else View.VISIBLE)
            v.setTextViewText(R.id.pain_label, context.getString(if (cramp) R.string.widget_severity else R.string.widget_pain))

            TYPE_IDS.forEachIndexed { i, viewId ->
                val type = i + 1
                v.setOnClickPendingIntent(viewId, tap(context, id, ACTION_TYPE, type, type))
                v.setInt(viewId, "setBackgroundResource", if (d.type == type) R.drawable.widget_btn_on else R.drawable.widget_btn)
            }
            PAIN_IDS.forEachIndexed { pain, viewId ->
                v.setOnClickPendingIntent(viewId, tap(context, id, ACTION_PAIN, pain, 100 + pain))
                val on = d.pain == pain && !(cramp && pain == 0)
                v.chip(viewId, on, if (cramp) R.drawable.widget_chip_cramp_on else R.drawable.widget_chip_on)
                v.setTextColor(viewId, context.getColor(if (on && cramp) R.color.widget_cramp_text else R.color.widget_text))
            }
            URGENCY_IDS.forEachIndexed { level, viewId ->
                v.setOnClickPendingIntent(viewId, tap(context, id, ACTION_URGENCY, level, 200 + level))
                v.chip(viewId, d.urgency == level, if (level == 3) R.drawable.widget_chip_flag else R.drawable.widget_chip_on)
            }
            ABN_IDS.forEachIndexed { i, viewId ->
                v.setOnClickPendingIntent(viewId, tap(context, id, ACTION_ABN, i, 300 + i))
                v.chip(viewId, d.abn and (1 shl i) != 0, if (i < 3) R.drawable.widget_chip_flag else R.drawable.widget_chip_on)
            }
            WHEN_IDS.forEachIndexed { i, viewId ->
                v.setOnClickPendingIntent(viewId, tap(context, id, ACTION_WHEN, i, 400 + i))
                v.chip(viewId, d.whenIdx == i)
            }
            v.setOnClickPendingIntent(R.id.clear, tap(context, id, ACTION_CLEAR, 0, 500))
            v.setOnClickPendingIntent(R.id.more, tap(context, id, ACTION_MORE, 0, 501))
            v.setOnClickPendingIntent(R.id.log, tap(context, id, ACTION_LOG, 0, 502))
            v.setOnClickPendingIntent(R.id.undo, tap(context, id, ACTION_UNDO, 0, 503))

            val ready = cramp || d.type in 1..Draft.GAS_ONLY
            v.setViewVisibility(R.id.log, if (ready) View.VISIBLE else View.GONE)
            v.setViewVisibility(R.id.logOff, if (ready) View.GONE else View.VISIBLE)

            val showDone = d.canUndo()
            v.setViewVisibility(R.id.done, if (showDone) View.VISIBLE else View.GONE)
            v.setViewVisibility(R.id.actions, if (showDone) View.GONE else View.VISIBLE)
            v.setTextViewText(R.id.msg, d.message)

            manager.updateAppWidget(id, v)
        }
    }
}

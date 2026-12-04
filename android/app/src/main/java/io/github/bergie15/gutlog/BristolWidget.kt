package io.github.bergie15.gutlog

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.text.format.DateFormat
import android.widget.RemoteViews

/**
 * Home-screen widget with a button for each Bristol type. Tapping one opens
 * the app's bowel movement form with that type and the time of the tap filled
 * in, ready for symptoms.
 */
class BristolWidget : AppWidgetProvider() {

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        ids.forEach { update(context, manager, it) }
    }

    companion object {
        private val BUTTONS = intArrayOf(
            R.id.b1, R.id.b2, R.id.b3, R.id.b4, R.id.b5, R.id.b6, R.id.b7
        )

        fun updateAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, BristolWidget::class.java))
            ids.forEach { update(context, manager, it) }
        }

        private fun update(context: Context, manager: AppWidgetManager, id: Int) {
            val views = RemoteViews(context.packageName, R.layout.widget_bristol)

            BUTTONS.forEachIndexed { i, viewId ->
                val type = i + 1
                val intent = Intent(context, MainActivity::class.java)
                    .setAction(MainActivity.ACTION_QUICK_LOG)
                    .setData(Uri.parse("gutlog://quick/$type"))
                    .putExtra(MainActivity.EXTRA_BRISTOL, type)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                views.setOnClickPendingIntent(
                    viewId,
                    PendingIntent.getActivity(
                        context, type, intent,
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                    )
                )
            }

            val open = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            views.setOnClickPendingIntent(
                R.id.header,
                PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE)
            )

            val today = Store.today(context)
            val status = when {
                today.count == 0 -> context.getString(R.string.widget_none_today)
                else -> context.resources.getQuantityString(
                    R.plurals.widget_today, today.count, today.count,
                    DateFormat.getTimeFormat(context).format(java.util.Date(today.lastMillis ?: 0))
                )
            }
            views.setTextViewText(R.id.status, status)

            manager.updateAppWidget(id, views)
        }
    }
}

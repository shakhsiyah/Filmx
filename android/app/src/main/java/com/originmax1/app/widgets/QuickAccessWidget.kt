package com.originmax1.app.widgets

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.net.Uri
import android.widget.RemoteViews
import com.originmax1.app.R

/**
 * Quick Access — static 2x2 grid of shortcut tiles. No live data; onUpdate
 * just wires the four deep-link PendingIntents and ships the layout.
 */
class QuickAccessWidget : AppWidgetProvider() {

    override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
        for (id in ids) {
            val views = RemoteViews(context.packageName, R.layout.widget_quick_access)
            views.setOnClickPendingIntent(
                R.id.tile_history,
                ContinueWatchingWidget.openAppIntent(context, Uri.parse("filmx://mylist?tab=history")),
            )
            views.setOnClickPendingIntent(
                R.id.tile_my_list,
                ContinueWatchingWidget.openAppIntent(context, Uri.parse("filmx://mylist")),
            )
            views.setOnClickPendingIntent(
                R.id.tile_home,
                ContinueWatchingWidget.openAppIntent(context, Uri.parse("filmx://home")),
            )
            views.setOnClickPendingIntent(
                R.id.tile_rewards,
                ContinueWatchingWidget.openAppIntent(context, Uri.parse("filmx://rewards")),
            )
            mgr.updateAppWidget(id, views)
        }
    }
}

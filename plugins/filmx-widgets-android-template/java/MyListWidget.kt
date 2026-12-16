package com.originmax1.app.widgets

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.net.Uri
import android.widget.RemoteViews
import com.originmax1.app.R
import java.util.concurrent.Executors

/**
 * My List — poster on the left of the top saved drama, right column with
 * MY LIST badge + title + Watch Now button. Identical layout XML structure
 * to Continue Watching so RemoteViews stays simple.
 */
class MyListWidget : AppWidgetProvider() {

    override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
        for (id in ids) updateOne(context, mgr, id)
    }

    private fun updateOne(context: Context, mgr: AppWidgetManager, id: Int) {
        val drama = WidgetStoreData.readMyListTop(context)
        val views = RemoteViews(context.packageName, R.layout.widget_my_list)

        if (drama != null) {
            views.setTextViewText(R.id.widget_badge, "MY LIST")
            views.setTextViewText(R.id.widget_title, drama.title)
            views.setTextViewText(R.id.widget_subtitle, "From your saved list")
            views.setTextViewText(R.id.widget_cta, "Watch Now")
            views.setOnClickPendingIntent(
                R.id.widget_root,
                ContinueWatchingWidget.openAppIntent(context, drama.resolvedDeepLink()),
            )
        } else {
            views.setTextViewText(R.id.widget_badge, "MY LIST")
            views.setTextViewText(R.id.widget_title, "Save dramas you love")
            views.setTextViewText(R.id.widget_subtitle, "Tap to open My List")
            views.setTextViewText(R.id.widget_cta, "Open")
            views.setOnClickPendingIntent(
                R.id.widget_root,
                ContinueWatchingWidget.openAppIntent(context, Uri.parse("filmx://mylist")),
            )
            views.setImageViewResource(R.id.widget_poster, R.drawable.widget_poster_placeholder)
        }

        mgr.updateAppWidget(id, views)

        if (drama?.posterUrl != null) {
            IO.execute {
                val bitmap = WidgetStoreData.loadPoster(context, drama.posterUrl)
                if (bitmap != null) {
                    views.setImageViewBitmap(R.id.widget_poster, bitmap)
                    mgr.updateAppWidget(id, views)
                }
            }
        }
    }

    companion object {
        private val IO = Executors.newSingleThreadExecutor()
    }
}

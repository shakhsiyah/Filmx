package com.originmax1.app.widgets

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.net.Uri
import android.widget.RemoteViews
import com.originmax1.app.R
import java.util.concurrent.Executors

/**
 * My List · 4-up — horizontal strip of the four most-recently saved
 * dramas. Identical structure to [ContinueWatchingLargeWidget] — different
 * data source, different header, different fallback deep link.
 */
class MyListLargeWidget : AppWidgetProvider() {

    override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
        for (id in ids) updateOne(context, mgr, id)
    }

    private fun updateOne(context: Context, mgr: AppWidgetManager, id: Int) {
        val list = WidgetStoreData.readMyList(context)
        val views = RemoteViews(context.packageName, R.layout.widget_my_list_large)

        views.setTextViewText(R.id.widget_header_title, "My List")

        for (i in 0 until 4) {
            val d = list.getOrNull(i)
            if (d != null) {
                views.setImageViewResource(cellIds[i], R.drawable.widget_poster_placeholder)
            }
        }

        // Per-cell click intents so each poster deep-links to its own
        // drama. Empty cells fall back to the My List tab.
        val fallback = Uri.parse("filmx://mylist")
        for (i in 0 until 4) {
            val uri = list.getOrNull(i)?.resolvedDeepLink() ?: fallback
            views.setOnClickPendingIntent(
                cellIds[i],
                ContinueWatchingWidget.openAppIntent(context, uri),
            )
        }

        mgr.updateAppWidget(id, views)

        list.forEachIndexed { i, d ->
            if (!d.posterUrl.isNullOrEmpty()) {
                IO.execute {
                    val bmp = WidgetStoreData.loadPoster(context, d.posterUrl)
                    if (bmp != null) {
                        views.setImageViewBitmap(cellIds[i], bmp)
                        mgr.updateAppWidget(id, views)
                    }
                }
            }
        }
    }

    companion object {
        private val IO = Executors.newFixedThreadPool(4)
        private val cellIds = intArrayOf(
            R.id.widget_poster_0,
            R.id.widget_poster_1,
            R.id.widget_poster_2,
            R.id.widget_poster_3,
        )
    }
}

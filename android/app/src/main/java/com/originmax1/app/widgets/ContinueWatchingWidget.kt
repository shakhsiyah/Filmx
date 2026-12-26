package com.originmax1.app.widgets

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import com.originmax1.app.R
import java.util.concurrent.Executors

/**
 * Continue Watching — poster on the left, title / episode / Continue button
 * on the right. Reads the last-watched drama from [WidgetStoreData] and
 * (if a poster URL is present) kicks a background fetch to cache the image
 * before pushing updated RemoteViews back to AppWidgetManager.
 */
class ContinueWatchingWidget : AppWidgetProvider() {

    override fun onUpdate(context: Context, mgr: AppWidgetManager, ids: IntArray) {
        for (id in ids) updateOne(context, mgr, id)
    }

    private fun updateOne(context: Context, mgr: AppWidgetManager, id: Int) {
        val drama = WidgetStoreData.readLastWatched(context)
        val views = RemoteViews(context.packageName, R.layout.widget_continue_watching)

        if (drama != null) {
            views.setTextViewText(R.id.widget_badge, "CONTINUE WATCHING")
            views.setTextViewText(R.id.widget_title, drama.title)
            val subtitle = drama.episodeNumber?.let { "Episode $it" } ?: "Resume"
            views.setTextViewText(R.id.widget_subtitle, subtitle)
            views.setTextViewText(R.id.widget_cta, "Continue")
            views.setOnClickPendingIntent(
                R.id.widget_root,
                openAppIntent(context, drama.resolvedDeepLink()),
            )
        } else {
            views.setTextViewText(R.id.widget_badge, "ORIGIN MAX")
            views.setTextViewText(R.id.widget_title, "Discover your next\nfavourite drama")
            views.setTextViewText(R.id.widget_subtitle, "Open to start watching")
            views.setTextViewText(R.id.widget_cta, "Open")
            views.setOnClickPendingIntent(
                R.id.widget_root,
                openAppIntent(context, Uri.parse("filmx://home")),
            )
            views.setImageViewResource(R.id.widget_poster, R.drawable.widget_poster_placeholder)
        }

        // Push the text-only update immediately so the widget never looks
        // stuck. Poster image follows in a second pass once the bitmap is
        // decoded off the main thread.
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

        fun openAppIntent(context: Context, uri: Uri): PendingIntent {
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                `package` = context.packageName
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            return PendingIntent.getActivity(
                context,
                uri.toString().hashCode(),
                intent,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
        }
    }
}

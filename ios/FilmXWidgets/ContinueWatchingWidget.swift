// Continue Watching — poster-hero tile that mirrors ReelShort / DramaWave's
// primary widget. If the host app has written a last-watched drama into the
// App Group it shows that drama's poster + episode marker + Continue CTA.
// Otherwise falls back to a branded Origin Max placeholder.
//
// Data pipeline: RN app writes JSON to the App Group under
// `WidgetAppGroup.lastWatchedKey` whenever playback starts; the timeline
// provider reads it, downloads the poster into Data, and renders both.

import WidgetKit
import SwiftUI

// MARK: - Timeline

struct ContinueWatchingEntry: TimelineEntry {
    let date: Date
    let drama: WidgetDrama?
    let posterData: Data?
}

struct ContinueWatchingProvider: TimelineProvider {
    func placeholder(in context: Context) -> ContinueWatchingEntry {
        // Lightweight demo entry — WidgetKit calls placeholder very
        // frequently and expects it to return in microseconds. Loading
        // 276KB of bitmap bytes here made the extension unresponsive and
        // iPadOS fell back to its redacted skeleton view. Use a stub
        // drama with nil posterData; PosterHeroTile falls back to the
        // branded placeholder gradient (still demo-looking, no disk I/O).
        let stub = WidgetDrama(
            dramaId: "demo-placeholder",
            title: "The Romano Mafia",
            posterUrl: nil,
            episodeNumber: 5,
            deepLink: nil
        )
        return ContinueWatchingEntry(date: Date(), drama: stub, posterData: nil)
    }

    func getSnapshot(in context: Context, completion: @escaping (ContinueWatchingEntry) -> Void) {
        // Gallery picker always renders demo content — it's a marketing
        // surface, not user state. The old `isPreview && empty` gate
        // skipped demos once the App Group had any entry, which combined
        // with an un-downloaded poster cache left the preview blank.
        if context.isPreview {
            let demo = WidgetDemoData.single()
            completion(ContinueWatchingEntry(date: Date(), drama: demo.drama, posterData: demo.poster))
            return
        }
        let drama = AppGroupStore.readLastWatched()
        let cached = PosterCache.cached(drama?.posterUrl)
        // Home-screen fallback — if the poster cache is empty, show demo
        // bytes so the tile never looks dead. Swaps for the real poster
        // the moment getTimeline downloads it.
        if cached == nil {
            let demo = WidgetDemoData.single()
            completion(ContinueWatchingEntry(date: Date(), drama: drama ?? demo.drama, posterData: demo.poster))
            return
        }
        completion(ContinueWatchingEntry(date: Date(), drama: drama, posterData: cached))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<ContinueWatchingEntry>) -> Void) {
        let drama = AppGroupStore.readLastWatched()
        let next = Calendar.current.date(byAdding: .minute, value: 30, to: Date())
            ?? Date().addingTimeInterval(1800)

        PosterFetcher.fetch(drama?.posterUrl) { data in
            // Demo fallback on the home screen too — if the user hasn't
            // watched anything on this device, substitute the bundled demo
            // drama + poster so the tile never looks empty.
            if drama == nil || data == nil {
                let demo = WidgetDemoData.single()
                let entry = ContinueWatchingEntry(
                    date: Date(),
                    drama: drama ?? demo.drama,
                    posterData: data ?? demo.poster
                )
                completion(Timeline(entries: [entry], policy: .after(next)))
                return
            }
            let entry = ContinueWatchingEntry(date: Date(), drama: drama, posterData: data)
            completion(Timeline(entries: [entry], policy: .after(next)))
        }
    }
}

// MARK: - View

struct ContinueWatchingView: View {
    let entry: ContinueWatchingEntry

    var body: some View {
        PosterHeroTile(
            posterData: entry.posterData,
            topBadgeIcon: entry.drama == nil ? "play.rectangle.fill" : "clock.arrow.circlepath",
            topBadgeText: entry.drama == nil ? "ORIGIN MAX" : "CONTINUE WATCHING",
            title: entry.drama?.title ?? "Discover your next favourite drama",
            subtitle: entry.drama.flatMap { d in d.episodeNumber.map { "Episode \($0)" } }
                ?? "Open to start watching",
            ctaLabel: entry.drama == nil ? "Open" : "Continue"
        )
        .widgetURL(entry.drama?.resolvedURL ?? WidgetAppGroup.fallbackURL)
    }
}

// MARK: - Widget

struct ContinueWatchingWidget: Widget {
    let kind: String = "ContinueWatchingWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: ContinueWatchingProvider()) { entry in
            if #available(iOS 17.0, *) {
                ContinueWatchingView(entry: entry)
                    .containerBackground(Color.white, for: .widget)
            } else {
                ContinueWatchingView(entry: entry)
            }
        }
        .configurationDisplayName("Continue Watching")
        .description("Pick up right where you left off.")
        .supportedFamilies([.systemMedium])
    }
}

// MARK: - Previews

@available(iOS 17.0, *)
#Preview("With drama", as: .systemMedium) {
    ContinueWatchingWidget()
} timeline: {
    ContinueWatchingEntry(
        date: Date(),
        drama: WidgetDrama(
            dramaId: "sample",
            title: "The CEO's Secret Bride",
            posterUrl: nil,
            episodeNumber: 5,
            deepLink: nil
        ),
        posterData: nil
    )
}

@available(iOS 17.0, *)
#Preview("Placeholder", as: .systemMedium) {
    ContinueWatchingWidget()
} timeline: {
    ContinueWatchingEntry(date: Date(), drama: nil, posterData: nil)
}

// Continue Watching · 4-up — horizontal strip of the user's four most
// recently watched dramas. Matches the DramaWave large tile. Single-full-
// widget tap opens the top (most recent) drama; the header reads
// "Continue >" so the affordance is obvious.

import WidgetKit
import SwiftUI

struct ContinueWatchingLargeEntry: TimelineEntry {
    let date: Date
    let dramas: [WidgetDrama]
    /// Posters by index; nil = cell shows the placeholder.
    let posters: [Data?]
}

struct ContinueWatchingLargeProvider: TimelineProvider {
    func placeholder(in context: Context) -> ContinueWatchingLargeEntry {
        ContinueWatchingLargeEntry(date: Date(), dramas: [], posters: [])
    }

    func getSnapshot(in context: Context, completion: @escaping (ContinueWatchingLargeEntry) -> Void) {
        // Gallery picker snapshot — show bundled demo content so the tile
        // looks populated at first contact. `isPreview` is iOS's signal
        // that we're rendering for the Add Widget sheet, not the home
        // screen. Once added, the home-screen path uses real user data.
        if context.isPreview && AppGroupStore.readLastWatchedList(limit: 1).isEmpty {
            let demo = WidgetDemoData.fourUp()
            completion(ContinueWatchingLargeEntry(date: Date(), dramas: demo.dramas, posters: demo.posters))
            return
        }
        let list = AppGroupStore.readLastWatchedList(limit: 4)
        let cached = list.map { PosterCache.cached($0.posterUrl) }
        completion(ContinueWatchingLargeEntry(date: Date(), dramas: list, posters: cached))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<ContinueWatchingLargeEntry>) -> Void) {
        let list = AppGroupStore.readLastWatchedList(limit: 4)
        let next = Calendar.current.date(byAdding: .minute, value: 30, to: Date())
            ?? Date().addingTimeInterval(1800)

        // Fire 4 fetches in parallel; complete when the last one lands.
        var results = [Data?](repeating: nil, count: list.count)
        let group = DispatchGroup()
        for (i, d) in list.enumerated() {
            group.enter()
            PosterFetcher.fetch(d.posterUrl) { data in
                results[i] = data
                group.leave()
            }
        }
        group.notify(queue: .main) {
            let entry = ContinueWatchingLargeEntry(date: Date(), dramas: list, posters: results)
            completion(Timeline(entries: [entry], policy: .after(next)))
        }
    }
}

struct ContinueWatchingLargeView: View {
    let entry: ContinueWatchingLargeEntry

    var body: some View {
        // Per-cell Link views inside PosterStripTile handle individual
        // taps; no outer widgetURL so the first-drama default doesn't
        // override them.
        PosterStripTile(
            topBadgeText: "Continue",
            dramas: entry.dramas,
            posters: entry.posters,
            fallbackURL: WidgetAppGroup.fallbackURL
        )
    }
}

struct ContinueWatchingLargeWidget: Widget {
    let kind: String = "ContinueWatchingLargeWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: ContinueWatchingLargeProvider()) { entry in
            if #available(iOS 17.0, *) {
                ContinueWatchingLargeView(entry: entry)
                    .containerBackground(.clear, for: .widget)
            } else {
                ContinueWatchingLargeView(entry: entry)
            }
        }
        .configurationDisplayName("Continue Watching · 4-up")
        .description("Your four most recent dramas at a glance.")
        .supportedFamilies([.systemMedium])
    }
}

@available(iOS 17.0, *)
#Preview("With dramas", as: .systemMedium) {
    ContinueWatchingLargeWidget()
} timeline: {
    ContinueWatchingLargeEntry(
        date: Date(),
        dramas: (1...4).map { i in
            WidgetDrama(
                dramaId: "d\(i)",
                title: "Drama \(i)",
                posterUrl: nil,
                episodeNumber: nil,
                deepLink: nil,
            )
        },
        posters: Array(repeating: nil, count: 4)
    )
}

@available(iOS 17.0, *)
#Preview("Empty", as: .systemMedium) {
    ContinueWatchingLargeWidget()
} timeline: {
    ContinueWatchingLargeEntry(date: Date(), dramas: [], posters: [])
}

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
        // Lightweight — don't load four 276KB bitmaps synchronously here.
        // See ContinueWatchingWidget placeholder for the full rationale.
        ContinueWatchingLargeEntry(date: Date(), dramas: [], posters: [])
    }

    func getSnapshot(in context: Context, completion: @escaping (ContinueWatchingLargeEntry) -> Void) {
        // Gallery picker always renders demo content so the preview card
        // never looks blank. The old `isPreview && empty` gate skipped
        // demos the moment the App Group had any entry.
        if context.isPreview {
            let demo = WidgetDemoData.fourUp()
            completion(ContinueWatchingLargeEntry(date: Date(), dramas: demo.dramas, posters: demo.posters))
            return
        }
        let list = AppGroupStore.readLastWatchedList(limit: 4)
        let cached = list.map { PosterCache.cached($0.posterUrl) }
        // Home-screen fallback — if every cell would otherwise be a
        // placeholder, show demo content.
        if list.isEmpty || cached.allSatisfy({ $0 == nil }) {
            let demo = WidgetDemoData.fourUp()
            completion(ContinueWatchingLargeEntry(
                date: Date(),
                dramas: list.isEmpty ? demo.dramas : list,
                posters: demo.posters
            ))
            return
        }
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
            // Demo fallback if there's no real data on this device — keeps
            // the home-screen tile populated.
            if list.isEmpty || results.allSatisfy({ $0 == nil }) {
                let demo = WidgetDemoData.fourUp()
                let entry = ContinueWatchingLargeEntry(
                    date: Date(),
                    dramas: list.isEmpty ? demo.dramas : list,
                    posters: demo.posters
                )
                completion(Timeline(entries: [entry], policy: .after(next)))
                return
            }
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
                    .containerBackground(Color.black, for: .widget)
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

// My List · 4-up — horizontal strip of the four most-recently saved
// dramas. Same shape as Continue Watching · 4-up; different data source
// and header label.

import WidgetKit
import SwiftUI

struct MyListLargeEntry: TimelineEntry {
    let date: Date
    let dramas: [WidgetDrama]
    let posters: [Data?]
}

struct MyListLargeProvider: TimelineProvider {
    func placeholder(in context: Context) -> MyListLargeEntry {
        MyListLargeEntry(date: Date(), dramas: [], posters: [])
    }

    func getSnapshot(in context: Context, completion: @escaping (MyListLargeEntry) -> Void) {
        // Gallery picker — bundled demo posters so the tile markets itself
        // instead of showing 4 empty placeholder cells.
        if context.isPreview && AppGroupStore.readMyList(limit: 1).isEmpty {
            let demo = WidgetDemoData.fourUp()
            completion(MyListLargeEntry(date: Date(), dramas: demo.dramas, posters: demo.posters))
            return
        }
        let list = AppGroupStore.readMyList(limit: 4)
        let cached = list.map { PosterCache.cached($0.posterUrl) }
        completion(MyListLargeEntry(date: Date(), dramas: list, posters: cached))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<MyListLargeEntry>) -> Void) {
        let list = AppGroupStore.readMyList(limit: 4)
        let next = Calendar.current.date(byAdding: .minute, value: 30, to: Date())
            ?? Date().addingTimeInterval(1800)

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
            completion(Timeline(
                entries: [MyListLargeEntry(date: Date(), dramas: list, posters: results)],
                policy: .after(next)
            ))
        }
    }
}

struct MyListLargeView: View {
    let entry: MyListLargeEntry

    var body: some View {
        // Per-cell Link views inside PosterStripTile route each poster to
        // its own drama; widgetURL would collapse all taps to a single
        // destination, so it's intentionally omitted here.
        PosterStripTile(
            topBadgeText: "My List",
            dramas: entry.dramas,
            posters: entry.posters,
            fallbackURL: URL(string: "filmx://mylist")!
        )
    }
}

struct MyListLargeWidget: Widget {
    let kind: String = "MyListLargeWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: MyListLargeProvider()) { entry in
            if #available(iOS 17.0, *) {
                MyListLargeView(entry: entry)
                    .containerBackground(.clear, for: .widget)
            } else {
                MyListLargeView(entry: entry)
            }
        }
        .configurationDisplayName("My List · 4-up")
        .description("Your four most-recently saved dramas.")
        .supportedFamilies([.systemMedium])
    }
}

@available(iOS 17.0, *)
#Preview("With dramas", as: .systemMedium) {
    MyListLargeWidget()
} timeline: {
    MyListLargeEntry(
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

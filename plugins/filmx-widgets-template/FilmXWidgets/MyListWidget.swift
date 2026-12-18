// My List — poster-hero tile showing the top (most recently saved) drama
// from the user's My List. Mirrors DramaWave / DramaBox: a cover image
// fills the tile, with a gold "MY LIST" badge at the top so it's instantly
// distinguishable from Continue Watching in the widget gallery.
//
// Data pipeline: RN app writes a JSON array to the App Group under
// `WidgetAppGroup.myListKey`, newest-first. The widget takes the head of
// that array and renders it.

import WidgetKit
import SwiftUI

// MARK: - Timeline

struct MyListEntry: TimelineEntry {
    let date: Date
    let drama: WidgetDrama?
    let posterData: Data?
}

struct MyListProvider: TimelineProvider {
    func placeholder(in context: Context) -> MyListEntry {
        // Lightweight stub — see notes in ContinueWatchingWidget.
        let stub = WidgetDrama(
            dramaId: "demo-placeholder",
            title: "The Romano Mafia",
            posterUrl: nil,
            episodeNumber: nil,
            deepLink: nil
        )
        return MyListEntry(date: Date(), drama: stub, posterData: nil)
    }

    func getSnapshot(in context: Context, completion: @escaping (MyListEntry) -> Void) {
        // Gallery picker always renders demo content — see the matching
        // notes in ContinueWatchingWidget.
        if context.isPreview {
            let demo = WidgetDemoData.single()
            completion(MyListEntry(date: Date(), drama: demo.drama, posterData: demo.poster))
            return
        }
        let drama = AppGroupStore.readMyListTop()
        let cached = PosterCache.cached(drama?.posterUrl)
        if cached == nil {
            let demo = WidgetDemoData.single()
            completion(MyListEntry(date: Date(), drama: drama ?? demo.drama, posterData: demo.poster))
            return
        }
        completion(MyListEntry(date: Date(), drama: drama, posterData: cached))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<MyListEntry>) -> Void) {
        let drama = AppGroupStore.readMyListTop()
        let next = Calendar.current.date(byAdding: .minute, value: 30, to: Date())
            ?? Date().addingTimeInterval(1800)

        PosterFetcher.fetch(drama?.posterUrl) { data in
            if drama == nil || data == nil {
                let demo = WidgetDemoData.single()
                let entry = MyListEntry(
                    date: Date(),
                    drama: drama ?? demo.drama,
                    posterData: data ?? demo.poster
                )
                completion(Timeline(entries: [entry], policy: .after(next)))
                return
            }
            let entry = MyListEntry(date: Date(), drama: drama, posterData: data)
            completion(Timeline(entries: [entry], policy: .after(next)))
        }
    }
}

// MARK: - View

struct MyListView: View {
    let entry: MyListEntry

    var body: some View {
        PosterHeroTile(
            posterData: entry.posterData,
            topBadgeIcon: "bookmark.fill",
            topBadgeText: "MY LIST",
            title: entry.drama?.title ?? "Save dramas you love",
            subtitle: entry.drama == nil
                ? "Add to My List to see them here"
                : "From your saved list",
            ctaLabel: entry.drama == nil ? "Open" : "Watch Now"
        )
        // Full-widget tap opens My List → History tab.
        .widgetURL(URL(string: "filmx://mylist?tab=history")!)
    }
}

// MARK: - Widget

struct MyListWidget: Widget {
    let kind: String = "MyListWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: MyListProvider()) { entry in
            if #available(iOS 17.0, *) {
                MyListView(entry: entry).containerBackground(Color.white, for: .widget)
            } else {
                MyListView(entry: entry)
            }
        }
        .configurationDisplayName("My List")
        .description("All your saved favourites in one place.")
        .supportedFamilies([.systemMedium])
    }
}

// MARK: - Previews

@available(iOS 17.0, *)
#Preview("With drama", as: .systemMedium) {
    MyListWidget()
} timeline: {
    MyListEntry(
        date: Date(),
        drama: WidgetDrama(
            dramaId: "sample",
            title: "Her Secret Billionaire",
            posterUrl: nil,
            episodeNumber: nil,
            deepLink: nil
        ),
        posterData: nil
    )
}

@available(iOS 17.0, *)
#Preview("Placeholder", as: .systemMedium) {
    MyListWidget()
} timeline: {
    MyListEntry(date: Date(), drama: nil, posterData: nil)
}

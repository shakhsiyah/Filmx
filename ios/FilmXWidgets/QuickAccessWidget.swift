// Quick Access — 2x2 grid of shortcut tiles that deep-link into Origin
// Max's main tabs. No live data; the timeline is a single static entry.
// Mirrors the "Quick Access" widget DramaBox / DramaWave ship alongside
// their Continue Watching + My List poster tiles.

import WidgetKit
import SwiftUI

// MARK: - Timeline

struct QuickAccessEntry: TimelineEntry {
    let date: Date
}

struct QuickAccessProvider: TimelineProvider {
    func placeholder(in context: Context) -> QuickAccessEntry { .init(date: Date()) }
    func getSnapshot(in context: Context, completion: @escaping (QuickAccessEntry) -> Void) {
        completion(.init(date: Date()))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<QuickAccessEntry>) -> Void) {
        completion(Timeline(entries: [.init(date: Date())], policy: .never))
    }
}

// MARK: - View

private struct ShortcutTile: View {
    let title: String
    let systemImage: String
    let url: URL

    var body: some View {
        // Link (not widgetURL) is required for per-zone taps on .systemMedium.
        // widgetURL only accepts ONE URL for the whole widget — with four on
        // child views iOS picks the first one in the view tree (History)
        // and every tap route there.
        Link(destination: url) {
            VStack(spacing: 6) {
                Image(systemName: systemImage)
                    .font(.system(size: 20, weight: .semibold))
                    .foregroundStyle(.white)
                Text(title)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(.white)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Color.white.opacity(0.18))
            .cornerRadius(14)
        }
    }
}

struct QuickAccessView: View {
    var body: some View {
        VStack(spacing: 8) {
            HStack(spacing: 8) {
                ShortcutTile(title: "History", systemImage: "clock.fill",
                             url: URL(string: "filmx://mylist?tab=history")!)
                ShortcutTile(title: "My List", systemImage: "bookmark.fill",
                             url: URL(string: "filmx://mylist")!)
            }
            HStack(spacing: 8) {
                ShortcutTile(title: "Home", systemImage: "house.fill",
                             url: URL(string: "filmx://home")!)
                ShortcutTile(title: "Rewards", systemImage: "gift.fill",
                             url: URL(string: "filmx://rewards")!)
            }
        }
        .padding(10)
        // Warm Origin Max brand gradient — coral to orange.
        .background(
            LinearGradient(
                colors: [Color(red: 0.98, green: 0.47, blue: 0.47),
                         Color(red: 0.96, green: 0.56, blue: 0.27)],
                startPoint: .top, endPoint: .bottom
            )
        )
    }
}

// MARK: - Widget

struct QuickAccessWidget: Widget {
    let kind: String = "QuickAccessWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: QuickAccessProvider()) { _ in
            if #available(iOS 17.0, *) {
                QuickAccessView().containerBackground(.clear, for: .widget)
            } else {
                QuickAccessView()
            }
        }
        .configurationDisplayName("Quick Access")
        .description("Launch your favourite features in one tap.")
        .supportedFamilies([.systemMedium])
    }
}

// MARK: - Previews

@available(iOS 17.0, *)
#Preview(as: .systemMedium) {
    QuickAccessWidget()
} timeline: {
    QuickAccessEntry(date: Date())
}

//
//  FilmXPlaybackLiveActivity.swift
//  FilmXLiveActivity
//
//  Promo-style Live Activity matching the DramaBox reference: large poster
//  on the left, drama title + genre chips + fire-emoji CTA line, big pink
//  Watch button spanning the bottom. Tapping anywhere on the card opens the
//  app to the player via widgetURL.
//

import ActivityKit
import WidgetKit
import SwiftUI

private enum Palette {
    static let pink = Color(red: 0xFF/255.0, green: 0x3B/255.0, blue: 0x5C/255.0)
    static let bg = Color.black
    static let chipBg = Color.white.opacity(0.10)
    static let subtle = Color.white.opacity(0.70)
    static let strong = Color.white
}

struct FilmXPlaybackLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: FilmXPlaybackAttributes.self) { context in
            LockScreenView(
                attributes: context.attributes,
                state: context.state
            )
            .activityBackgroundTint(Palette.bg)
            .activitySystemActionForegroundColor(Palette.pink)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    PosterThumb(url: context.state.posterUrl, size: 56)
                }
                DynamicIslandExpandedRegion(.center) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(context.attributes.dramaTitle)
                            .font(.headline)
                            .foregroundColor(Palette.strong)
                            .lineLimit(1)
                        HStack(spacing: 4) {
                            if let n = context.state.episodeNumber {
                                Chip(text: "EP.\(n)")
                            }
                            ForEach(context.state.tags.prefix(2), id: \.self) { tag in
                                Chip(text: tag)
                            }
                        }
                    }
                }
                DynamicIslandExpandedRegion(.bottom) {
                    WatchButton()
                }
            } compactLeading: {
                PosterThumb(url: context.state.posterUrl, size: 20)
            } compactTrailing: {
                Image(systemName: "play.fill")
                    .foregroundColor(Palette.pink)
            } minimal: {
                PosterThumb(url: context.state.posterUrl, size: 18)
            }
            .keylineTint(Palette.pink)
            .widgetURL(URL(string: "filmx://player?dramaId=\(context.attributes.dramaId)"))
        }
    }
}

// MARK: - Lock screen

private struct LockScreenView: View {
    let attributes: FilmXPlaybackAttributes
    let state: FilmXPlaybackAttributes.ContentState

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            // Cover artwork with exclusive badge overlay. 3:4 (aspect 0.75)
            // so the uploaded cover renders in its natural shape rather than
            // being center-cropped into a square.
            ZStack(alignment: .topLeading) {
                PosterThumb(url: state.posterUrl, size: 110, aspect: 0.75)
                    .cornerRadius(10)

                if let badge = state.exclusiveBadge, !badge.isEmpty {
                    HStack(spacing: 3) {
                        Image(systemName: "play.square.fill")
                            .font(.system(size: 9, weight: .bold))
                        Text(badge)
                            .font(.system(size: 9, weight: .semibold))
                    }
                    .foregroundColor(.white)
                    .padding(.horizontal, 5)
                    .padding(.vertical, 3)
                    .background(Palette.pink)
                    .cornerRadius(4)
                    .padding(6)
                }
            }

            VStack(alignment: .leading, spacing: 8) {
                Text(attributes.dramaTitle)
                    .font(.system(size: 16, weight: .bold))
                    .foregroundColor(Palette.strong)
                    .lineLimit(2)

                // Genre chip row — up to 2 tags. Hidden when empty.
                if !state.tags.isEmpty {
                    HStack(spacing: 6) {
                        ForEach(state.tags.prefix(2), id: \.self) { tag in
                            Chip(text: tag)
                        }
                    }
                }

                // CTA line — leading EP.<n> chip when an episode is known,
                // then the fire emoji + CTA text. Puts the "where I am"
                // context next to the "what to do" nudge so the user reads
                // them as one visual beat.
                HStack(spacing: 6) {
                    if let n = state.episodeNumber {
                        Chip(text: "EP.\(n)")
                    }
                    Text("🔥")
                        .font(.system(size: 13))
                    Text(state.ctaText)
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundColor(Palette.strong)
                        .lineLimit(1)
                }

                WatchButton()
                    .padding(.top, 2)
            }
        }
        .padding(14)
        .widgetURL(URL(string: "filmx://player?dramaId=\(attributes.dramaId)"))
    }
}

// MARK: - Pieces

private struct Chip: View {
    let text: String
    var body: some View {
        Text(text)
            .font(.system(size: 11, weight: .medium))
            .foregroundColor(Palette.strong)
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .background(Palette.chipBg)
            .cornerRadius(6)
    }
}

private struct WatchButton: View {
    // Whole card has widgetURL so the button is purely visual — the OS
    // routes the tap through to the main app, which lands on the player
    // at whatever episode the user left off on.
    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: "play.fill")
                .font(.system(size: 12, weight: .bold))
            Text("Continue Watching")
                .font(.system(size: 14, weight: .semibold))
        }
        .foregroundColor(.white)
        .frame(maxWidth: .infinity)
        .frame(height: 34)
        .background(Palette.pink)
        .cornerRadius(17)
    }
}

private struct PosterThumb: View {
    let url: String
    let size: CGFloat
    // 1.0 = square (Dynamic Island mini icons — the system forces round
    // shapes there and non-square thumbs look odd). 0.75 = 3:4 portrait,
    // used on the lock screen so an uploaded cover image renders in its
    // natural shape instead of being center-cropped into a square.
    var aspect: CGFloat = 1.0

    var body: some View {
        // Widget Extensions have no network access. The main app pre-caches
        // the poster to the App Group container; we read that file here.
        Group {
            if let image = Self.imageFromAppGroup(for: url) {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFill()
            } else {
                ZStack {
                    Color.white.opacity(0.08)
                    Image(systemName: "play.rectangle.fill")
                        .foregroundColor(Palette.pink)
                }
            }
        }
        .frame(width: size * aspect, height: size)
        .clipShape(RoundedRectangle(cornerRadius: size * 0.08))
    }

    private static func imageFromAppGroup(for url: String) -> UIImage? {
        guard !url.isEmpty, let fileURL = SharedPosterCache.fileURL(for: url) else { return nil }
        return UIImage(contentsOfFile: fileURL.path)
    }
}

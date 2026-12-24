//
//  PlaybackAttributes.swift
//  FilmX
//
//  ActivityKit shape for a FilmX drama promo Live Activity. The UI is
//  DramaBox-style: large poster, genre chips, fire-emoji CTA line, big
//  pink Watch button that opens the player.
//
//  Must stay field-for-field in sync with the TypeScript `LiveActivityContent`
//  in services/liveActivity/LiveActivityTypes.ts.
//
//  Included in BOTH the main app module AND the Widget Extension target.
//

import ActivityKit
import Foundation

public struct FilmXPlaybackAttributes: ActivityAttributes {

    public struct ContentState: Codable, Hashable {
        public var posterUrl: String
        public var tags: [String]
        public var ctaText: String
        public var exclusiveBadge: String?
        // Current episode number — rendered as "EP.1" chip. Optional so
        // pre-playback promos (no active episode yet) hide the chip.
        public var episodeNumber: Int?

        public init(
            posterUrl: String,
            tags: [String],
            ctaText: String,
            exclusiveBadge: String? = nil,
            episodeNumber: Int? = nil
        ) {
            self.posterUrl = posterUrl
            self.tags = tags
            self.ctaText = ctaText
            self.exclusiveBadge = exclusiveBadge
            self.episodeNumber = episodeNumber
        }
    }

    public let dramaId: String
    public let dramaTitle: String

    public init(dramaId: String, dramaTitle: String) {
        self.dramaId = dramaId
        self.dramaTitle = dramaTitle
    }
}

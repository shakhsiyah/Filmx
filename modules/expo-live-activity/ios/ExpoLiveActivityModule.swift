//
//  ExpoLiveActivityModule.swift
//  expo-live-activity
//
//  Main-app side of the FilmX Live Activity bridge. Starts, updates, and ends
//  the DramaBox-style promo activity and bridges command-queue events (which
//  the promo-style activity doesn't currently use) back to React Native.
//
//  Shares PlaybackAttributes.swift + SharedCommandQueue.swift with the Widget
//  Extension target. Those files must be in BOTH target's Compile Sources.
//

import ActivityKit
import ExpoModulesCore
import Foundation
import UIKit

// Mirrors services/liveActivity/LiveActivityTypes.ts `LiveActivityContent`.
private struct Payload: Codable {
    let dramaId: String
    let dramaTitle: String
    let posterUrl: String
    let tags: [String]
    let ctaText: String
    let exclusiveBadge: String?
    let episodeNumber: Int?
}

@available(iOS 16.1, *)
public class ExpoLiveActivityModule: Module {

    private var activity: Activity<FilmXPlaybackAttributes>?
    private var pollTimer: Timer?

    public func definition() -> ModuleDefinition {
        Name("ExpoLiveActivityModule")

        Events("onCommand")

        OnCreate {
            NotificationCenter.default.addObserver(
                forName: UIApplication.didBecomeActiveNotification,
                object: nil,
                queue: .main
            ) { [weak self] _ in
                self?.flushQueuedCommands()
            }
            self.pollTimer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
                self?.flushQueuedCommands()
            }
        }

        OnDestroy {
            self.pollTimer?.invalidate()
            self.pollTimer = nil
        }

        AsyncFunction("isSupported") { () -> Bool in
            ActivityAuthorizationInfo().areActivitiesEnabled
        }

        AsyncFunction("hasPermission") { () -> Bool in
            ActivityAuthorizationInfo().areActivitiesEnabled
        }

        AsyncFunction("requestPermission") { () -> Bool in
            ActivityAuthorizationInfo().areActivitiesEnabled
        }

        AsyncFunction("startActivity") { (payloadJson: String) async throws -> Void in
            try await self.start(payloadJson: payloadJson)
        }

        AsyncFunction("updateActivity") { (payloadJson: String) -> Void in
            try await self.update(payloadJson: payloadJson)
        }

        AsyncFunction("endActivity") { () -> Void in
            await self.end()
        }

        AsyncFunction("drainCommands") { () -> String in
            let items = SharedCommandQueue.drain()
            let encoded = (try? JSONEncoder().encode(items)) ?? Data("[]".utf8)
            return String(data: encoded, encoding: .utf8) ?? "[]"
        }
    }

    // MARK: - Actions

    private func start(payloadJson: String) async throws {
        guard let data = payloadJson.data(using: .utf8) else { return }
        let p = try JSONDecoder().decode(Payload.self, from: data)

        // Widget Extensions have no network access, so the poster must be in the
        // shared container before the activity renders. Wait for it here: the
        // activity is never re-rendered on its own, so starting first would
        // leave the placeholder showing. Cache hits return immediately, and a
        // failed download just means the placeholder.
        await Self.cachePoster(url: p.posterUrl)

        // Only ever show one card. Activities outlive the app process, so one
        // started by an earlier launch (app killed, or stopped from Xcode) is
        // still on the lock screen; end those, and any other one still running,
        // before starting the new one.
        for existing in Activity<FilmXPlaybackAttributes>.activities {
            if #available(iOS 16.2, *) {
                await existing.end(nil, dismissalPolicy: .immediate)
            } else {
                await existing.end(dismissalPolicy: .immediate)
            }
        }
        self.activity = nil

        let attrs = FilmXPlaybackAttributes(dramaId: p.dramaId, dramaTitle: p.dramaTitle)
        let state = FilmXPlaybackAttributes.ContentState(
            posterUrl: p.posterUrl,
            tags: p.tags,
            ctaText: p.ctaText,
            exclusiveBadge: p.exclusiveBadge,
            episodeNumber: p.episodeNumber
        )
        if #available(iOS 16.2, *) {
            self.activity = try Activity.request(
                attributes: attrs,
                content: ActivityContent(state: state, staleDate: nil)
            )
        } else {
            self.activity = try Activity.request(
                attributes: attrs,
                contentState: state
            )
        }
    }

    private func update(payloadJson: String) async throws {
        guard let activity = self.activity else { return }
        guard let data = payloadJson.data(using: .utf8) else { return }
        let p = try JSONDecoder().decode(Payload.self, from: data)

        // Make sure the poster for the new content is cached before the widget
        // tries to render it. Blocking the update keeps the activity visually
        // consistent — avoids a flash of placeholder when the user swipes to a
        // different drama.
        await Self.cachePoster(url: p.posterUrl)

        let next = FilmXPlaybackAttributes.ContentState(
            posterUrl: p.posterUrl,
            tags: p.tags,
            ctaText: p.ctaText,
            exclusiveBadge: p.exclusiveBadge,
            episodeNumber: p.episodeNumber
        )
        if #available(iOS 16.2, *) {
            await activity.update(ActivityContent(state: next, staleDate: nil))
        } else {
            await activity.update(using: next)
        }
    }

    // MARK: - Poster cache

    /// Side of the square thumbnail the widget reads, in pixels. The largest
    /// presentation is a 110pt square (lock screen), so 330px covers @3x.
    /// Full-size posters (e.g. 900x1600) are too large for a Live Activity to
    /// render: iOS shows an empty grey box instead of the image.
    private static let thumbnailSide: CGFloat = 330

    /// Center-crops to a square and scales down to `thumbnailSide`.
    private static func makeThumbnail(from data: Data) -> Data? {
        guard let image = UIImage(data: data), image.size.width > 0, image.size.height > 0 else { return nil }
        let side = thumbnailSide
        let scale = max(side / image.size.width, side / image.size.height)
        let drawSize = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        let origin = CGPoint(x: (side - drawSize.width) / 2, y: (side - drawSize.height) / 2)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let thumb = UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).image { _ in
            image.draw(in: CGRect(origin: origin, size: drawSize))
        }
        return thumb.jpegData(compressionQuality: 0.8)
    }

    private static func cachePoster(url: String) async {
        guard !url.isEmpty else { return }
        guard let remote = URL(string: url) else { return }
        guard let fileURL = SharedPosterCache.fileURL(for: url) else { return }

        // Cache hit — nothing to do.
        if FileManager.default.fileExists(atPath: fileURL.path) { return }

        do {
            try FileManager.default.createDirectory(
                at: fileURL.deletingLastPathComponent(),
                withIntermediateDirectories: true
            )
            let (data, _) = try await URLSession.shared.data(from: remote)
            guard let thumbnail = makeThumbnail(from: data) else { return }
            try thumbnail.write(to: fileURL, options: .atomic)
        } catch {
            // Silent failure — widget will render the placeholder tile.
        }
    }

    private func end() async {
        guard let activity = self.activity else { return }
        if #available(iOS 16.2, *) {
            await activity.end(nil, dismissalPolicy: .immediate)
        } else {
            await activity.end(dismissalPolicy: .immediate)
        }
        self.activity = nil
    }

    // MARK: - Command queue → JS bridge

    private func flushQueuedCommands() {
        let items = SharedCommandQueue.drain()
        guard !items.isEmpty else { return }
        for item in items {
            self.sendEvent("onCommand", [
                "kind": item.kind.rawValue,
                "at": item.at,
            ])
        }
    }
}

// Shared poster-hero layout for Continue Watching and My List.
// Split layout: portrait poster on the left (~42% width), content column
// on the right with badge + title + subtitle + gold Continue button.
// Matches DramaWave / DramaBox's Continue Watching tile, and keeps
// portrait drama covers from being stretched into a landscape hole.

import SwiftUI

struct PosterHeroTile: View {
    let posterData: Data?
    let topBadgeIcon: String
    let topBadgeText: String
    let title: String
    let subtitle: String
    /// Call-to-action label on the gold button (e.g. "Continue", "Watch Now").
    let ctaLabel: String

    var body: some View {
        // Dark backing so the right side has guaranteed contrast even
        // before the gradient + content stack paints over it.
        ZStack {
            Color.black

            HStack(spacing: 0) {
                posterColumn
                contentColumn
            }
        }
    }

    // MARK: - Left: poster column

    @ViewBuilder private var posterColumn: some View {
        posterImage
            // Fixed 2:3 portrait feel — GeometryReader-free so widget
            // render cost stays low. Width will be ~40% of systemMedium.
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipped()
            .layoutPriority(0.45)
    }

    @ViewBuilder private var posterImage: some View {
        if let data = posterData, let img = UIImage(data: data) {
            Image(uiImage: img)
                .resizable()
                .aspectRatio(contentMode: .fill)
        } else {
            // Branded placeholder — cinematic 3-light setup.
            placeholderPoster
        }
    }

    private var placeholderPoster: some View {
        ZStack {
            LinearGradient(
                colors: [
                    Color(red: 0.14, green: 0.04, blue: 0.09),
                    Color(red: 0.06, green: 0.02, blue: 0.04),
                    .black,
                ],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            RadialGradient(
                colors: [FilmXBrand.gold.opacity(0.42), .clear],
                center: UnitPoint(x: 0.7, y: 0.2),
                startRadius: 6,
                endRadius: 140
            )
            RadialGradient(
                colors: [Color(red: 0.58, green: 0.09, blue: 0.22).opacity(0.55), .clear],
                center: UnitPoint(x: 0.2, y: 0.9),
                startRadius: 8,
                endRadius: 160
            )
            // Centered play glyph so the placeholder reads as "video".
            Image(systemName: "play.rectangle.fill")
                .font(.system(size: 34, weight: .bold))
                .foregroundStyle(FilmXBrand.gold.opacity(0.9))
                .shadow(color: .black.opacity(0.4), radius: 4, y: 2)
        }
    }

    // MARK: - Right: content column

    @ViewBuilder private var contentColumn: some View {
        VStack(alignment: .leading, spacing: 0) {
            // Top badge — gold uppercase label.
            HStack(spacing: 5) {
                Image(systemName: topBadgeIcon)
                    .font(.system(size: 10, weight: .bold))
                Text(topBadgeText)
                    .font(.system(size: 10, weight: .heavy))
                    .tracking(0.7)
                    .lineLimit(1)
            }
            .foregroundStyle(FilmXBrand.gold)

            Spacer(minLength: 4)

            // Title — max 2 lines; shrinks if long.
            Text(title)
                .font(.system(size: 16, weight: .bold))
                .foregroundStyle(.white)
                .lineLimit(2)
                .multilineTextAlignment(.leading)
                .minimumScaleFactor(0.85)

            // Subtitle — episode marker / helper text.
            Text(subtitle)
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(.white.opacity(0.75))
                .lineLimit(1)
                .padding(.top, 2)

            Spacer(minLength: 6)

            continueButton
        }
        .padding(.vertical, 12)
        .padding(.horizontal, 12)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(
            // Subtle dark overlay so even if the poster leaks a pixel
            // under this column, the text stays readable.
            LinearGradient(
                colors: [.black.opacity(0.75), .black.opacity(0.95)],
                startPoint: .leading,
                endPoint: .trailing
            )
        )
        .layoutPriority(0.55)
    }

    private var continueButton: some View {
        HStack(spacing: 6) {
            Image(systemName: "play.fill")
                .font(.system(size: 10, weight: .bold))
            Text(ctaLabel)
                .font(.system(size: 12, weight: .bold))
                .lineLimit(1)
        }
        .foregroundStyle(.black)
        .padding(.vertical, 7)
        .padding(.horizontal, 12)
        .frame(maxWidth: .infinity)
        .background(FilmXBrand.gold)
        .clipShape(Capsule())
    }
}

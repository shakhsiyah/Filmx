// Widget bundle entry point. Each @Widget registered here appears as its
// own tile in the long-press Add Widget gallery under "Origin Max".
//
// Three widgets to match the DramaBox / DramaWave lineup:
//   - Quick Access        2x2 shortcut grid (History / My List / Home / Rewards)
//   - Continue Watching   poster hero of the last-watched drama
//   - My List             poster hero of the top saved favourite

import WidgetKit
import SwiftUI

@main
struct FilmXWidgetsBundle: WidgetBundle {
    var body: some Widget {
        QuickAccessWidget()
        ContinueWatchingWidget()
        MyListWidget()
        ContinueWatchingLargeWidget()
        MyListLargeWidget()
    }
}

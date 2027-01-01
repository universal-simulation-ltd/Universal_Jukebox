import AppIntents

// Play, pause and skip on the "Resume listening" widget (James, 2027-01-01).
//
// ⚠️ IN BOTH TARGETS: the app and the widget (`JukeboxWidget`). The widget's
// buttons are `Button(intent:)`, and because these intents are
// `AudioPlaybackIntent`s that the app has too, iOS runs `perform()` in the
// APP's process (starting it in the background if it is not running), never in
// the widget's. That is the only place the player is.
//
// The widget cannot see `JukeboxEngine`, so `perform()` calls `handler`, which
// the app sets as it starts (`AppDelegate`, to `WidgetShare.control`). In the
// widget's own process it stays nil and nothing happens.
//
// Three intents, not one toggle: a widget that has fallen behind (it is a
// still picture) then never does the opposite of what its button shows.
//
// `isDiscoverable = false`: these are the widget's buttons only. Siri and the
// Shortcuts app pause and skip through the lock screen's remote commands
// (see the note in `SiriIntents.swift`).
//
// iOS 17+. The app still supports 15 (AppIntents is weak-linked there); the
// widget itself needs 17, so it has no older version to fall back for.

@available(iOS 17.0, *)
enum WidgetTransport {
    static let play = "play"
    static let pause = "pause"
    static let next = "next"

    /// Set by the app. Returns once the widget's shared state is written, so
    /// the reload iOS makes when `perform()` returns draws the new state.
    @MainActor static var handler: ((String) async -> Void)?

    @MainActor
    static func run(_ action: String) async {
        await handler?(action)
    }
}

@available(iOS 17.0, *)
struct WidgetPlayIntent: AudioPlaybackIntent {
    static var title: LocalizedStringResource = "Play"
    static var isDiscoverable: Bool = false
    /// No unlock to play or pause, as for Siri's (`SiriIntents.swift`).
    static var authenticationPolicy: IntentAuthenticationPolicy { .alwaysAllowed }

    @MainActor
    func perform() async throws -> some IntentResult {
        await WidgetTransport.run(WidgetTransport.play)
        return .result()
    }
}

@available(iOS 17.0, *)
struct WidgetPauseIntent: AudioPlaybackIntent {
    static var title: LocalizedStringResource = "Pause"
    static var isDiscoverable: Bool = false
    /// No unlock to play or pause, as for Siri's (`SiriIntents.swift`).
    static var authenticationPolicy: IntentAuthenticationPolicy { .alwaysAllowed }

    @MainActor
    func perform() async throws -> some IntentResult {
        await WidgetTransport.run(WidgetTransport.pause)
        return .result()
    }
}

/// The next song, or 30 seconds on in a podcast: the lock screen's own two.
@available(iOS 17.0, *)
struct WidgetNextIntent: AudioPlaybackIntent {
    static var title: LocalizedStringResource = "Next"
    static var isDiscoverable: Bool = false
    /// No unlock to play or pause, as for Siri's (`SiriIntents.swift`).
    static var authenticationPolicy: IntentAuthenticationPolicy { .alwaysAllowed }

    @MainActor
    func perform() async throws -> some IntentResult {
        await WidgetTransport.run(WidgetTransport.next)
        return .result()
    }
}

import Foundation
import UIKit
import Security
import WidgetKit

/// What the "Resume listening" widget shows (`ios/App/JukeboxWidget/`): the
/// last song this app put on the lock screen, its album, and the record on
/// the machine that played it — the same picture as the lock screen's
/// (`src/lib/lockArt.ts`).
///
/// Written from `NowPlayingPlugin.show`, which the page calls once per track
/// change, so nothing on the web side knows the widget exists.
///
/// ⚠️ THROUGH THE KEYCHAIN, NOT AN APP GROUP. The widget runs in its own
/// process, and an App Group is the usual way to hand it data — but a NEW App
/// Group cannot be registered from the command line: `xcodebuild
/// -allowProvisioningUpdates` with the ASC API key answers "Authentication
/// failed: … bearer token" (handover 2026-09-29, again 2026-11-01). A keychain
/// access group under the team prefix needs no portal change at all, because
/// every team profile already allows `ZH9C5TS86A.*`. So one keychain item holds
/// the song and a small JPEG, readable by both targets
/// (`keychain-access-groups` in `App.entitlements` + `JukeboxWidget.entitlements`).
///
/// ⚠️ THE GROUP, SERVICE AND ACCOUNT ARE SHARED with `JukeboxWidget.swift`'s
/// `ResumeStore`, and so are the two JSON shapes (`resume`, `playback`).
/// Change one, change both.
enum WidgetShare {
    /// ⚠️ SECOND in `App.entitlements`' list, never first: the first group is
    /// where the SDK's keychain writes land when they name no group.
    static let accessGroup = "ZH9C5TS86A.uk.co.unisim.jukebox.widget"
    static let service = "uk.co.unisim.jukebox.widget"
    static let account = "resume"

    private static var last: String?
    /// The picture last written. Only touched on `queue`.
    private static var lastSleeve: String?

    /// Every write, in order. One at a time, so a press on the widget can wait
    /// for what it changed to be written before iOS redraws it (`flush`).
    private static let queue = DispatchQueue(label: "uk.co.unisim.jukebox.widget-share", qos: .utility)

    /// Main thread. The image work and the write go to a background queue.
    /// `tonearm`: the picture is a record (LP or single), so the widget lays
    /// its arm across it while the song plays and lifts it off when paused.
    static func save(title: String, artist: String, album: String, still: UIImage, tonearm: Bool) {
        lastMusic = Music(title: title, artist: artist, album: album, still: still, tonearm: tonearm, page: true)
        // ⚠️ A podcast on the lock screen keeps the widget too (2026-12-10:
        // the widget went back to the song while an episode played). The page
        // draws a song's picture whenever it loads or redraws one, playing or
        // not, so the song is only remembered here, for `restoreMusic`.
        if JukeboxEngine.shared.podcastMode { return }
        write(title: title, artist: artist, album: album, still: still, tonearm: tonearm, podcast: false, page: true)
    }

    /// Main thread. A song the ENGINE put on with the page away: the widget's
    /// Next, the lock screen's, or one song running into the next on a locked
    /// phone. The page is not there to draw it (`save`), and without this the
    /// widget kept the old song's name over the new song's progress bar.
    ///
    /// The same album as the page's last picture: that picture, with its arm.
    /// Another album: its own cover if the engine has one (`cover`), else the
    /// disc the widget draws. The page sends its real picture when it wakes.
    static func saveAway(title: String, artist: String, album: String, cover: UIImage?) {
        var still = cover
        var tonearm = false
        var page = false
        if let m = lastMusic, m.page, m.album == album {
            still = m.still
            tonearm = m.tonearm
            page = true
        }
        let first = lastMusic == nil
        lastMusic = Music(title: title, artist: artist, album: album, still: still, tonearm: tonearm, page: page)
        if JukeboxEngine.shared.podcastMode { return }
        // A press on the widget started the app to carry on with the song the
        // widget already shows: there is no picture here yet, and writing
        // would only take the widget's away.
        if first, still == nil, let shown = saved(), shown["kind"] as? String != "podcast",
           shown["title"] as? String == title, shown["artist"] as? String == artist,
           shown["album"] as? String == album { return }
        write(title: title, artist: artist, album: album, still: still, tonearm: tonearm, podcast: false, page: page)
    }

    // ── Podcasts ────────────────────────────────────────────────────────────
    // (James, 2026-12-05: "The widget needs to be updated for now playing
    // podcasts".) The engine's podcast player reports its episode here, the
    // way the page reports a song: the episode, its show, and its picture once
    // fetched (nil until then: the widget draws its own record). `kind` tells
    // the widget a tap on "Resume listening" means the podcast, not the music.
    // When music takes over again, `restoreMusic` puts the last song back, as
    // the page sends a song only when it changes.

    private struct Music {
        let title: String, artist: String, album: String
        let still: UIImage?
        let tonearm: Bool
        /// The page drew `still` (the record on its machine), not the engine.
        let page: Bool
    }
    private static var lastMusic: Music?

    /// Main thread.
    static func savePodcast(title: String, show: String, still: UIImage?) {
        write(title: title, artist: show, album: "", still: still, tonearm: false, podcast: true)
    }

    /// Main thread. The music is back on the lock screen: so is it on the widget.
    static func restoreMusic() {
        guard let m = lastMusic else { return }
        write(title: m.title, artist: m.artist, album: m.album, still: m.still, tonearm: m.tonearm, podcast: false, page: m.page)
    }

    private static func write(title: String, artist: String, album: String, still: UIImage?, tonearm: Bool, podcast: Bool, page: Bool = false) {
        let key = "\(title)|\(artist)|\(album)|\(tonearm)|\(podcast)|\(still != nil)|\(page)"
        // A track that is shown twice (the page re-sends on a change-over)
        // would spend a widget reload for nothing.
        //
        // ⚠️ THE PAGE'S PICTURE IS COMPARED ITSELF, not just "has one"
        // (2027-01-01). Started in the background by the widget's Play, the
        // page draws the record before its cover has loaded and again once it
        // has; told apart only by "has a picture", the second was dropped and
        // the widget kept a blank label. Only the page's: the podcast player
        // reports far more often, and its picture does not change under it.
        let same = key == last
        if same && !(page && still != nil) { return }
        last = key
        queue.async {
            // The widget draws it at most ~150 pt, and the item is read on
            // every reload: 360 px keeps it to a few tens of KB.
            let sleeve = still.flatMap { scaled($0, to: 360).jpegData(compressionQuality: 0.8)?.base64EncodedString() }
            if same && sleeve == lastSleeve { return }
            lastSleeve = sleeve
            let saved: [String: Any] = [
                "title": title, "artist": artist, "album": album,
                "at": Date().timeIntervalSince1970,
                "sleeve": sleeve ?? "",
                "tonearm": tonearm,
                "kind": podcast ? "podcast" : "music",
            ]
            guard store(saved, as: account) else { return }
            WidgetCenter.shared.reloadAllTimelines()
        }
    }

    // ── Playing or not ──────────────────────────────────────────────────────
    // While a song plays the widget says "Now playing" with the song's own
    // progress bar (James, 2026-11-02: "when playing could it show that?").
    // `NowPlayingPlugin.update` (the page's player) and
    // `JukeboxEngine.publishNowPlaying` (the native engine) both report here.
    //
    // ⚠️ RELOADS ONLY ON A CHANGE: play ↔ pause, a new length (a new song), or
    // a jump of more than 3 s (a seek). Both callers fire far more often than
    // that, and the widget draws the bar moving on its own from `start` and
    // `duration` (`ProgressView(timerInterval:)`). The widget also stops
    // saying "Now playing" once the song should have ended, so an app that
    // was closed mid-song doesn't leave it claiming to play forever.

    static let playbackAccount = "playback"
    private static var sentPlaying: Bool?
    private static var sentStart: Double = 0
    private static var sentDuration: Double = -1

    /// Main thread.
    static func playback(playing: Bool, elapsed: Double, duration: Double) {
        guard Thread.isMainThread else {
            DispatchQueue.main.async { playback(playing: playing, elapsed: elapsed, duration: duration) }
            return
        }
        let length = duration.isFinite && duration > 0 ? duration : 0
        let start = Date().timeIntervalSince1970 - (elapsed.isFinite ? elapsed : 0)
        if playing == sentPlaying, length == sentDuration, !playing || abs(start - sentStart) <= 3 { return }
        sentPlaying = playing
        sentStart = start
        sentDuration = length
        let item: [String: Any] = ["playing": playing, "start": start, "duration": length]
        queue.async {
            if store(item, as: playbackAccount) { WidgetCenter.shared.reloadAllTimelines() }
        }
    }

    // ── The widget's buttons ────────────────────────────────────────────────
    // Play, pause and skip on the widget (James, 2027-01-01). The buttons are
    // App Intents (`ios/App/Shared/WidgetTransport.swift`), which iOS runs in
    // this process, in the background, starting the app if it has to.
    //
    // A press is a lock-screen press (`JukeboxEngine.remote`): the page's own
    // handlers with the app on screen, the engine at once otherwise, and for a
    // podcast Next is 30 seconds on, as on the lock screen.
    //
    // ⚠️ `remote` SAYS "DONE" WHEN NOTHING IS LOADED, so that is asked first.
    // With nothing loaded (the app was closed and this press started it):
    //   - music: the engine plays alone, as Siri's "play music" does on a
    //     locked phone (`SiriPlayer`): carry on, else shuffle songs.
    //   - a podcast, or music the engine can't start alone (no library written
    //     down yet, or only the example's songs): the page has to do it, and a
    //     widget's button cannot open the app. So the widget is told
    //     (`needsApp`), draws itself without the button, and the next tap opens
    //     the app to carry on, exactly as before there were buttons.

    /// Main thread. Returns when the widget's state is written.
    @available(iOS 17.0, *)
    @MainActor
    static func control(_ action: String) async {
        let engine = JukeboxEngine.shared
        let active = UIApplication.shared.applicationState == .active
        let loaded = engine.enabled && (engine.podcastMode ? engine.podcast.entry != nil : engine.hasSong)
        CommandLog.note("widget: \(action) app=\(UIApplication.shared.applicationState.rawValue) loaded=\(loaded)")
        var wants: Bool?
        var opens = false
        switch action {
        case WidgetTransport.pause:
            if loaded { engine.remote("pause") }
            wants = false
        case WidgetTransport.next:
            if loaded { engine.remote("nexttrack") }
        case WidgetTransport.play:
            wants = true
            if loaded {
                engine.remote("play")
            } else if active {
                ShortcutsBridge.receive(savedKind() == "podcast" ? "podcast" : "play")
            } else if savedKind() == "podcast" || SiriPlayer.run(action: "play") != .played {
                CommandLog.note("widget: play needs the app")
                wants = nil
                opens = true
            }
        default:
            return
        }
        // With the app on screen the page does it, a moment later; a song
        // started from nothing takes a moment to sound.
        if let wants = wants {
            for _ in 0..<40 where engine.soundingNow != wants {
                try? await Task.sleep(nanoseconds: 50_000_000)
            }
        } else {
            try? await Task.sleep(nanoseconds: 300_000_000)
        }
        if opens {
            needsApp()
        } else if sentPlaying == nil {
            // This launch has reported nothing (the press started the app, and
            // nothing is playing): a widget still saying "Now playing" from a
            // song the closed app never finished is put right.
            playback(playing: engine.soundingNow, elapsed: 0, duration: 0)
        }
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            queue.async { done.resume() }
        }
    }

    /// Not playing, and Play has to be done by the page: see above. The next
    /// real report (`playback`) replaces it.
    private static func needsApp() {
        sentPlaying = nil
        let item: [String: Any] = ["playing": false, "start": Date().timeIntervalSince1970, "duration": 0, "needsApp": true]
        queue.async {
            if store(item, as: playbackAccount) { WidgetCenter.shared.reloadAllTimelines() }
        }
    }

    /// `music` or `podcast`: what the widget is showing.
    private static func savedKind() -> String {
        saved()?["kind"] as? String ?? "music"
    }

    /// The song or episode the widget is showing, as last written (`resume`).
    private static func saved() -> [String: Any]? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecAttrAccessGroup as String: accessGroup,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var result: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return nil }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    /// One JSON item in the shared group, replaced in place.
    private static func store(_ object: [String: Any], as itemAccount: String) -> Bool {
        guard let data = try? JSONSerialization.data(withJSONObject: object) else { return false }
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: itemAccount,
            kSecAttrAccessGroup as String: accessGroup,
        ]
        var status = SecItemUpdate(query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if status == errSecItemNotFound {
            var add = query
            add[kSecValueData as String] = data
            // The Lock Screen widget reloads while the phone is locked.
            add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            status = SecItemAdd(add as CFDictionary, nil)
        }
        if status != errSecSuccess {
            print("[jukebox:native] widget: keychain write (\(itemAccount)) failed, OSStatus \(status)")
            return false
        }
        return true
    }

    private static func scaled(_ image: UIImage, to side: CGFloat) -> UIImage {
        let longest = max(image.size.width, image.size.height)
        guard longest > side else { return image }
        let factor = side / longest
        let size = CGSize(width: image.size.width * factor, height: image.size.height * factor)
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        return UIGraphicsImageRenderer(size: size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
    }
}

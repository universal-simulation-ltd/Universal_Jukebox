import Foundation
import UIKit
import AVFoundation
import MediaPlayer
import Capacitor

/// The lock screen's picture of what is playing, and — on iOS 26 — the record
/// in it TURNING (James, 2026-09-10: "make the lockscreen player more 'us'").
///
/// `MPMediaItemAnimatedArtwork` takes a short looping video file. `lockArt.ts`
/// draws the disc (the cover as its label) and this plugin spins it through one
/// revolution into a video, at whatever size the system asks for, and caches it.
///
/// ⚠️ WEBKIT ALREADY PUBLISHES A NOW-PLAYING ENTRY for the page's `<audio>`.
/// The first `show` looks at this app's `MPNowPlayingInfoCenter` before touching
/// it, and picks a mode it reports back to the page:
///   - `merge` — the center already holds WebKit's entry, so only the animated
///     artwork is added to it, and a timer puts it back whenever WebKit's next
///     update replaces the dictionary. The buttons stay WebKit's.
///   - `own` — the center is empty, so WebKit publishes somewhere else. The
///     entry here is complete (title, progress, artwork), its progress is fed by
///     `update`, and its buttons are answered by sending `command` events to the
///     page, which runs the same handlers as the Media Session.
@objc(NowPlayingPlugin)
public class NowPlayingPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NowPlayingPlugin"
    public let jsName = "JukeboxNowPlaying"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "artist", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "log", returnType: CAPPluginReturnPromise)
    ]

    private enum Mode: String { case unknown, merge, own }

    // All main thread.
    private var mode: Mode = .unknown
    private var ours: [String: Any] = [:]
    private var keeper: Timer?
    private var commandsOn = false

    /// The key whose IDENTITY says whether the entry on screen is still ours.
    ///
    /// ⚠️ An OBJECT WE MADE, never a string. WebKit's entry carries the same
    /// title as ours — the page hands it the same `MediaMetadata` — so a title
    /// that matches proves nothing about who wrote the dictionary. The artwork
    /// is ours alone, and a dictionary we did not write holds a different one
    /// or none at all.
    private var sentinel: String?

    /// What was last published in `own` mode, and when — so a re-apply after
    /// something else overwrote the entry can advance the clock rather than
    /// putting the progress bar back where it was a second ago.
    private var sentRate: Double = 0
    private var sentElapsed: Double = 0
    private var sentDuration: Double = 0
    private var sentAt = Date()

    /// Diagnostics for the ▶-over-a-playing-song bug (2026-09-29): when the page
    /// last said play/pause, and when the keeper last said it was alive — both
    /// into `commands.log`, which survives the phone being locked.
    private var loggedRate: Double = -1
    private var loggedUpdateAt = Date.distantPast
    private var loggedKeeperAt = Date.distantPast

    /// Headphones in or out, and interruptions, for the page's saved log
    /// (James, 2026-09-11: "still random issues with the lockscreen controls -
    /// not sure if it was when i put headphone in"). OBSERVED only: this app
    /// must never touch its own audio session — see `AppDelegate`.
    override public func load() {
        let centre = NotificationCenter.default
        centre.addObserver(self, selector: #selector(routeChanged(_:)),
                           name: AVAudioSession.routeChangeNotification, object: nil)
        centre.addObserver(self, selector: #selector(interrupted(_:)),
                           name: AVAudioSession.interruptionNotification, object: nil)
    }

    @objc private func routeChanged(_ note: Notification) {
        let raw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt ?? 0
        let reason: String
        switch AVAudioSession.RouteChangeReason(rawValue: raw) ?? .unknown {
        case .newDeviceAvailable: reason = "device in"
        case .oldDeviceUnavailable: reason = "device out"
        case .categoryChange: reason = "category"
        case .override: reason = "override"
        case .wakeFromSleep: reason = "wake"
        case .noSuitableRouteForCategory: reason = "no route"
        case .routeConfigurationChange: reason = "configuration"
        default: reason = "other \(raw)"
        }
        let outputs = AVAudioSession.sharedInstance().currentRoute.outputs
            .map { $0.portType.rawValue }.joined(separator: ",")
        DispatchQueue.main.async {
            self.notifyListeners("audio", data: ["kind": "route", "reason": reason, "outputs": outputs])
        }
    }

    /// ⚠️ THE PAGE ACTS ON THIS ONE, and it is the only `audio` event that is
    /// more than a log line (James, 2026-09-15: "when doing hey siri the track
    /// stops, and doesn't come back"). Siri interrupts WebKit's playback, the
    /// `<audio>` is found paused, and nothing had ever started it again.
    ///
    /// Still OBSERVED only: nothing here touches the audio session, activates
    /// it or resumes anything. All it does is report what iOS said, and the
    /// page decides — see `interruptionEnded` in `lib/audio.ts`. The rule in
    /// `AppDelegate` stands; the last time this app so much as activated its
    /// own session it cost background playback entirely.
    ///
    /// `shouldResume` is iOS's own answer to "is this yours to take back": it
    /// is absent when something else has claimed the audio (ask Siri to play a
    /// podcast and it is the podcast's now, not ours).
    ///
    /// ⚠️ THE KEY IS LEFT OUT ALTOGETHER when iOS sent no options, rather than
    /// sent as false. They are different answers and the page acts on the
    /// difference: false is iOS saying no, missing is iOS saying nothing, and
    /// "either way come back on later" is the answer to nothing. See
    /// `shouldComeBack` in `lib/interruption.ts`.
    @objc private func interrupted(_ note: Notification) {
        let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt ?? 99
        let type = raw == AVAudioSession.InterruptionType.began.rawValue ? "began"
            : raw == AVAudioSession.InterruptionType.ended.rawValue ? "ended" : "other \(raw)"
        // ⚠️ `otherAudio` is for the LOG only, never as a test of whose audio it
        // is: WebKit plays our music in its own process, so our own song reads
        // as "other audio playing" — the trap recorded in `AppDelegate`.
        var data: JSObject = [
            "kind": "interruption",
            "type": type,
            "otherAudio": AVAudioSession.sharedInstance().isOtherAudioPlaying,
        ]
        if let options = note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt {
            data["shouldResume"] = AVAudioSession.InterruptionOptions(rawValue: options).contains(.shouldResume)
        }
        // ⚠️ The REASON key only exists from iOS 14.5, and this app supports
        // 14.0 — reading it unguarded fails the build, not the run.
        if #available(iOS 14.5, *) {
            data["reason"] = Int(note.userInfo?[AVAudioSessionInterruptionReasonKey] as? UInt ?? 99)
        }
        DispatchQueue.main.async {
            self.notifyListeners("audio", data: data)
        }
    }

    @objc func show(_ call: CAPPluginCall) {
        guard let artworkId = call.getString("artworkId"),
              let stillData = call.getString("still").flatMap({ Data(base64Encoded: $0) }),
              let still = UIImage(data: stillData) else {
            call.reject("No artwork was sent.", "BAD_ARGS")
            return
        }
        let disc = call.getString("disc").flatMap { Data(base64Encoded: $0) }.flatMap { UIImage(data: $0) }
        let ground = call.getArray("ground", String.self) ?? ["#1e293b", "#020617"]
        let spin = call.getDouble("spinSeconds")
        let title = call.getString("title") ?? ""
        let artist = call.getString("artist") ?? ""
        let album = call.getString("album") ?? ""
        let elapsed = call.getDouble("elapsed") ?? 0
        let duration = call.getDouble("duration") ?? 0
        let rate = call.getDouble("rate") ?? 0
        let tonearm = call.getBool("tonearm") ?? false

        DispatchQueue.main.async {
            // The "Resume listening" widget follows the lock screen, in either mode.
            WidgetShare.save(title: title, artist: artist, album: album, still: still, tonearm: tonearm)
            // ⚠️ WITH THE NATIVE ENGINE ON, THE ENTRY IS THE ENGINE'S. It knows
            // exactly what is playing and where, and answers the buttons itself
            // when the page cannot (a locked phone). So this plugin draws the
            // picture and hands it over, and writes nothing to the centre and
            // registers no commands: two writers of one entry is the ▶-over-a-
            // playing-song story all over again. See `JukeboxEngine.swift`.
            if JukeboxEngine.shared.enabled {
                var animated: [String: Any] = [:]
                var supported: [String] = []
                if #available(iOS 26.0, *) {
                    supported = MPNowPlayingInfoCenter.supportedAnimatedArtworkKeys
                    if let disc = disc, let spin = spin, spin > 0, !supported.isEmpty {
                        let art = SpinArt(id: artworkId, disc: disc, ground: ground, seconds: spin)
                        let artwork = MPMediaItemAnimatedArtwork(
                            artworkID: artworkId,
                            previewImageRequestHandler: { size, done in done(art.preview(size)) },
                            videoAssetFileURLRequestHandler: { size, done in art.video(size, done) })
                        for key in supported { animated[key] = artwork }
                    }
                }
                JukeboxEngine.shared.adoptArtwork(title: title, still: still, animated: animated)
                call.resolve(["animated": !animated.isEmpty, "supportedKeys": supported, "mode": "engine"])
                return
            }
            let center = MPNowPlayingInfoCenter.default()
            if self.mode == .unknown {
                self.mode = (center.nowPlayingInfo?.isEmpty == false) ? .merge : .own
                print("[jukebox:native] now playing: mode=\(self.mode.rawValue) existingKeys=\(center.nowPlayingInfo?.keys.sorted() ?? [])")
            }

            var info: [String: Any] = [:]
            if self.mode == .own {
                info[MPMediaItemPropertyTitle] = title
                info[MPMediaItemPropertyArtist] = artist
                info[MPMediaItemPropertyAlbumTitle] = album
                if duration > 0 { info[MPMediaItemPropertyPlaybackDuration] = duration }
                info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = elapsed
                info[MPNowPlayingInfoPropertyPlaybackRate] = rate
                info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: still.size) { _ in still }
            }

            var animated = false
            var supported: [String] = []
            if #available(iOS 26.0, *) {
                supported = MPNowPlayingInfoCenter.supportedAnimatedArtworkKeys
                if let disc = disc, let spin = spin, spin > 0, !supported.isEmpty {
                    let art = SpinArt(id: artworkId, disc: disc, ground: ground, seconds: spin)
                    let artwork = MPMediaItemAnimatedArtwork(
                        artworkID: artworkId,
                        previewImageRequestHandler: { size, done in done(art.preview(size)) },
                        videoAssetFileURLRequestHandler: { size, done in art.video(size, done) })
                    for key in supported { info[key] = artwork }
                    animated = true
                }
            }

            self.ours = info
            // `own` always has artwork of its own; `merge` adds nothing but the
            // animated artwork, so that is the only thing there is to watch.
            if self.mode == .own {
                self.sentinel = MPMediaItemPropertyArtwork
            } else {
                self.sentinel = animated ? supported.first : nil
            }
            self.apply()
            if self.mode == .own {
                self.remember(elapsed: elapsed, duration: duration, rate: rate)
                self.enableCommands()
                if #available(iOS 13.0, *) { center.playbackState = rate > 0 ? .playing : .paused }
            }
            self.keep()
            CommandLog.note("show \"\(title)\" rate=\(rate) at=\(Int(elapsed)) app=\(UIApplication.shared.applicationState.rawValue)")
            call.resolve(["animated": animated, "supportedKeys": supported, "mode": self.mode.rawValue])
        }
    }

    @objc func update(_ call: CAPPluginCall) {
        let elapsed = call.getDouble("elapsed") ?? 0
        let duration = call.getDouble("duration") ?? 0
        let rate = call.getDouble("rate") ?? 0
        DispatchQueue.main.async {
            // The engine's entry runs on the engine's own clock.
            if JukeboxEngine.shared.enabled { call.resolve(); return }
            // The widget's "Now playing" (the engine reports its own).
            WidgetShare.playback(playing: rate > 0, elapsed: elapsed, duration: duration)
            // ⚠️ IN `merge` MODE THIS SETS THE PLAY/PAUSE STATE AND NOTHING ELSE,
            // which is why it is above the guard rather than below it.
            //
            // The dictionary is WebKit's in that mode and ours is only laid over
            // it, so writing an elapsed time of our own would make two writers of
            // one scrub bar and a bar that jitters between them. `playbackState`
            // is a property of the CENTRE rather than of the dictionary, it is
            // exactly the button that keeps being wrong, and asserting it can
            // only ever say the true thing — that the music is playing.
            //
            // Before this, merge mode had no writer at all: the page returned
            // early (`followProgress`) and `keep()` skips `playbackState` for
            // anything but `own`. WebKit's PAUSED across a change-over stood
            // unopposed, which is the likeliest reason the ▶ outlived the fix
            // meant to end it (James, 2026-09-15, on the first build to carry
            // any of it: "lock screen still has the play button issue after a
            // track change").
            if #available(iOS 13.0, *) {
                MPNowPlayingInfoCenter.default().playbackState = rate > 0 ? .playing : .paused
            }
            if rate != self.loggedRate || Date().timeIntervalSince(self.loggedUpdateAt) > 30 {
                CommandLog.note("update rate=\(rate) at=\(Int(elapsed)) mode=\(self.mode.rawValue) app=\(UIApplication.shared.applicationState.rawValue)")
                self.loggedRate = rate
                self.loggedUpdateAt = Date()
            }
            guard self.mode == .own, !self.ours.isEmpty else { call.resolve(); return }
            self.ours[MPNowPlayingInfoPropertyElapsedPlaybackTime] = elapsed
            self.ours[MPNowPlayingInfoPropertyPlaybackRate] = rate
            if duration > 0 { self.ours[MPMediaItemPropertyPlaybackDuration] = duration }
            self.remember(elapsed: elapsed, duration: duration, rate: rate)
            self.apply()
            call.resolve()
        }
    }

    /// The artist line of the `own` entry — a lyric line while one is being
    /// sung, when "Lyrics on the lock screen" is on (`src/lib/lockLyrics.ts`).
    ///
    /// ⚠️ INTO `ours`, not just the centre: the keeper re-applies `ours` whenever
    /// WebKit writes over the entry, and would put the artist straight back.
    /// In `merge` the entry is WebKit's and follows the page's metadata, so
    /// there is nothing to do here.
    @objc func artist(_ call: CAPPluginCall) {
        let artist = call.getString("artist") ?? ""
        DispatchQueue.main.async {
            if JukeboxEngine.shared.enabled {
                JukeboxEngine.shared.setArtistLine(artist)
                call.resolve()
                return
            }
            guard self.mode == .own, !self.ours.isEmpty else { call.resolve(); return }
            self.ours[MPMediaItemPropertyArtist] = artist
            // Where the clock has got to, or re-applying would jump the bar back.
            self.ours[MPNowPlayingInfoPropertyElapsedPlaybackTime] = self.elapsedNow()
            self.apply()
            call.resolve()
        }
    }

    /// The end of `commands.log`, for "Copy playback log" in Settings
    /// (`src/lib/playbackLog.ts`) — so a lock-screen report can be pasted from
    /// the phone instead of waiting for it to be plugged into the Mac.
    @objc func log(_ call: CAPPluginCall) {
        call.resolve(["text": CommandLog.tail(bytes: 60_000)])
    }

    @objc func clear(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            // The engine's entry goes when the engine stops (`stop`).
            if JukeboxEngine.shared.enabled { call.resolve(); return }
            WidgetShare.playback(playing: false, elapsed: 0, duration: 0)
            self.keeper?.invalidate()
            self.keeper = nil
            if self.mode == .own {
                MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            } else if var info = MPNowPlayingInfoCenter.default().nowPlayingInfo {
                for key in self.ours.keys { info.removeValue(forKey: key) }
                MPNowPlayingInfoCenter.default().nowPlayingInfo = info
            }
            self.ours = [:]
            self.sentinel = nil
            call.resolve()
        }
    }

    /// `own` replaces the entry; `merge` lays our keys over WebKit's.
    private func apply() {
        let center = MPNowPlayingInfoCenter.default()
        var info: [String: Any] = mode == .merge ? (center.nowPlayingInfo ?? [:]) : [:]
        for (key, value) in ours { info[key] = value }
        center.nowPlayingInfo = info
    }

    /// What was last sent, for a re-apply that has to guess the clock.
    private func remember(elapsed: Double, duration: Double, rate: Double) {
        sentElapsed = elapsed
        sentRate = rate
        if duration > 0 { sentDuration = duration }
        sentAt = Date()
    }

    /// Where playback would be now, running iOS's own clock forward from the
    /// last thing the page told us.
    private func elapsedNow() -> Double {
        guard sentRate > 0 else { return sentElapsed }
        let run = sentElapsed + Date().timeIntervalSince(sentAt) * sentRate
        return sentDuration > 0 ? min(run, sentDuration) : run
    }

    /// Put our entry back when something else has written over it.
    ///
    /// ⚠️ BOTH MODES NEED THIS, and for the same reason — WebKit rewrites its
    /// whole dictionary on its own updates, dropping ours. `merge` has had a
    /// keeper since the mode existed; `own` had none, on the assumption that
    /// WebKit publishes somewhere else. That assumption is only as good as the
    /// ONE look `show` takes: the first entry goes out during the countdown,
    /// before a note has played and so before WebKit has published anything at
    /// all, which is precisely when the centre looks empty and `own` is chosen.
    /// WebKit then starts writing to the same centre, and its write at a track
    /// change says paused — so the lock screen kept the play button over a song
    /// that was playing, and the animated artwork went with the dictionary it
    /// was dropped from (James, 2026-09-14).
    ///
    /// `playbackState` is checked separately: it is a property of the centre
    /// rather than of the dictionary, so it can be wrong on its own.
    private func keep() {
        keeper?.invalidate()
        guard !ours.isEmpty, let key = sentinel else { return }
        keeper = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self] _ in
            guard let self = self, !self.ours.isEmpty else { return }
            let center = MPNowPlayingInfoCenter.default()
            if Date().timeIntervalSince(self.loggedKeeperAt) > 30 {
                CommandLog.note("keeper alive state=\(center.playbackState.rawValue) sentRate=\(self.sentRate) app=\(UIApplication.shared.applicationState.rawValue)")
                self.loggedKeeperAt = Date()
            }
            if (center.nowPlayingInfo?[key] as AnyObject?) !== (self.ours[key] as AnyObject?) {
                let rate = center.nowPlayingInfo?[MPNowPlayingInfoPropertyPlaybackRate] ?? "none"
                CommandLog.note("keeper: entry overwritten (rate there=\(rate) state=\(center.playbackState.rawValue)) — reapplied")
                // Not where the page last said it was — where it would have got
                // to since, or the bar jumps backwards on every rescue.
                if self.mode == .own { self.ours[MPNowPlayingInfoPropertyElapsedPlaybackTime] = self.elapsedNow() }
                self.apply()
            }
            guard self.mode == .own else { return }
            if #available(iOS 13.0, *) {
                let wanted: MPNowPlayingPlaybackState = self.sentRate > 0 ? .playing : .paused
                if center.playbackState != wanted {
                    CommandLog.note("keeper: playbackState was \(center.playbackState.rawValue), set \(wanted.rawValue) app=\(UIApplication.shared.applicationState.rawValue)")
                    center.playbackState = wanted
                }
            }
        }
    }

    /// `own` only: the lock screen's buttons, handed to the page.
    private func enableCommands() {
        guard !commandsOn else { return }
        commandsOn = true
        CommandLog.note("commands on (mode=\(mode.rawValue))")
        let center = MPRemoteCommandCenter.shared()
        let forward: [(MPRemoteCommand, String)] = [
            (center.playCommand, "play"),
            (center.pauseCommand, "pause"),
            (center.togglePlayPauseCommand, "toggle"),
            (center.nextTrackCommand, "nexttrack"),
            (center.previousTrackCommand, "previoustrack")
        ]
        for (command, action) in forward {
            command.isEnabled = true
            command.addTarget { [weak self] _ in
                CommandLog.note("\(action) state=\(UIApplication.shared.applicationState.rawValue)")
                self?.notifyListeners("command", data: ["action": action])
                return .success
            }
        }
        center.changePlaybackPositionCommand.isEnabled = true
        center.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let seek = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            self?.notifyListeners("command", data: ["action": "seekto", "position": seek.positionTime])
            return .success
        }
        // A music player's side buttons are the tracks, not ±10 s.
        center.skipForwardCommand.isEnabled = false
        center.skipBackwardCommand.isEnabled = false
    }
}

/// One revolution of a disc as a looping video, over the album's ground.
///
/// Frame 0 is the preview image, so the still and the video meet. Videos are
/// cached in Caches by artwork id and size — the system re-asks for them.
final class SpinArt {
    private let id: String
    private let disc: CGImage?
    private let top: CGColor
    private let bottom: CGColor
    private let seconds: Double
    private let queue = DispatchQueue(label: "uk.co.unisim.jukebox.spin-art")

    init(id: String, disc: UIImage, ground: [String], seconds: Double) {
        self.id = id
        self.disc = disc.cgImage
        self.top = SpinArt.color(ground.first ?? "#1e293b")
        self.bottom = SpinArt.color(ground.count > 1 ? ground[1] : "#020617")
        self.seconds = seconds
    }

    func preview(_ size: CGSize) -> UIImage? {
        print("[jukebox:native] spin art: preview asked for \(Int(size.width))x\(Int(size.height))")
        let (w, h) = SpinArt.pixels(size)
        guard let ctx = SpinArt.context(w, h, data: nil, bytesPerRow: 0) else { return nil }
        draw(ctx, w, h, angle: 0)
        return ctx.makeImage().map { UIImage(cgImage: $0) }
    }

    func video(_ size: CGSize, _ done: @escaping (URL?) -> Void) {
        queue.async {
            let (w, h) = SpinArt.pixels(size)
            let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
                .appendingPathComponent("jukebox-lock-art", isDirectory: true)
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let safe = self.id.replacingOccurrences(of: "[^A-Za-z0-9._-]", with: "_", options: .regularExpression)
            let url = dir.appendingPathComponent("\(safe)-\(w)x\(h).mov")
            if FileManager.default.fileExists(atPath: url.path) {
                print("[jukebox:native] spin art: video asked for \(w)x\(h) — cached")
                done(url)
                return
            }
            let started = Date()
            let ok = self.write(w, h, to: url)
            print("[jukebox:native] spin art: video asked for \(w)x\(h) — written=\(ok) in \(Int(Date().timeIntervalSince(started) * 1000))ms")
            done(ok ? url : nil)
        }
    }

    private func write(_ w: Int, _ h: Int, to url: URL) -> Bool {
        let temp = url.deletingLastPathComponent().appendingPathComponent(UUID().uuidString + ".mov")
        guard let writer = try? AVAssetWriter(outputURL: temp, fileType: .mov) else { return false }
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: w,
            AVVideoHeightKey: h
        ])
        input.expectsMediaDataInRealTime = false
        let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey as String: w,
            kCVPixelBufferHeightKey as String: h
        ])
        guard writer.canAdd(input) else { return false }
        writer.add(input)
        guard writer.startWriting() else { return false }
        writer.startSession(atSourceTime: .zero)

        let fps: Int32 = 30
        // ⚠️ SEVERAL WHOLE TURNS, at least six seconds a loop. One turn was a
        // 1.8-second video, and nobody saw it move on the lock screen
        // (2026-09-11); the system's own animated covers run for many seconds.
        // Whole turns keep the loop seamless.
        let turns = max(1, Int((6.0 / seconds).rounded(.up)))
        let frames = max(12, Int((seconds * Double(turns) * Double(fps)).rounded()))
        for i in 0..<frames {
            while !input.isReadyForMoreMediaData { Thread.sleep(forTimeInterval: 0.005) }
            guard let pool = adaptor.pixelBufferPool else { return false }
            var made: CVPixelBuffer?
            CVPixelBufferPoolCreatePixelBuffer(nil, pool, &made)
            guard let buffer = made else { return false }
            CVPixelBufferLockBaseAddress(buffer, [])
            if let ctx = SpinArt.context(w, h, data: CVPixelBufferGetBaseAddress(buffer),
                                         bytesPerRow: CVPixelBufferGetBytesPerRow(buffer)) {
                draw(ctx, w, h, angle: 2 * .pi * CGFloat(turns) * CGFloat(i) / CGFloat(frames))
            }
            CVPixelBufferUnlockBaseAddress(buffer, [])
            guard adaptor.append(buffer, withPresentationTime: CMTime(value: CMTimeValue(i), timescale: fps)) else { return false }
        }
        input.markAsFinished()
        let finished = DispatchSemaphore(value: 0)
        writer.finishWriting { finished.signal() }
        finished.wait()
        guard writer.status == .completed else { return false }
        try? FileManager.default.removeItem(at: url)
        return (try? FileManager.default.moveItem(at: temp, to: url)) != nil
    }

    /// The ground, then the disc turned clockwise by `angle`, with its shadow.
    private func draw(_ ctx: CGContext, _ w: Int, _ h: Int, angle: CGFloat) {
        let width = CGFloat(w)
        let height = CGFloat(h)
        if let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: [top, bottom] as CFArray, locations: [0, 1]) {
            // A bitmap context's origin is bottom-left: the top colour starts at y = height.
            ctx.drawLinearGradient(gradient, start: CGPoint(x: 0, y: height), end: .zero, options: [])
        }
        guard let disc = disc else { return }
        let size = min(width, height) * 0.86
        ctx.saveGState()
        ctx.setShadow(offset: CGSize(width: 0, height: -size * 0.017), blur: size * 0.045,
                      color: UIColor(white: 0, alpha: 0.45).cgColor)
        ctx.translateBy(x: width / 2, y: height / 2)
        ctx.rotate(by: -angle)
        ctx.draw(disc, in: CGRect(x: -size / 2, y: -size / 2, width: size, height: size))
        ctx.restoreGState()
    }

    /// Even pixel sizes (H.264 needs them), and no bigger than 1600 on the long
    /// side — the same aspect ratio is all the system asks for.
    private static func pixels(_ size: CGSize) -> (Int, Int) {
        var w = max(64, size.width)
        var h = max(64, size.height)
        let longest = max(w, h)
        if longest > 1600 { w = w * 1600 / longest; h = h * 1600 / longest }
        return (Int(w) & ~1, Int(h) & ~1)
    }

    private static func context(_ w: Int, _ h: Int, data: UnsafeMutableRawPointer?, bytesPerRow: Int) -> CGContext? {
        CGContext(data: data, width: w, height: h, bitsPerComponent: 8, bytesPerRow: bytesPerRow,
                  space: CGColorSpaceCreateDeviceRGB(),
                  bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
    }

    private static func color(_ hex: String) -> CGColor {
        var value: UInt64 = 0
        Scanner(string: hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))).scanHexInt64(&value)
        return UIColor(red: CGFloat((value >> 16) & 0xff) / 255, green: CGFloat((value >> 8) & 0xff) / 255,
                       blue: CGFloat(value & 0xff) / 255, alpha: 1).cgColor
    }
}

/// Every lock-screen button that reaches the app's OWN command centre, with the
/// time, in `Library/Caches/commands.log` — read off the phone with `devicectl
/// device copy from … --domain-type appDataContainer`. Added 2026-09-28 because
/// with Extra quiet on, next/previous on the lock screen did nothing and the
/// page's saved log showed no command at all: this says whether iOS delivered
/// the press to the app, whatever became of it in the page.
enum CommandLog {
    // Caches, NOT Documents: Documents is the music folder shown in Files.
    private static let url = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("commands.log")

    /// The last `bytes` of the log, starting at a whole line. Empty if there is none.
    static func tail(bytes: Int) -> String {
        guard let data = try? Data(contentsOf: url) else { return "" }
        let slice = data.count > bytes ? data.suffix(bytes) : data
        var text = String(decoding: slice, as: UTF8.self)
        if data.count > bytes, let newline = text.firstIndex(of: "\n") {
            text = String(text[text.index(after: newline)...])
        }
        return text
    }

    static func note(_ line: String) {
        // Kept under half a megabyte: the keeper now writes a line every 30 s.
        if let size = (try? FileManager.default.attributesOfItem(atPath: url.path))?[.size] as? Int, size > 512_000 {
            try? FileManager.default.removeItem(at: url)
        }
        let stamp = ISO8601DateFormatter().string(from: Date())
        guard let data = "\(stamp) \(line)\n".data(using: .utf8) else { return }
        if let handle = try? FileHandle(forWritingTo: url) {
            handle.seekToEndOfFile()
            handle.write(data)
            try? handle.close()
        } else {
            try? data.write(to: url)
        }
    }
}

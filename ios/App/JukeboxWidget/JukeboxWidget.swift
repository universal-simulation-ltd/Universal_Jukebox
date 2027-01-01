import WidgetKit
import SwiftUI
import Security
import AppIntents

// "Resume listening" on the Home Screen and the Lock Screen: the last song
// Jukebox played, on the record and machine that played it, and one tap to
// carry on from the same second.
//
// The app writes what to show (`ios/App/App/WidgetShare.swift`, from
// `NowPlayingPlugin.show`) into a shared keychain item; this only reads it. A tap opens
// `unisim-jukebox://widget/resume`, which `SceneDelegate` hands to the page as
// the Siri "play" action (`src/lib/shortcuts.ts` → `playMusic`): carry on with
// what is loaded, else the saved session — the same thing the in-app
// "Resume listening" card does.
//
// WHILE A SONG PLAYS it says "Now playing" instead, with the song's progress
// bar running on its own (James, 2026-11-02: "when playing could it show
// that?"), and a tap on the widget just opens the app. The app reports play/pause, length
// and position (`WidgetShare.playback`); the timeline turns back into
// "Resume listening" a few seconds after the song should have ended, so a
// closed app can't leave the widget saying "Now playing" for ever.
//
// THE TONEARM (James, 2026-12-04: "could the disc spin on the widget when
// playing?"). It can't: WidgetKit draws a still picture and has no looping
// animation, and a timeline turning the disc a step at a time is rationed by
// iOS to a few reloads an hour. So the record shows that it's playing the
// way a real one does: the arm is down on it while a song plays and parked
// off it when it stops. Only on a record (LP or jukebox single), never the
// CD or the tape machines (`LockArt.tonearm` → `WidgetShare.save`).
//
// PLAY, PAUSE AND SKIP BUTTONS (James, 2027-01-01), on the two Home Screen
// sizes. They are App Intents (`ios/App/Shared/WidgetTransport.swift`) that
// iOS runs in the APP, not here; the app does what the lock screen's buttons
// do (`WidgetShare.control`) and the widget is redrawn after. Playing: pause,
// and next (a podcast: 30 seconds on, as on its lock screen). Not playing:
// play, which carries on without opening the app. Anywhere else on the widget
// a tap is as before. When the app says Play needs it open (`needsApp`: a
// podcast after the app was closed, say), there is no button and the tap that
// opens the app carries on, as it always did. The Lock Screen sizes are too
// small for buttons and are unchanged.
//
// ⚠️ NO NETWORK, NO LIBRARY ACCESS. Everything here comes from that item;
// the widget never reads the music folder or asks anything of anyone.

private enum ResumeStore {
    // ⚠️ Shared with `WidgetShare.swift` in the app (a keychain item, not an
    // App Group — see the note there). Change one, change both.
    static let accessGroup = "ZH9C5TS86A.uk.co.unisim.jukebox.widget"
    static let service = "uk.co.unisim.jukebox.widget"
    static let account = "resume"
    static let playbackAccount = "playback"

    private static func read(_ itemAccount: String) -> [String: Any]? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: itemAccount,
            kSecAttrAccessGroup as String: accessGroup,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var result: AnyObject?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data else { return nil }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    /// Where the song is, if one is playing: from when position 0 would have
    /// been, to its end (nil when the app didn't know the length).
    static func playing() -> Playing? {
        guard let item = read(playbackAccount), item["playing"] as? Bool == true,
              let start = item["start"] as? Double else { return nil }
        let length = item["duration"] as? Double ?? 0
        let from = Date(timeIntervalSince1970: start)
        return Playing(start: from, end: length > 0 ? from.addingTimeInterval(length) : nil)
    }

    /// Play can't be done from a button: the app has to be opened for it
    /// (`WidgetShare.needsApp`).
    static func needsApp() -> Bool {
        read(playbackAccount)?["needsApp"] as? Bool == true
    }

    static func load() -> ResumeEntry {
        guard let saved = read(account), let title = saved["title"] as? String, !title.isEmpty else {
            return ResumeEntry(date: Date(), song: nil)
        }
        let sleeve = (saved["sleeve"] as? String)
            .flatMap { Data(base64Encoded: $0) }
            .flatMap { UIImage(data: $0) }
        return ResumeEntry(date: Date(), song: Song(
            title: title,
            artist: saved["artist"] as? String ?? "",
            album: saved["album"] as? String ?? "",
            sleeve: sleeve,
            tonearm: saved["tonearm"] as? Bool ?? false,
            podcast: saved["kind"] as? String == "podcast"))
    }
}

struct Song {
    let title: String
    let artist: String
    let album: String
    let sleeve: UIImage?
    /// The picture is a record, so the widget draws the arm on it.
    var tonearm = false
    /// A podcast episode (`artist` is its show): "Resume listening" carries on with it.
    var podcast = false
}

struct Playing {
    let start: Date
    let end: Date?
}

struct ResumeEntry: TimelineEntry {
    let date: Date
    /// nil until the app has played something.
    let song: Song?
    /// Set while the song is playing.
    var playing: Playing? = nil
    /// Not playing, and no Play button: the tap that opens the app carries on.
    var needsApp = false

    /// The Home Screen sizes' Play button is on offer.
    var playButton: Bool { song != nil && playing == nil && !needsApp }

    /// Playing: just open the app. Otherwise carry on from where it stopped.
    var link: URL {
        if song == nil || playing != nil { return URL(string: "unisim-jukebox://widget/open")! }
        return URL(string: song?.podcast == true ? "unisim-jukebox://widget/resume-podcast" : "unisim-jukebox://widget/resume")!
    }
}

struct ResumeProvider: TimelineProvider {
    /// The gallery and a first draw: a song from the app's own made-up example
    /// library (`src/lib/exampleLibrary.ts`), never a real artist's.
    private var sample: ResumeEntry {
        ResumeEntry(date: Date(), song: Song(title: "Counterweight", artist: "The Tone Arms", album: "Sides A and B", sleeve: nil))
    }

    func placeholder(in context: Context) -> ResumeEntry { sample }

    func getSnapshot(in context: Context, completion: @escaping (ResumeEntry) -> Void) {
        let entry = Self.entries().first ?? ResumeStore.load()
        completion(context.isPreview && entry.song == nil ? sample : entry)
    }

    /// Changes when the app says so (`reloadAllTimelines` on a new song, play,
    /// pause or seek), and by itself once a playing song should have ended.
    func getTimeline(in context: Context, completion: @escaping (Timeline<ResumeEntry>) -> Void) {
        completion(Timeline(entries: Self.entries(), policy: .never))
    }

    static func entries(now: Date = Date()) -> [ResumeEntry] {
        var resting = ResumeStore.load()
        resting.needsApp = ResumeStore.needsApp()
        guard resting.song != nil, let playing = ResumeStore.playing() else { return [resting] }
        // Unknown length: give it ten minutes, then stop claiming.
        let over = (playing.end ?? now.addingTimeInterval(600)).addingTimeInterval(5)
        guard over > now else { return [resting] }
        var live = resting
        live.playing = playing
        return [
            ResumeEntry(date: now, song: live.song, playing: playing),
            ResumeEntry(date: over, song: resting.song, needsApp: resting.needsApp),
        ]
    }
}

// MARK: - Look

/// Jukebox's own colours: Tailwind orange-400 / orange-700 on slate.
private enum Palette {
    static let orange = Color(red: 0xfb / 255, green: 0x92 / 255, blue: 0x3c / 255)
    static let orangeDeep = Color(red: 0xc2 / 255, green: 0x41 / 255, blue: 0x0c / 255)

    static func ground(_ scheme: ColorScheme) -> LinearGradient {
        let colours: [Color] = scheme == .dark
            ? [Color(red: 0x1e / 255, green: 0x29 / 255, blue: 0x3b / 255), Color(red: 0x02 / 255, green: 0x06 / 255, blue: 0x17 / 255)]
            : [Color(red: 0xff / 255, green: 0xf7 / 255, blue: 0xed / 255), Color(red: 0xfe / 255, green: 0xd7 / 255, blue: 0xaa / 255)]
        return LinearGradient(colors: colours, startPoint: .top, endPoint: .bottom)
    }

    static func accent(_ scheme: ColorScheme) -> Color { scheme == .dark ? orange : orangeDeep }
}

/// The record on its machine, or a disc drawn here before the app has made one.
private struct Sleeve: View {
    let song: Song?
    var playing = false

    var body: some View {
        if let image = song?.sleeve {
            Image(uiImage: image)
                .resizable()
                .aspectRatio(contentMode: .fill)
                .overlay {
                    if song?.tonearm == true { Tonearm(down: playing) }
                }
        } else {
            ZStack {
                Circle().fill(Color.black)
                Circle().stroke(Color.white.opacity(0.08), lineWidth: 1).padding(6)
                Circle().stroke(Color.white.opacity(0.08), lineWidth: 1).padding(14)
                Circle().fill(Palette.orange).frame(width: 22, height: 22)
                Circle().fill(Color.black).frame(width: 4, height: 4)
            }
            .padding(10)
        }
    }
}

/// A record player's arm, pivoting in the top-right corner of the picture.
/// `lockArt.ts` draws the record at 86% of the square, centred, so the corner is
/// clear of it: parked, the arm hangs just off the record's right edge; down,
/// it swings 20° onto the grooves, outside the label.
private struct Tonearm: View {
    let down: Bool

    var body: some View {
        GeometryReader { g in
            let s = min(g.size.width, g.size.height)
            let pivot = CGPoint(x: g.size.width - s * 0.08, y: s * 0.08)
            let length = s * 0.6
            let anchor = UnitPoint(x: pivot.x / g.size.width, y: pivot.y / g.size.height)
            ZStack {
                Path { p in
                    p.move(to: pivot)
                    p.addLine(to: CGPoint(x: pivot.x, y: pivot.y + length))
                }
                .stroke(Color(white: 0.86), style: StrokeStyle(lineWidth: max(1.5, s * 0.03), lineCap: .round))
                RoundedRectangle(cornerRadius: s * 0.012, style: .continuous)
                    .fill(Color(white: 0.92))
                    .frame(width: s * 0.06, height: s * 0.1)
                    .position(x: pivot.x, y: pivot.y + length + s * 0.03)
            }
            .rotationEffect(.degrees(down ? 20 : -3), anchor: anchor)
            .shadow(color: .black.opacity(0.45), radius: s * 0.015, x: 0, y: s * 0.01)
            Circle()
                .fill(Color(white: 0.7))
                .overlay(Circle().fill(Color(white: 0.92)).padding(s * 0.025))
                .frame(width: s * 0.11, height: s * 0.11)
                .position(pivot)
                .shadow(color: .black.opacity(0.45), radius: s * 0.015, x: 0, y: s * 0.01)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

private struct ResumeLabel: View {
    let scheme: ColorScheme
    var playing = false

    var body: some View {
        Label {
            (playing ? Text("Now playing") : Text("Resume listening")).textCase(.uppercase)
        } icon: {
            Image(systemName: playing ? "waveform" : "play.fill")
        }
        .font(.caption2.weight(.bold))
        .foregroundColor(Palette.accent(scheme))
        .lineLimit(1)
        .minimumScaleFactor(0.7)
        .widgetAccentable()
    }
}

/// The song's progress, moving on its own between reloads.
private struct ProgressBar: View {
    let playing: Playing
    let tint: Color
    var remaining = false

    var body: some View {
        if let end = playing.end, end > playing.start {
            HStack(spacing: 6) {
                ProgressView(timerInterval: playing.start...end, countsDown: false) {
                    EmptyView()
                } currentValueLabel: {
                    EmptyView()
                }
                .progressViewStyle(.linear)
                .tint(tint)
                .widgetAccentable()
                if remaining {
                    Text(timerInterval: playing.start...end, countsDown: true)
                        .font(.caption2.monospacedDigit())
                        .foregroundColor(.secondary)
                        .multilineTextAlignment(.trailing)
                        .frame(width: 40, alignment: .trailing)
                }
            }
        }
    }
}

/// One of the widget's buttons: play, pause, or next (a podcast: 30 s on).
/// The intent runs in the app (`Shared/WidgetTransport.swift`).
private struct TransportButton<I: AppIntent>: View {
    let intent: I
    let symbol: String
    let name: LocalizedStringKey
    let size: CGFloat
    let tint: Color

    var body: some View {
        Button(intent: intent) {
            Image(systemName: symbol)
                .resizable()
                .aspectRatio(contentMode: .fit)
                .frame(width: size, height: size)
                .foregroundColor(tint)
                .widgetAccentable()
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(name))
    }
}

/// Pause and next while a song plays; play when it doesn't.
private struct Transport: View {
    let entry: ResumeEntry
    let tint: Color
    var size: CGFloat = 28

    var body: some View {
        if entry.playing != nil {
            TransportButton(intent: WidgetPauseIntent(), symbol: "pause.circle.fill", name: "Pause", size: size, tint: tint)
            if entry.song?.podcast == true {
                TransportButton(intent: WidgetNextIntent(), symbol: "goforward.30", name: "Skip forward 30 seconds", size: size, tint: tint)
            } else {
                TransportButton(intent: WidgetNextIntent(), symbol: "forward.end.circle.fill", name: "Next song", size: size, tint: tint)
            }
        } else if entry.playButton {
            TransportButton(intent: WidgetPlayIntent(), symbol: "play.circle.fill", name: "Play", size: size, tint: tint)
        }
    }
}

private struct EmptyMessage: View {
    var body: some View {
        Text("Play something and it waits here.")
            .font(.footnote)
            .foregroundColor(.secondary)
    }
}

struct SmallView: View {
    let entry: ResumeEntry
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .top, spacing: 0) {
                Sleeve(song: entry.song, playing: entry.playing != nil)
                    .frame(width: 64, height: 64)
                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                Spacer(minLength: 0)
                VStack(spacing: 8) {
                    Transport(entry: entry, tint: Palette.accent(scheme))
                }
            }
            Spacer(minLength: 0)
            ResumeLabel(scheme: scheme, playing: entry.playing != nil)
            if let song = entry.song {
                Text(song.title).font(.subheadline.weight(.semibold)).lineLimit(entry.playing == nil ? 2 : 1)
                if !song.artist.isEmpty {
                    Text(song.artist).font(.caption).foregroundColor(.secondary).lineLimit(1)
                }
                if let playing = entry.playing {
                    ProgressBar(playing: playing, tint: Palette.accent(scheme)).padding(.top, 2)
                }
            } else {
                EmptyMessage()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
}

struct MediumView: View {
    let entry: ResumeEntry
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        HStack(spacing: 14) {
            Sleeve(song: entry.song, playing: entry.playing != nil)
                .aspectRatio(1, contentMode: .fit)
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            VStack(alignment: .leading, spacing: 4) {
                ResumeLabel(scheme: scheme, playing: entry.playing != nil)
                if let song = entry.song {
                    Text(song.title).font(.headline).lineLimit(entry.playing == nil ? 2 : 1)
                    if !song.artist.isEmpty {
                        Text(song.artist).font(.subheadline).foregroundColor(.secondary).lineLimit(1)
                    }
                    // Playing: the line gives its room to the buttons.
                    if !song.album.isEmpty && entry.playing == nil {
                        Text(song.album).font(.caption).foregroundColor(.secondary).lineLimit(1)
                    }
                } else {
                    Text(verbatim: "Universal Jukebox").font(.headline)
                    EmptyMessage()
                }
                Spacer(minLength: 0)
                if let playing = entry.playing {
                    HStack(spacing: 12) {
                        Transport(entry: entry, tint: Palette.accent(scheme), size: 30)
                    }
                    ProgressBar(playing: playing, tint: Palette.accent(scheme), remaining: true)
                } else if entry.playButton {
                    Transport(entry: entry, tint: Palette.accent(scheme), size: 34)
                } else {
                    // No button: the whole widget opens the app (`ResumeEntry.link`).
                    Image(systemName: "play.circle.fill")
                        .font(.title)
                        .foregroundColor(Palette.accent(scheme))
                        .widgetAccentable()
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// Lock Screen, beside the clock: what to resume, in two lines.
struct RectangularView: View {
    let entry: ResumeEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Label {
                entry.playing == nil ? Text("Resume listening") : Text("Now playing")
            } icon: {
                Image(systemName: entry.playing == nil ? "play.fill" : "waveform")
            }
            .font(.caption2.weight(.bold))
            .widgetAccentable()
            if let song = entry.song {
                Text(song.title).font(.headline).lineLimit(1)
                if let playing = entry.playing, playing.end != nil {
                    ProgressBar(playing: playing, tint: .primary).padding(.top, 3)
                } else if !song.artist.isEmpty {
                    Text(song.artist).font(.caption).lineLimit(1)
                }
            } else {
                Text(verbatim: "Universal Jukebox").font(.headline).lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Lock Screen, a round button: a record with ▶ on its label, or a waveform
/// while a song plays. (No progress ring: a circular timer ProgressView's size
/// in this family wasn't something we could check off a device.)
struct CircularView: View {
    let entry: ResumeEntry

    var body: some View {
        ZStack {
            AccessoryWidgetBackground()
            Circle().stroke(lineWidth: 1).opacity(0.35).padding(7)
            Image(systemName: entry.playing == nil ? "play.fill" : "waveform")
                .font(.title3.weight(.bold)).widgetAccentable()
        }
    }
}

/// Lock Screen, the line above the clock.
struct InlineView: View {
    let entry: ResumeEntry

    var body: some View {
        Label {
            if let song = entry.song { Text(song.title) } else { Text("Resume listening") }
        } icon: {
            Image(systemName: entry.playing == nil ? "play.fill" : "waveform")
        }
    }
}

struct ResumeWidgetView: View {
    let entry: ResumeEntry
    @Environment(\.widgetFamily) private var family
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        content
            .widgetURL(entry.link)
            .containerBackground(for: .widget) {
                switch family {
                case .systemSmall, .systemMedium: Palette.ground(scheme)
                default: Color.clear
                }
            }
    }

    @ViewBuilder private var content: some View {
        switch family {
        case .systemMedium: MediumView(entry: entry)
        case .accessoryRectangular: RectangularView(entry: entry)
        case .accessoryCircular: CircularView(entry: entry)
        case .accessoryInline: InlineView(entry: entry)
        default: SmallView(entry: entry)
        }
    }
}

struct ResumeWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "uk.co.unisim.jukebox.resume", provider: ResumeProvider()) { entry in
            ResumeWidgetView(entry: entry)
        }
        .configurationDisplayName("Resume listening")
        .description("The last song you played, ready to carry on from the same second.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryCircular, .accessoryInline])
    }
}

@main
struct JukeboxWidgets: WidgetBundle {
    var body: some Widget {
        ResumeWidget()
    }
}

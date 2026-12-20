import UIKit
import Capacitor
import BackgroundTasks
import UserNotifications

/// The Hits shelf's lookups, carried on by the app itself while it is in the
/// background (James, 2026-12-19: "is there a way to get the hits lookup to
/// continue in the background when app is minimised?"): plays, a batch of
/// fifty songs at a time, and then ratings and awards, a song at a time ("can
/// you make that counting continue on minimise too", the same day).
///
/// ⚠️ WHY HERE. The lookup is the page's (`src/stores/hitsStore.ts`), and the
/// page's JavaScript stops within a second of the app leaving the screen,
/// music playing or not (probe 3, `JukeboxEngine.swift`). Native code goes on
/// while the native player keeps the app running. So on iPhone the page hands
/// this the plays pass, batch by batch, and reads what came back.
///
/// ⚠️ THIN ON PURPOSE. The page builds every request (`playsGroups`,
/// `playsRows`, `deepRequests` in `src/lib/hits.ts`) and reads every answer
/// (`playsRecords`, `deepRecord`), so the web, Android and here give the same
/// records. Plays: this POSTs the two requests ListenBrainz needs per batch,
/// taking the MBIDs out of the first answer for the second. Ratings and
/// awards: it GETs the page's MusicBrainz and Wikipedia URLs, then asks
/// Wikidata about the results that might be the song (`mightBe`: the page's
/// `pickSong` decides later, from what is kept) and keeps only their awards
/// (P166). Nothing is sent but the songs' artists and titles and the IDs the
/// services gave back; no cookies, no cache, no referrer (`request()`'s
/// rules), and a User-Agent naming the app, as MusicBrainz and Wikimedia ask.
///
/// How long it goes on:
///   • Music playing: as long as the app runs, so the whole pass.
///   • No music: the ~30 s iOS gives any app that asks (`beginBackgroundTask`),
///     then it stops with the queue kept, and asks iOS for a background
///     processing window (`BGProcessingTask`: when iOS chooses, usually overnight
///     on charge with a network) to finish it.
///   • Back on screen: the page drains what came back (`drain` / `ack`) and
///     carries on in the foreground as before.
///
/// Files (Application Support/hits, kept through a kill, readable while the
/// phone is locked): `queue.json`, the batches as handed over, and
/// `position.json`, how far through them (thousands of songs for ratings and
/// awards: the queue isn't rewritten after each); `done-<n>.json`, one per
/// answered plays batch or several ratings-and-awards songs, deleted only once
/// the page has kept it (`ack`), handed over a few at a time (`drain`'s `more`).
///
/// The Hits card (`NotifyPlugin.hits`): while the page is away this owns it
/// (the page never posts it on iPhone), counting up quietly from the page's
/// own words (`notice`), "Paused … Open Jukebox to carry on" when iOS ended
/// its time, and gone when the pass is done or the app is back. A Stop button
/// on it (James, 2026-12-19: "give the user a notification of its progress and
/// to stop if they want") stops the lookup without opening the app and tells
/// the page to pause at its next drain (`userStop`). Only if notifications are
/// already allowed; nothing is asked for here.
@objc(HitsLookupPlugin)
public class HitsLookupPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "HitsLookupPlugin"
    public let jsName = "JukeboxHits"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "run", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "drain", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ack", returnType: CAPPluginReturnPromise),
    ]

    override public func load() {
        HitsLookup.plugin = self
    }

    /// `{ batches: [{ rows, count, … }], notice: { title, progress, paused, done, total } }`.
    /// Replaces the queue and starts if it isn't going.
    @objc func run(_ call: CAPPluginCall) {
        let batches = (call.getArray("batches") as? [[String: Any]]) ?? []
        let notice = call.getObject("notice") ?? [:]
        let run = call.getString("run") ?? ""
        DispatchQueue.main.async {
            HitsLookup.runId = run
            HitsLookup.run(batches: batches, notice: notice)
            call.resolve()
        }
    }

    /// Stop and forget the queue. `discard`: the answers not yet drained go too (Clear).
    @objc func stop(_ call: CAPPluginCall) {
        let discard = call.getBool("discard") ?? false
        DispatchQueue.main.async {
            HitsLookup.stop(discard: discard)
            call.resolve()
        }
    }

    /// The answers not yet kept by the page, oldest first, up to `drainFiles` of
    /// them: `{ results: [{ name, batch, lookups, plays, at } | { name, kind: 'deep', answers }], more }`.
    @objc func drain(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            HitsLookup.flush(tell: false)
            let (results, more) = HitsLookup.results()
            call.resolve(["results": results, "more": more, "going": HitsLookup.running, "queued": HitsLookup.remaining(), "stopped": HitsLookup.takeUserStop()])
        }
    }

    /// The page has kept these (`names` from `drain`): delete them.
    @objc func ack(_ call: CAPPluginCall) {
        let names = (call.getArray("names") as? [String]) ?? []
        DispatchQueue.main.async {
            HitsLookup.forget(names)
            call.resolve()
        }
    }

    /// Every event names the run it belongs to (`startNative`'s ⚠️ in the page).
    fileprivate func tell(_ event: String, _ data: [String: Any] = [:]) {
        var data = data
        data["run"] = HitsLookup.runId
        notifyListeners(event, data: data)
    }
}

/// The lookup itself. Main thread only (URLSession calls back onto it).
enum HitsLookup {
    static let task = "uk.co.unisim.jukebox.hits"
    private static let labs = URL(string: "https://labs.api.listenbrainz.org/acr-lookup/json")!
    private static let popularity = URL(string: "https://api.listenbrainz.org/1/popularity/recording")!
    private static let wikidata = "https://www.wikidata.org/w/api.php?action=wbgetentities&props=claims&format=json&ids="
    /// As `BATCH_TIMEOUT_MS` and `BATCH_GAP_MS` in the page.
    private static let timeout: TimeInterval = 30
    private static let gap: TimeInterval = 1
    /// As `TIMEOUT_MS` and `GAP_MS` (MusicBrainz asks for a second between requests).
    private static let deepTimeout: TimeInterval = 10
    private static let deepGap: TimeInterval = 1.1
    /// Ratings and awards answers go into a file this often on screen (the
    /// page's `PUBLISH_MS`), or every `awayFlush` songs while it sleeps.
    private static let flushEvery: TimeInterval = 4
    private static let awayFlush = 25
    /// Files handed to the page per `drain`, so a long run doesn't cross the bridge at once.
    private static let drainFiles = 20
    private static let agent: String = {
        let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1"
        return "UniversalJukebox/\(version) (https://unisim.co.uk/jukebox-app)"
    }()

    weak static var plugin: HitsLookupPlugin?
    /// The page's name for the current hand-over, echoed in every event.
    static var runId = ""
    private(set) static var running = false
    private static var notice: [String: Any] = [:]
    /// Songs answered since the page last handed over, for the card's count.
    private static var doneSince = 0
    private static var inFlight: URLSessionDataTask?
    private static var background: UIBackgroundTaskIdentifier = .invalid
    private static var processing: BGProcessingTask?
    private static var away = false
    private static var observing = false
    /// Bumped by every start and stop: a wait or an answer from an earlier
    /// run finds it changed and does nothing, so two loops never overlap.
    private static var generation = 0
    /// The queue as handed over, and how far through it (`load()`).
    private static var items: [[String: Any]]?
    private static var position = 0
    /// Ratings-and-awards answers not yet in a file (`flush`).
    private static var pending: [[String: Any]] = []
    private static var lastFlush = Date()
    private static var fileCount = 0

    private static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieAcceptPolicy = .never
        config.httpShouldSetCookies = false
        config.urlCache = nil
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = timeout
        return URLSession(configuration: config, delegate: nil, delegateQueue: .main)
    }()

    // MARK: The page's calls

    static func run(batches: [[String: Any]], notice words: [String: Any]) {
        observe()
        notice = words
        doneSince = 0
        save(queue: batches)
        CommandLog.note("hits: \(batches.count) \((batches.first?["kind"] as? String) == "deep" ? "songs for ratings and awards" : "batches") queued")
        // Already going (the page reloaded, or songs were added): the old
        // batch in flight is dropped, so its answer never removes a batch of
        // the new queue unasked.
        inFlight?.cancel()
        inFlight = nil
        generation += 1
        guard !batches.isEmpty else {
            running = false
            return
        }
        running = true
        next()
    }

    // MARK: Stop, on the card

    static let category = "uk.co.unisim.jukebox.hits"
    static let stopAction = "hits-stop"
    private static let stoppedKey = "hitsStoppedOnCard"

    /// The card's Stop (`NotifyPlugin.didReceive`): stop, keep what was found,
    /// and remember it for the page, which pauses (a kill in between included).
    static func userStop() {
        UserDefaults.standard.set(true, forKey: stoppedKey)
        stop(discard: false)
        CommandLog.note("hits: stopped from the card")
        plugin?.tell("stopped", ["reason": "card"])
    }

    /// Said once to the page (`drain`), then forgotten.
    static func takeUserStop() -> Bool {
        let stopped = UserDefaults.standard.bool(forKey: stoppedKey)
        if stopped { UserDefaults.standard.removeObject(forKey: stoppedKey) }
        return stopped
    }

    static func stop(discard: Bool) {
        running = false
        generation += 1
        inFlight?.cancel()
        inFlight = nil
        save(queue: [])
        if discard {
            pending = []
            forget(resultNames())
        } else {
            flush(tell: false)
        }
        clearCard()
        endBackground()
        finishProcessing(success: true)
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: task)
        CommandLog.note("hits: stopped\(discard ? ", answers discarded" : "")")
    }

    // MARK: The loop

    private static func next() {
        guard running else { return }
        let gen = generation
        guard let batch = current() else {
            running = false
            CommandLog.note("hits: queue done")
            flush(tell: false)
            clearCard()
            plugin?.tell("finished")
            endBackground()
            finishProcessing(success: true)
            return
        }
        if (batch["kind"] as? String) == "deep" { return deep(batch, gen: gen) }
        let rows = batch["rows"] ?? []
        post(labs, body: rows) { outcome in
            guard gen == generation else { return }
            switch outcome {
            case .busy(let wait): retry(after: wait)
            case .failed(let why): halt(why)
            case .refused(let status): skip(status)
            case .ok(let lookups):
                let mbids = found(lookups)
                if mbids.isEmpty { return answered(batch, lookups: lookups, plays: []) }
                post(popularity, body: ["recording_mbids": mbids]) { second in
                    guard gen == generation else { return }
                    switch second {
                    case .busy(let wait): retry(after: wait)
                    case .failed(let why): halt(why)
                    case .refused(let status): skip(status)
                    case .ok(let plays): answered(batch, lookups: lookups, plays: plays)
                    }
                }
            }
        }
    }

    private static func answered(_ batch: [String: Any], lookups: Any, plays: Any) {
        guard running else { return }
        let at = Date().timeIntervalSince1970 * 1000
        keep(["batch": batch, "lookups": lookups, "plays": plays, "at": at])
        advance()
        doneSince += (batch["count"] as? Int) ?? 0
        CommandLog.note("hits: batch kept, \(remaining()) to go\(away ? " (in the background)" : "")")
        plugin?.tell("batch")
        if away { card(paused: false) }
        let gen = generation
        DispatchQueue.main.asyncAfter(deadline: .now() + gap) { if gen == generation { next() } }
    }

    /// ListenBrainz answered this batch with an error: drop it (asked again at
    /// the next launch, as the page's `skipped` is per session) and go on.
    private static func skip(_ status: Int) {
        guard running else { return }
        let wasDeep = (current()?["kind"] as? String) == "deep"
        advance()
        // A song at a time: a line each would fill the log.
        if !wasDeep || remaining() % 100 == 0 { CommandLog.note("hits: \(wasDeep ? "song" : "batch") refused (HTTP \(status)), skipped, \(remaining()) to go") }
        let gen = generation
        DispatchQueue.main.asyncAfter(deadline: .now() + (wasDeep ? deepGap : gap)) { if gen == generation { next() } }
    }

    // MARK: Ratings and awards, one song

    /// The page's `lookUpDeep`, asking only: the rating (whatever goes wrong
    /// there, the song goes on with none), then, if the song is played enough,
    /// the Wikipedia search and the awards of the results that might be it.
    /// Only those two can stop, skip or wait, as in the page.
    private static func deep(_ item: [String: Any], gen: Int) {
        guard let id = item["id"] as? String, let ratingURL = (item["rating"] as? String).flatMap(URL.init(string:)) else {
            return skip(0)
        }
        get(ratingURL) { rated in
            guard gen == generation else { return }
            // Told to slow down: wait and ask again, rather than keep the song
            // with no rating for three months (`lookUpDeep` does the same).
            if case .busy(let wait) = rated { return retry(after: wait) }
            var rating: Any = NSNull()
            if case .ok(let body) = rated { rating = body }
            guard let searchURL = (item["search"] as? String).flatMap(URL.init(string:)) else {
                return answered(id: id, rating: rating, search: NSNull(), entities: NSNull())
            }
            get(searchURL) { searched in
                guard gen == generation else { return }
                switch searched {
                case .busy(let wait): retry(after: wait)
                case .failed(let why): halt(why)
                case .refused(let status): skip(status)
                case .ok(let search):
                    let ids = mightBe(search, song: (item["song"] as? String) ?? "")
                    guard !ids.isEmpty, let url = URL(string: wikidata + ids.joined(separator: "|")) else {
                        return answered(id: id, rating: rating, search: search, entities: NSNull())
                    }
                    get(url) { got in
                        guard gen == generation else { return }
                        switch got {
                        case .busy(let wait): retry(after: wait)
                        case .failed(let why): halt(why)
                        case .refused(let status): skip(status)
                        case .ok(let entities): answered(id: id, rating: rating, search: search, entities: awardsOnly(entities))
                        }
                    }
                }
            }
        }
    }

    private static func answered(id: String, rating: Any, search: Any, entities: Any) {
        guard running else { return }
        pending.append(["id": id, "rating": rating, "search": search, "entities": entities])
        advance()
        doneSince += 1
        if away ? pending.count >= awayFlush : Date().timeIntervalSince(lastFlush) >= flushEvery {
            let unrated = pending.filter { $0["rating"] is NSNull }.count
            flush(tell: true)
            CommandLog.note("hits: ratings and awards kept, \(remaining()) to go\(away ? " (in the background)" : "")\(unrated > 0 ? ", \(unrated) with no rating" : "")")
            if away { card(paused: false) }
        }
        let gen = generation
        DispatchQueue.main.asyncAfter(deadline: .now() + deepGap) { if gen == generation { next() } }
    }

    /// The Wikidata items of the search results that might be the song's
    /// article: not a disambiguation page, and a title that, without its
    /// "(…)", is the song's. ⚠️ Looser than the page's `pickSong` on purpose
    /// (letters and digits only, a leading "the" either side), so the page's
    /// pick is always among them; asking for every result instead costs
    /// 100–300 KB a song (the artist's and album's items come too).
    static func mightBe(_ search: Any, song: String) -> [String] {
        let want = loose(song)
        guard !want.isEmpty else { return [] }
        let pages = (((search as? [String: Any])?["query"] as? [String: Any])?["pages"] as? [[String: Any]]) ?? []
        var out: [String] = []
        for page in pages {
            let props = page["pageprops"] as? [String: Any]
            guard (page["missing"] as? Bool) != true, props?["disambiguation"] == nil,
                  let qid = props?["wikibase_item"] as? String, !qid.isEmpty, !out.contains(qid),
                  let title = page["title"] as? String else { continue }
            let base = loose(title.replacingOccurrences(of: "\\s*\\([^)]*\\)\\s*$", with: "", options: .regularExpression))
            if base == want || "the" + base == want || base == "the" + want { out.append(qid) }
        }
        return out
    }

    /// The page's `normalizeName` (accents off, lower case, "&" as "and"), then
    /// letters and digits only: names it calls equal are equal here, or one
    /// more "the" apart.
    static func loose(_ text: String) -> String {
        let bare = text.decomposedStringWithCompatibilityMapping.unicodeScalars.filter { !(0x300...0x36F).contains($0.value) }
        let lower = String(String.UnicodeScalarView(bare)).lowercased().replacingOccurrences(of: "&", with: "and")
        return String(String.UnicodeScalarView(lower.unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) }))
    }

    /// Each item's awards (P166) only, in the shape `countAwards` reads: the rest of an item is not needed and is large.
    private static func awardsOnly(_ answer: Any) -> Any {
        var kept: [String: Any] = [:]
        for (qid, entity) in ((answer as? [String: Any])?["entities"] as? [String: Any]) ?? [:] {
            let awards = ((entity as? [String: Any])?["claims"] as? [String: Any])?["P166"]
            kept[qid] = ["claims": awards.map { ["P166": $0] } ?? [:]]
        }
        return ["entities": kept]
    }

    /// Put the ratings-and-awards answers so far in a file for the page.
    static func flush(tell: Bool) {
        lastFlush = Date()
        guard !pending.isEmpty else { return }
        keep(["kind": "deep", "answers": pending])
        pending = []
        if tell { plugin?.tell("batch") }
    }

    /// ListenBrainz said wait (429, 503): wait as long as it says, then the same batch again.
    private static func retry(after seconds: TimeInterval) {
        CommandLog.note("hits: asked to wait \(Int(seconds)) s")
        let gen = generation
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { if gen == generation { next() } }
    }

    /// Anything else (offline, a failure, iOS ending the time): stop with the queue kept.
    private static func halt(_ why: String) {
        guard running else { return }
        running = false
        generation += 1
        flush(tell: false)
        CommandLog.note("hits: stopped, \(why), \(remaining()) kept")
        if away {
            card(paused: true)
            schedule()
        }
        plugin?.tell("stopped", ["reason": why])
        endBackground()
        finishProcessing(success: false)
    }

    // MARK: Requests

    private enum Outcome {
        case ok(Any)
        case busy(TimeInterval)
        /// Offline, no answer, iOS cancelled it: stop, queue kept.
        case failed(String)
        /// The service answered with an error: that batch is skipped, as the
        /// page skips it (`skipped`), and the rest go on.
        case refused(Int)
    }

    private static func post(_ url: URL, body: Any, done: @escaping (Outcome) -> Void) {
        guard let data = try? JSONSerialization.data(withJSONObject: body) else { return done(.failed("bad request")) }
        var request = URLRequest(url: url, timeoutInterval: timeout)
        request.httpMethod = "POST"
        request.httpBody = data
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        send(request, done: done)
    }

    private static func get(_ url: URL, done: @escaping (Outcome) -> Void) {
        send(URLRequest(url: url, timeoutInterval: deepTimeout), done: done)
    }

    private static func send(_ request: URLRequest, done: @escaping (Outcome) -> Void) {
        var request = request
        request.setValue(agent, forHTTPHeaderField: "User-Agent")
        let call = session.dataTask(with: request) { data, response, error in
            inFlight = nil
            guard running else { return }
            if let error = error { return done(.failed((error as NSError).code == NSURLErrorCancelled ? "cancelled" : "offline or no answer")) }
            let http = response as? HTTPURLResponse
            let status = http?.statusCode ?? 0
            if status == 429 || status == 503 {
                let said = Double(http?.value(forHTTPHeaderField: "X-RateLimit-Reset-In") ?? http?.value(forHTTPHeaderField: "Retry-After") ?? "") ?? 0
                return done(.busy(said > 0 ? min(said, 600) : 60))
            }
            guard (200..<300).contains(status), let data = data, let json = try? JSONSerialization.jsonObject(with: data) else {
                return done(.refused(status))
            }
            done(.ok(json))
        }
        inFlight = call
        call.resume()
    }

    /// The MBIDs an acr-lookup answer found, each once (`foundMbids` in the page).
    private static func found(_ lookups: Any) -> [String] {
        var seen = Set<String>()
        var out: [String] = []
        for row in (lookups as? [[String: Any]]) ?? [] {
            if let mbid = row["recording_mbid"] as? String, !mbid.isEmpty, seen.insert(mbid).inserted { out.append(mbid) }
        }
        return out
    }

    // MARK: Away from the screen

    private static func observe() {
        guard !observing else { return }
        observing = true
        let centre = NotificationCenter.default
        centre.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in wentAway() }
        centre.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { _ in cameBack() }
    }

    private static func wentAway() {
        away = true
        guard running else { return }
        // Music playing keeps the app running and this never expires; without
        // music it is the ~30 s iOS gives, then the processing window later.
        background = UIApplication.shared.beginBackgroundTask(withName: "Hits lookup") {
            // ⚠️ This can fire with music playing too; the music keeps the app
            // running then, so only the task is given back and the lookup goes on.
            if JukeboxEngine.shared.soundingNow {
                CommandLog.note("hits: background task over, music keeps it going")
                endBackground()
                return
            }
            inFlight?.cancel()
            halt("background time over")
        }
        CommandLog.note("hits: carrying on in the background")
        flush(tell: true)
        card(paused: false)
    }

    private static func cameBack() {
        away = false
        clearCard()
        endBackground()
    }

    private static func endBackground() {
        guard background != .invalid else { return }
        UIApplication.shared.endBackgroundTask(background)
        background = .invalid
    }

    // MARK: The processing window

    /// From `didFinishLaunching`, before it returns (iOS's rule for the handler).
    static func register() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: task, using: nil) { t in
            guard let work = t as? BGProcessingTask else { return t.setTaskCompleted(success: false) }
            DispatchQueue.main.async {
                guard remaining() > 0, !running else { return work.setTaskCompleted(success: true) }
                processing = work
                work.expirationHandler = {
                    DispatchQueue.main.async {
                        inFlight?.cancel()
                        halt("processing window over")
                    }
                }
                CommandLog.note("hits: processing window opened, \(remaining()) to go")
                away = UIApplication.shared.applicationState != .active
                running = true
                generation += 1
                next()
            }
        }
    }

    /// Ask iOS for a window to finish the queue: network, and on charge.
    private static func schedule() {
        guard remaining() > 0 else { return }
        let request = BGProcessingTaskRequest(identifier: task)
        request.requiresNetworkConnectivity = true
        request.requiresExternalPower = true
        try? BGTaskScheduler.shared.submit(request)
        CommandLog.note("hits: processing window asked for")
    }

    private static func finishProcessing(success: Bool) {
        guard let work = processing else { return }
        processing = nil
        if !success { schedule() }
        work.setTaskCompleted(success: success)
    }

    // MARK: The card

    private static func card(paused: Bool) {
        let total = (notice["total"] as? Int) ?? 0
        let done = min(total, ((notice["done"] as? Int) ?? 0) + doneSince)
        guard total > 0, let title = notice["title"] as? String,
              let words = notice[paused ? "paused" : "progress"] as? String else { return }
        let number = NumberFormatter()
        number.numberStyle = .decimal
        let body = words
            .replacingOccurrences(of: "{done}", with: number.string(from: NSNumber(value: done)) ?? "\(done)")
            .replacingOccurrences(of: "{total}", with: number.string(from: NSNumber(value: total)) ?? "\(total)")
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else { return }
            let content = UNMutableNotificationContent()
            content.title = title
            content.body = body
            content.sound = nil
            // Stop, while it is going (no button on "Paused": nothing to stop).
            if !paused, let stop = notice["stop"] as? String, !stop.isEmpty {
                // ⚠️ Replaces every category the app has; Jukebox has no other.
                let action = UNNotificationAction(identifier: stopAction, title: stop, options: [])
                UNUserNotificationCenter.current().setNotificationCategories([
                    UNNotificationCategory(identifier: category, actions: [action], intentIdentifiers: [], options: []),
                ])
                content.categoryIdentifier = category
            }
            // Counting up: into the list without lighting the screen each time.
            if #available(iOS 15.0, *) { content.interruptionLevel = .passive }
            UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: NotifyPlugin.hits, content: content, trigger: nil))
        }
    }

    private static func clearCard() {
        let centre = UNUserNotificationCenter.current()
        centre.removeDeliveredNotifications(withIdentifiers: [NotifyPlugin.hits])
        centre.removePendingNotificationRequests(withIdentifiers: [NotifyPlugin.hits])
    }

    // MARK: Files

    private static var folder: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("hits", isDirectory: true)
        if !FileManager.default.fileExists(atPath: base.path) {
            try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        }
        return base
    }

    private static func write(_ object: Any, to name: String) {
        guard let data = try? JSONSerialization.data(withJSONObject: object) else { return }
        // Locked phone: written and read after the first unlock since boot.
        try? data.write(to: folder.appendingPathComponent(name), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    /// The queue from its files, once (a processing window after a kill starts here).
    private static func load() {
        guard items == nil else { return }
        let read = { (name: String) in (try? Data(contentsOf: folder.appendingPathComponent(name))).flatMap { try? JSONSerialization.jsonObject(with: $0) } }
        items = (read("queue.json") as? [[String: Any]]) ?? []
        position = ((read("position.json") as? [String: Any])?["at"] as? Int) ?? 0
    }

    private static func current() -> [String: Any]? {
        load()
        guard let all = items, position < all.count else { return nil }
        return all[position]
    }

    static func remaining() -> Int {
        load()
        return max(0, (items?.count ?? 0) - position)
    }

    private static func save(queue batches: [[String: Any]]) {
        items = batches
        position = 0
        try? FileManager.default.removeItem(at: folder.appendingPathComponent("position.json"))
        if batches.isEmpty { try? FileManager.default.removeItem(at: folder.appendingPathComponent("queue.json")) }
        else { write(batches, to: "queue.json") }
    }

    /// One item done: only the position is written.
    private static func advance() {
        load()
        position += 1
        if position >= (items?.count ?? 0) { save(queue: []) }
        else { write(["at": position], to: "position.json") }
    }

    private static func keep(_ result: [String: Any]) {
        let n = Int(Date().timeIntervalSince1970 * 1000)
        fileCount += 1
        // Padded by hand: `%d` is 32 bits and turned the time negative.
        let pad = { (v: Int, w: Int) in String(repeating: "0", count: max(0, w - String(v).count)) + String(v) }
        write(result, to: "done-\(pad(n, 15))-\(pad(fileCount % 1_000_000, 6)).json")
    }

    private static func resultNames() -> [String] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
        return names.filter { $0.hasPrefix("done-") && $0.hasSuffix(".json") }.sorted()
    }

    /// The oldest `drainFiles` answers, and whether there are more.
    static func results() -> ([[String: Any]], Bool) {
        let names = resultNames()
        let some = names.prefix(drainFiles).compactMap { name -> [String: Any]? in
            guard let data = try? Data(contentsOf: folder.appendingPathComponent(name)),
                  var result = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
                // Unreadable: gone, so it can't hold the rest up.
                try? FileManager.default.removeItem(at: folder.appendingPathComponent(name))
                return nil
            }
            result["name"] = name
            return result
        }
        return (some, names.count > drainFiles)
    }

    static func forget(_ names: [String]) {
        for name in names where name.hasPrefix("done-") {
            try? FileManager.default.removeItem(at: folder.appendingPathComponent(name))
        }
    }
}

/// The Hits card's Stop while the app has no web view (`AppDelegate`): the
/// centre's delegate from launch until Capacitor's router replaces it. With the
/// router in place, the press reaches `NotifyPlugin.didReceive` instead.
final class HitsCardStop: NSObject, UNUserNotificationCenterDelegate {
    static let shared = HitsCardStop()

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler done: @escaping () -> Void) {
        if response.actionIdentifier == HitsLookup.stopAction {
            DispatchQueue.main.async {
                HitsLookup.userStop()
                done()
            }
            return
        }
        done()
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
        done([.banner, .list])
    }
}

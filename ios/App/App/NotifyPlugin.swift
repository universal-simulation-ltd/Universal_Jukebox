import Foundation
import UserNotifications
import UIKit
import Capacitor
import BackgroundTasks

/// A notification each time a new song starts — one, replaced every time, never
/// a stack (James, 2026-09-13: "replace each notification and don't stack
/// them"). The page decides when; this only shows it. See
/// `src/lib/trackNotify.ts`. With the page away (a locked phone) the engine
/// decides instead and posts the same card through `post`.
///
/// ⚠️ ONE FIXED IDENTIFIER is what stops the stack. A request under the
/// identifier of a notification already delivered takes that notification's
/// place — and alerts again, at the top of the list — instead of adding another.
///
/// ⚠️ NO SOUND, and `.alert` is all that is ever asked for: it arrives while
/// music is playing.
///
/// ⚠️ A SECOND CARD, `tag: "hits"`: the Hits shelf's lookups, paused while the
/// app is away (James, 2026-10-30, `src/stores/hitsStore.ts`). Its own fixed
/// identifier, so it replaces only itself and never the song's card.
///
/// ⚠️ THE BANNER WHILE THE APP IS OPEN needs this plugin to be the bridge's
/// LOCAL-notification handler. With none, iOS files a notification that arrives
/// in the foreground straight into Notification Centre, with no banner.
/// Capacitor's own router is already the notification centre's delegate, so
/// taking its local slot — not the delegate itself — is the way in that leaves
/// push alone.
@objc(NotifyPlugin)
public class NotifyPlugin: CAPPlugin, CAPBridgedPlugin, NotificationHandlerProtocol {
    public let identifier = "NotifyPlugin"
    public let jsName = "JukeboxNotify"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "permission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "request", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise)
    ]

    static let card = "uk.co.unisim.jukebox.now-playing"
    static let hits = "uk.co.unisim.jukebox.hits"

    /// The card a call is about: the song's, unless it names the Hits one.
    private static func cardId(for call: CAPPluginCall) -> String {
        call.getString("tag") == "hits" ? hits : card
    }
    private let centre = UNUserNotificationCenter.current()

    override public func load() {
        bridge?.notificationRouter.localNotificationHandler = self
    }

    @objc func permission(_ call: CAPPluginCall) {
        state { call.resolve(["state": $0]) }
    }

    @objc func request(_ call: CAPPluginCall) {
        centre.requestAuthorization(options: [.alert]) { _, _ in
            self.state { call.resolve(["state": $0]) }
        }
    }

    @objc func show(_ call: CAPPluginCall) {
        let cover = call.getString("image").flatMap { Self.attachment($0) }
        Self.add(id: Self.cardId(for: call), title: call.getString("title") ?? "", body: call.getString("body") ?? "", cover: cover) { error in
            if let error = error {
                call.reject(error.localizedDescription)
            } else {
                call.resolve()
            }
        }
    }

    /// The engine's way in (`JukeboxEngine.announce`): the same card, from a
    /// cover it already holds. Not allowed to post? `add` just fails, quietly.
    static func post(title: String, body: String, image: UIImage?) {
        let cover = image.flatMap { attachment(thumbnail($0)) }
        add(id: card, title: title, body: body, cover: cover) { _ in }
    }

    private static func add(id: String, title: String, body: String, cover: UNNotificationAttachment?, done: @escaping (Error?) -> Void) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = nil
        if let cover = cover { content.attachments = [cover] }
        let request = UNNotificationRequest(identifier: id, content: content, trigger: nil)
        UNUserNotificationCenter.current().add(request, withCompletionHandler: done)
    }

    /// 192 px square, as the page sends (`THUMB` in `trackNotify.ts`), as PNG.
    private static func thumbnail(_ image: UIImage) -> Data? {
        let side: CGFloat = 192
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).pngData { _ in
            image.draw(in: CGRect(x: 0, y: 0, width: side, height: side))
        }
    }

    @objc func clear(_ call: CAPPluginCall) {
        let id = Self.cardId(for: call)
        centre.removeDeliveredNotifications(withIdentifiers: [id])
        centre.removePendingNotificationRequests(withIdentifiers: [id])
        call.resolve()
    }

    public func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions {
        return [.banner, .list]
    }

    public func didReceive(response: UNNotificationResponse) {
        // Stop on the Hits card: the app stays where it is.
        if response.actionIdentifier == HitsLookup.stopAction {
            DispatchQueue.main.async { HitsLookup.userStop() }
            return
        }
        // A tap has already brought the app forward, which is all a song's or
        // Hits' card is for. An alert's opens its results (`PodcastAlerts`).
        if let term = response.notification.request.content.userInfo["alertTerm"] as? String {
            PodcastAlerts.opened(term)
        }
    }

    private func state(_ done: @escaping (String) -> Void) {
        centre.getNotificationSettings { settings in
            switch settings.authorizationStatus {
            case .authorized, .provisional, .ephemeral: done("granted")
            case .denied: done("denied")
            default: done("prompt")
            }
        }
    }

    /// The cover, as a file iOS can attach. `add` moves it into the system's
    /// own store, so nothing is left behind in tmp.
    private static func attachment(_ base64: String) -> UNNotificationAttachment? {
        Data(base64Encoded: base64).flatMap { attachment($0) }
    }

    private static func attachment(_ data: Data?) -> UNNotificationAttachment? {
        guard let data = data else { return nil }
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("now-playing-\(UUID().uuidString).png")
        do {
            try data.write(to: url)
            return try UNNotificationAttachment(identifier: "cover", url: url, options: nil)
        } catch {
            return nil
        }
    }
}


// MARK: - Podcast alerts

/// A word or a name searched across every podcast, and a notification when a
/// new episode mentions it (James, 2026-12-06: "set an alert for that actor so
/// that if he appears in any podcasts, I get notified" — checked by the phone).
/// The page owns the list (`src/lib/podcasts/alerts.ts`) and hands it here; the
/// check is this code's, the same whether the app asked on opening or iOS woke
/// it in the background (`BGAppRefreshTask`, timing iOS's own: a few times a
/// day). New is an Apple id not seen before, published after the alert was set.
enum PodcastAlerts {
    static let task = "uk.co.unisim.jukebox.alerts"
    private static let key = "podcastAlerts"
    private static let wordsKey = "podcastAlertWords"
    private static let countryKey = "podcastAlertCountry"
    private static let openedKey = "podcastAlertOpened"
    static let seenMax = 400
    /// Told when a notification is tapped with the app running (`AlertsPlugin`).
    static var onOpened: ((String) -> Void)?

    struct Alert: Codable {
        var term: String
        var at: Double
        var seen: [String]
    }

    static var alerts: [Alert] {
        get {
            guard let data = UserDefaults.standard.data(forKey: key) else { return [] }
            return (try? JSONDecoder().decode([Alert].self, from: data)) ?? []
        }
        set { UserDefaults.standard.set(try? JSONEncoder().encode(newValue), forKey: key) }
    }

    static func save(_ list: [Alert], words: [String: String], country: String?) {
        alerts = list
        UserDefaults.standard.set(words, forKey: wordsKey)
        UserDefaults.standard.set(country, forKey: countryKey)
        schedule()
    }

    /// From `didFinishLaunching`, before it returns (iOS's rule for the handler).
    static func register() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: task, using: nil) { t in
            guard let refresh = t as? BGAppRefreshTask else { return t.setTaskCompleted(success: false) }
            schedule()
            var finished = false
            refresh.expirationHandler = { if !finished { finished = true; refresh.setTaskCompleted(success: false) } }
            check { _ in
                if !finished { finished = true; refresh.setTaskCompleted(success: true) }
            }
        }
    }

    /// Ask iOS for the next background look, a few hours on. Nothing to watch, nothing asked.
    static func schedule() {
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: task)
        guard !alerts.isEmpty else { return }
        let request = BGAppRefreshTaskRequest(identifier: task)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 3 * 3600)
        try? BGTaskScheduler.shared.submit(request)
    }

    static func opened(_ term: String) {
        if let tell = onOpened { tell(term) } else { UserDefaults.standard.set(term, forKey: openedKey) }
    }

    static func takeOpened() -> String? {
        let term = UserDefaults.standard.string(forKey: openedKey)
        UserDefaults.standard.removeObject(forKey: openedKey)
        return term
    }

    /// Search each alert's words; notify for what is new. `done` gets each term's count of new episodes.
    static func check(done: @escaping ([String: Int]) -> Void) {
        let list = alerts
        guard !list.isEmpty else { return done([:]) }
        let country = UserDefaults.standard.string(forKey: countryKey)
        #if DEBUG
        // Debug builds only: launched with `-JukeboxAlertTest YES`, every match
        // counts as new, so a notification can be seen without waiting for one.
        let testing = UserDefaults.standard.bool(forKey: "JukeboxAlertTest")
        #else
        let testing = false
        #endif
        let group = DispatchGroup()
        let lock = NSLock()
        var updated = list
        var found: [String: Int] = [:]
        for (i, alert) in list.enumerated() {
            guard let url = searchURL(alert.term, country: country) else { continue }
            group.enter()
            var req = URLRequest(url: url, timeoutInterval: 20)
            req.setValue("application/json", forHTTPHeaderField: "Accept")
            URLSession.shared.dataTask(with: req) { data, _, _ in
                defer { group.leave() }
                guard let data = data,
                      let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let results = json["results"] as? [[String: Any]] else { return }
                let iso = ISO8601DateFormatter()
                var seen = Set(alert.seen)
                var fresh: [(title: String, show: String)] = []
                var ids: [String] = []
                for r in results {
                    guard let raw = r["trackId"] else { continue }
                    let id = "\(raw)"
                    ids.append(id)
                    if seen.contains(id) && !testing { continue }
                    seen.insert(id)
                    let date = (r["releaseDate"] as? String).flatMap { iso.date(from: $0) }
                    if testing || (date.map { $0.timeIntervalSince1970 * 1000 > alert.at } ?? false) {
                        fresh.append((r["trackName"] as? String ?? "", r["collectionName"] as? String ?? ""))
                    }
                }
                lock.lock()
                updated[i].seen = Array((alert.seen + ids.filter { !alert.seen.contains($0) }).suffix(seenMax))
                found[alert.term] = fresh.count
                lock.unlock()
                if !fresh.isEmpty { notify(alert.term, fresh) }
            }.resume()
        }
        group.notify(queue: .main) {
            // Merge into what is saved now: the page may have changed the list meanwhile.
            var now = alerts
            for a in updated {
                if let j = now.firstIndex(where: { $0.term.lowercased() == a.term.lowercased() }) {
                    now[j].seen = Array(Array(Set(now[j].seen).union(a.seen)).suffix(seenMax))
                }
            }
            alerts = now
            done(found)
        }
    }

    private static func searchURL(_ term: String, country: String?) -> URL? {
        var c = URLComponents(string: "https://itunes.apple.com/search")
        var q = [
            URLQueryItem(name: "media", value: "podcast"),
            URLQueryItem(name: "entity", value: "podcastEpisode"),
            URLQueryItem(name: "limit", value: "50"),
            URLQueryItem(name: "term", value: term),
        ]
        if let country = country, country.count == 2 { q.append(URLQueryItem(name: "country", value: country)) }
        c?.queryItems = q
        return c?.url
    }

    /// One card per alert, replaced by its next: "New episode: Joe Wilkinson" — "Richard Ayoade · Train-ing It".
    private static func notify(_ term: String, _ fresh: [(title: String, show: String)]) {
        let words = UserDefaults.standard.dictionary(forKey: wordsKey) as? [String: String] ?? [:]
        let content = UNMutableNotificationContent()
        let template = fresh.count == 1 ? (words["one"] ?? "New episode: {term}") : (words["many"] ?? "{count} new episodes: {term}")
        content.title = template.replacingOccurrences(of: "{term}", with: term).replacingOccurrences(of: "{count}", with: "\(fresh.count)")
        let first = fresh[0]
        content.body = [first.title, first.show].filter { !$0.isEmpty }.joined(separator: " · ")
        content.userInfo = ["alertTerm": term]
        let id = "uk.co.unisim.jukebox.alert.\(term.lowercased())"
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: content, trigger: nil))
    }
}

/// The page's way to the alerts (`src/lib/podcasts/alerts.ts`).
@objc(AlertsPlugin)
public class AlertsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AlertsPlugin"
    public let jsName = "JukeboxAlerts"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "check", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeOpened", returnType: CAPPluginReturnPromise)
    ]

    override public func load() {
        PodcastAlerts.onOpened = { [weak self] term in
            self?.notifyListeners("opened", data: ["term": term], retainUntilConsumed: true)
        }
    }

    @objc func set(_ call: CAPPluginCall) {
        let raw = call.getArray("alerts", JSObject.self) ?? []
        let list: [PodcastAlerts.Alert] = raw.compactMap { o in
            guard let term = o["term"] as? String else { return nil }
            let at = (o["at"] as? NSNumber)?.doubleValue ?? Date().timeIntervalSince1970 * 1000
            let seen = (o["seen"] as? [Any])?.compactMap { $0 as? String } ?? []
            return PodcastAlerts.Alert(term: term, at: at, seen: seen)
        }
        let words = call.getObject("words")?.compactMapValues { $0 as? String } ?? [:]
        PodcastAlerts.save(list, words: words, country: call.getString("country"))
        call.resolve()
    }

    @objc func get(_ call: CAPPluginCall) {
        call.resolve(["alerts": PodcastAlerts.alerts.map { ["term": $0.term, "at": $0.at, "seen": $0.seen] as [String: Any] }])
    }

    @objc func check(_ call: CAPPluginCall) {
        PodcastAlerts.check { found in
            call.resolve(["found": found.map { ["term": $0.key, "count": $0.value] as [String: Any] }])
        }
    }

    @objc func takeOpened(_ call: CAPPluginCall) {
        if let term = PodcastAlerts.takeOpened() { call.resolve(["term": term]) } else { call.resolve([:]) }
    }
}

// German (de): the Podcasts tab. Every key in ../en/podcasts.ts.
import type { Draft } from '../en/index.ts'

const podcasts: Draft['podcasts'] = {
  'heading': 'Podcasts',
  'find': 'Sendungen finden',
  'refresh': 'Nach neuen Folgen suchen',
  'refreshing': 'Suche nach neuen Folgen…',
  'pull_refresh': 'Nach unten ziehen, um nach neuen Folgen zu suchen',
  'release_refresh': 'Loslassen, um nach neuen Folgen zu suchen',
  'shows': 'Sendungen',
  'suggested': 'Beliebte Shows zum Ausprobieren', // the row of popular shows on the Podcasts page (Apple's chart)
  'latest_episodes': 'Neueste Folgen', // the row of the newest unplayed episodes at the top of the Podcasts page
  'episode_order': 'Reihenfolge der Folgen', // the row of chips choosing how a show page lists its episodes
  'order_newest': 'Neueste', // chip: newest episode first
  'order_oldest': 'Älteste zuerst', // chip: oldest episode the feed holds first (feeds often carry only their newest few hundred)
  'order_unplayed': 'Ungehört', // chip: only episodes not yet played
  'order_random': 'Zufällig', // chip: episodes in a shuffled order
  'hide_short': 'Kurze ausblenden', // chip: leave out episodes much shorter than the show usually is
  'all_played': 'Alle gehört', // shown when Unplayed is chosen and every episode has been played
  'no_episode_match': 'Keine Folge passt.', // a search inside a show found no episode
  'find_shows': 'Shows', // the switch on the Find page: search for shows
  'find_episodes': 'Folgen', // the switch on the Find page: search episodes of any show
  'find_episodes_heading': 'Folgen finden', // the Find page's heading while searching episodes
  'search_everything': 'Podcasts suchen oder hinzufügen', // the Podcasts page's search box, in its pull-down
  'search_your_shows': 'Deine Sendungen', // search results: shows you follow
  'search_your_episodes': 'Deine Folgen', // search results: episodes of shows you follow
  'search_all_episodes': 'Folgen aus allen Podcasts', // search results: episodes of any show, from Apple
  'search_more_shows': 'Sendungen zum Folgen', // search results: shows you don't follow yet
  'search_nothing': 'Nichts gefunden für „{query}“.', // search results: nothing anywhere
  'episode_search_placeholder': 'Ein Gast, ein Name, ein Thema', // placeholder for the episode search
  'episode_search_label': 'Folgen aller Podcasts durchsuchen', // the episode search box, for screen readers
  'alert_me': 'Benachrichtigen bei „{term}“', // button: get a notification when a new episode mentions these words
  'alert_set': 'Benachrichtigung an für „{term}“', // button state: the alert exists; a tap removes it
  'alerts': 'Benachrichtigungen', // heading over the saved alerts
  'alerts_note': 'Wird mehrmals am Tag geprüft, wenn dein iPhone es zulässt.', // how often alerts are checked
  'alert_new_one': 'Neue Folge: {term}', // notification title, one new episode
  'alert_new_other': '{count} neue Folgen: {term}', // notification title, several new episodes
  'alert_no_permission': 'Mitteilungen für Jukebox sind aus. Schalte sie in der Einstellungen-App ein.', // notifications are refused in iOS Settings
  'alert_removed': 'Benachrichtigung entfernt', // toast after removing an alert, with Undo
  'alert_since': 'Seit {date}', // under an alert: when it was set
  'remove_alert_named': 'Benachrichtigung für {term} entfernen', // swipe action, for screen readers
  'no_episode_results': 'Keine Folgen für „{query}“ gefunden.', // an episode search found nothing
  'shows_order': 'Sortierung der Shows', // the chips choosing how the Podcasts page lists followed shows
  'shows_order_followed': 'Gefolgt', // chip: shows in the order they were followed
  'shows_order_latest': 'Neueste Folge', // chip: show with the newest episode first
  'shows_order_name': 'A–Z', // chip: shows by name
  'about_show': 'Über diesen Podcast',
  'hide_about': 'Infos ausblenden',
  'open_show': '{title} öffnen', // the podcast player's record: opens the show's page
  'play_latest': 'Neueste abspielen',
  'latest_played': 'Neueste gehört',
  'latest_played_aria': 'Neueste Folge, schon gehört. Noch einmal abspielen',
  'play_latest_named': 'Neueste Folge von {title} abspielen',
  'play_random': 'Zufällig abspielen',
  'play_random_aria': 'Eine zufällige ungehörte Folge abspielen',
  'pull_hint': 'Nach unten ziehen für Als Nächstes und Downloads',
  'options': 'Optionen',
  'options_named': 'Optionen für {title}',
  'pin': 'Oben anheften',
  'unpin': 'Lösen',
  'pinned': 'Angeheftet',
  'members_feed': 'Mitglieder-Feed', // a star by a show followed from a paid members' feed, for screen readers
  'hide': 'Ausblenden',
  'hide_suggested': 'Beliebte Shows zum Ausprobieren ausblenden',
  'hide_suggested_hint': 'Die Reihe beliebter Shows aus Apples Charts unter deinen Shows auf der Podcasts-Seite.',
  'suggested_hidden': 'Beliebte Shows ausgeblendet. In „Diese App anpassen“ wieder einblenden.',
  'shows_count_one': '{count} Sendung',
  'shows_count_other': '{count} Sendungen',
  'problems_one': '{count} Sendung konnte nicht geprüft werden',
  'problems_other': '{count} Sendungen konnten nicht geprüft werden',
  'empty': 'Noch keine Sendungen. Finde eine zum Folgen oder bring deine aus einer anderen Podcast-App mit einer OPML-Datei mit.',
  'up_next': 'Als Nächstes',
  'up_next_none': 'Nichts in der Warteschlange',
  'up_next_empty': 'Nichts unter „Als Nächstes“. Wische eine Folge nach links oder nutze ihr ⋯-Menü, um sie hinzuzufügen.',
  'up_next_aria_one': 'Als Nächstes: {count} Folge',
  'up_next_aria_other': 'Als Nächstes: {count} Folgen',
  'now_on': 'Läuft gerade',
  'then': 'Danach',
  'downloads': 'Downloads',
  'downloads_none': 'Nichts geladen',
  'downloads_empty': 'Keine Downloads. Lade eine Folge, um sie ohne Verbindung zu hören.',
  'episodes_one': '{count} Folge',
  'episodes_other': '{count} Folgen',
  'new_count_one': '{count} neue Folge',
  'new_count_other': '{count} neue Folgen',
  'unplayed_count_one': '{count} ungehört',
  'unplayed_count_other': '{count} ungehört',
  'latest': 'Neueste: {date}',
  'follow': 'Folgen',
  'follow_named': '{title} folgen',
  'following': 'Abonniert',
  'follow_feed': 'Diesem Feed folgen',
  'followed': 'Du folgst jetzt {title}.',
  'unfollow': 'Entfolgen',
  'unfollow_named': '{title} entfolgen',
  'unfollowed_one': '{count} Sendung entfolgt',
  'unfollowed_other': '{count} Sendungen entfolgt',
  'mark_all_played': 'Alle als gehört markieren',
  'mark_all_played_named': 'Alle Folgen von {title} als gehört markieren',
  'marked_played': 'Als gehört markiert',
  'select_named': '{title} auswählen',
  'selected_one': '{count} ausgewählt',
  'selected_other': '{count} ausgewählt',
  'show_gone': 'Dieser Sendung folgst du nicht mehr.',
  'unplayed_only': 'Ungehört',
  'no_episodes': 'Dieser Feed hat noch keine Folgen.',
  'more_episodes_hint': 'Nach oben wischen für mehr Folgen',
  'no_unplayed': 'Alle Folgen hier sind gehört.',
  'played': 'Gehört',
  'left': 'noch {time}',
  'resume': 'Fortsetzen',
  'play_next': 'Als Nächstes abspielen',
  'play_last': 'Zuletzt abspielen',
  'play_last_named': '{title} ans Ende von „Als Nächstes“ setzen',
  'added_last': 'Zu „Als Nächstes“ hinzugefügt',
  'remove_from_queue': 'Aus „Als Nächstes“ entfernen',
  'remove_named': '{title} aus „Als Nächstes“ entfernen',
  'removed_one': '{count} Folge aus „Als Nächstes“ entfernt',
  'removed_other': '{count} Folgen aus „Als Nächstes“ entfernt',
  'move_top': 'Als Nächstes',
  'move_top_named': '{title} als Nächstes abspielen',
  'move_up_named': '{title} nach oben',
  'move_down_named': '{title} nach unten',
  'reorder_hint': 'Halte den Griff rechts an einer Folge und ziehe sie, um die Reihenfolge zu ändern.',
  'swipe_queue': 'Danach',
  'swipe_played': 'Gehört',
  'swipe_unplayed': 'Ungehört',
  'mark_played': 'Als gehört markieren',
  'mark_unplayed': 'Als ungehört markieren',
  'episode_options': 'Optionen für {title}',
  'show_notes': 'Shownotes',
  'hide_notes': 'Shownotes ausblenden',
  'chapters': 'Kapitel',
  'hide_chapters': 'Kapitel ausblenden',
  'jump_to': 'Ab {time} abspielen {title}',
  'no_notes': 'Diese Folge hat keine Shownotes.',
  'download': 'Laden',
  'downloaded': 'Geladen',
  'downloading': 'Wird geladen, {percent} %',
  'downloading_unknown': 'Wird geladen…',
  'download_failed': 'Der Download wurde nicht fertig. Versuch es bei besserer Verbindung noch einmal.',
  'delete_download': 'Download löschen',
  'delete_download_named': 'Download von {title} löschen',
  'delete_played_downloads': 'Gehörte Downloads löschen',
  'delete_played_confirm': 'Alle geladenen Folgen löschen, die du gehört hast? Du kannst sie wieder laden.',
  'deleted_downloads_one': '{count} Download gelöscht',
  'deleted_downloads_other': '{count} Downloads gelöscht',
  'search_label': 'Im Podcast-Verzeichnis von Apple suchen oder eine Feed-Adresse einfügen',
  'search_placeholder': 'Name der Sendung oder Feed-Adresse',
  'searching': 'Suche…',
  'search_note': 'Suchen gehen an Apples kostenloses Podcast-Verzeichnis. Folgen und Bilder einer Sendung kommen von ihrem eigenen Server. Sonst wird nichts gesendet.',
  'search_failed': 'Das Podcast-Verzeichnis ist nicht erreichbar. Prüfe die Verbindung und versuch es noch einmal.',
  'no_results': 'Keine Sendungen für „{query}“ gefunden.',
  'problem_offline': 'Dieser Feed ist nicht erreichbar. Prüfe die Verbindung.',
  'problem_blocked': 'Dieser Browser liest diesen Feed nicht. In der Handy-App klappt es.',
  'problem_http': 'Der Server des Feeds hat die Anfrage abgelehnt.',
  'problem_empty': 'Der Feed kam leer zurück.',
  'problem_not_a_feed': 'Diese Adresse ist kein Podcast-Feed.',
  'opml_title': 'Sendungen umziehen',
  'opml_note': 'Du kommst von Overcast, Apple Podcasts oder einer anderen App? Exportiere dort eine OPML-Datei und importiere sie hier. Der Export sichert deine Sendungen für eine andere App.',
  'import_opml': 'OPML importieren',
  'export_opml': 'OPML exportieren',
  'importing': 'Sendungen werden hinzugefügt…',
  'imported_one': '{count} Sendung hinzugefügt.',
  'imported_other': '{count} Sendungen hinzugefügt.',
  'import_failed_one': '{count} konnte nicht gelesen werden.',
  'import_failed_other': '{count} konnten nicht gelesen werden.',
  'not_opml': 'Diese Datei enthält keine Podcast-Feeds.',
  'back15': '15 Sekunden zurück',
  'forward30': '30 Sekunden vor',
  'position': 'Position in der Folge',
  'position_of': '{at} von {length}',
  'speed_aria': 'Wiedergabetempo {speed}. Tippen für das nächste Tempo, halten zum Auswählen.',
  'speed_title': 'Wiedergabetempo',
  'open_player': 'Player öffnen: {title}',
  'close_player': 'Player schließen',
  'nothing_playing': 'Gerade läuft nichts. Wähle eine Folge aus einer deiner Sendungen.',
  'play_failed': 'Diese Folge ließ sich nicht abspielen. Prüfe die Verbindung oder lade sie zuerst.',
  'tune_title': 'Podcasts',
  'tune_note': 'Der Podcasts-Reiter. Deine Downloads bleiben auf diesem Handy.',
  'summary_auto': 'neue Folgen werden geladen',
  'summary_manual': 'Downloads von Hand',
  'speed_setting': 'Wiedergabetempo',
  'speed_setting_hint': 'Wie schnell Folgen abgespielt werden. Der Tempo-Knopf im Player ändert es auch.',
  'auto_download': 'Neue Folgen automatisch laden',
  'auto_download_hint': 'Hat eine Sendung, der du folgst, eine neue Folge, wird sie beim nächsten Prüfen im Podcasts-Reiter geladen. Das kann mobile Daten verbrauchen.',
  'whats_new_title': 'Podcasts',
  'whats_new_body': 'Ein neuer Reiter für Podcasts: Sendungen folgen, dort weiterhören, wo du aufgehört hast, das Tempo ändern, Folgen einreihen und für unterwegs laden.',
  'sync_title': 'Auf allen deinen Geräten',
  'sync_signed_out': 'Melde dich mit deiner Universal ID an, dann folgen dir die Sendungen, denen du folgst, deine Stelle in jeder Folge und „Als Nächstes“ auf deine anderen Handys und Tablets. Downloads bleiben auf dem jeweiligen Gerät.',
  'sync_sign_in': 'Anmelden',
  'sync_signed_in': 'Die Sendungen, denen du folgst, deine Stelle in jeder Folge und „Als Nächstes“ folgen deiner Universal ID auf deine anderen Handys und Tablets. Downloads bleiben auf dem jeweiligen Gerät.',
  'sync_too_many': 'Du folgst zu vielen Sendungen, um alle in deinem Konto zu speichern, daher bleiben sie auf diesem Handy. Deine Stelle in jeder Folge und „Als Nächstes“ folgen dir trotzdem.',
}

export default podcasts

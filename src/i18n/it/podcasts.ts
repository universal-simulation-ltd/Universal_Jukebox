// Italian (it): the Podcasts tab. Every key in ../en/podcasts.ts.
import type { Draft } from '../en/index.ts'

const podcasts: Draft['podcasts'] = {
  'heading': 'Podcast',
  'find': 'Trova programmi',
  'refresh': 'Cerca nuovi episodi',
  'refreshing': 'Ricerca di nuovi episodi…',
  'pull_refresh': 'Trascina in giù per cercare nuovi episodi',
  'release_refresh': 'Rilascia per cercare nuovi episodi',
  'shows': 'Programmi',
  'suggested': 'Programmi popolari da provare', // the row of popular shows on the Podcasts page (Apple's chart)
  'latest_episodes': 'Ultimi episodi', // the row of the newest unplayed episodes at the top of the Podcasts page
  'episode_order': 'Ordine degli episodi', // the row of chips choosing how a show page lists its episodes
  'order_newest': 'Più recenti', // chip: newest episode first
  'order_oldest': 'Prima i più vecchi', // chip: oldest episode the feed holds first (feeds often carry only their newest few hundred)
  'order_unplayed': 'Da ascoltare', // chip: only episodes not yet played
  'order_random': 'Casuale', // chip: episodes in a shuffled order
  'hide_short': 'Nascondi brevi', // chip: leave out episodes much shorter than the show usually is
  'all_played': 'Tutto ascoltato', // shown when Unplayed is chosen and every episode has been played
  'no_episode_match': 'Nessun episodio corrisponde.', // a search inside a show found no episode
  'find_shows': 'Programmi', // the switch on the Find page: search for shows
  'find_episodes': 'Episodi', // the switch on the Find page: search episodes of any show
  'find_episodes_heading': 'Trova episodi', // the Find page's heading while searching episodes
  'search_everything': 'Cerca podcast ed episodi', // the Podcasts page's search box, pulled down twice
  'search_your_shows': 'I tuoi programmi', // search results: shows you follow
  'search_your_episodes': 'I tuoi episodi', // search results: episodes of shows you follow
  'search_all_episodes': 'Episodi da tutti i podcast', // search results: episodes of any show, from Apple
  'search_more_shows': 'Programmi da seguire', // search results: shows you don't follow yet
  'search_nothing': 'Nessun risultato per «{query}».', // search results: nothing anywhere
  'episode_search_placeholder': 'Un ospite, un nome, un argomento', // placeholder for the episode search
  'episode_search_label': 'Cerca episodi di qualsiasi podcast', // the episode search box, for screen readers
  'alert_me': 'Avvisami per “{term}”', // button: get a notification when a new episode mentions these words
  'alert_set': 'Avviso attivo per “{term}”', // button state: the alert exists; a tap removes it
  'alerts': 'Avvisi', // heading over the saved alerts
  'alerts_note': 'Controllato qualche volta al giorno, quando l’iPhone lo consente.', // how often alerts are checked
  'alert_new_one': 'Nuovo episodio: {term}', // notification title, one new episode
  'alert_new_other': '{count} nuovi episodi: {term}', // notification title, several new episodes
  'alert_no_permission': 'Le notifiche di Jukebox sono disattivate. Attivale nell’app Impostazioni.', // notifications are refused in iOS Settings
  'alert_removed': 'Avviso rimosso', // toast after removing an alert, with Undo
  'alert_since': 'Dal {date}', // under an alert: when it was set
  'remove_alert_named': 'Rimuovi l’avviso per {term}', // swipe action, for screen readers
  'no_episode_results': 'Nessun episodio trovato per “{query}”.', // an episode search found nothing
  'shows_order': 'Ordine dei programmi', // the chips choosing how the Podcasts page lists followed shows
  'shows_order_followed': 'Seguiti', // chip: shows in the order they were followed
  'shows_order_latest': 'Ultimo episodio', // chip: show with the newest episode first
  'shows_order_name': 'A–Z', // chip: shows by name
  'about_show': 'Informazioni sul podcast',
  'hide_about': 'Nascondi informazioni',
  'open_show': 'Apri {title}', // the podcast player's record: opens the show's page
  'play_latest': 'Riproduci l’ultimo',
  'latest_played': 'Ultimo ascoltato',
  'latest_played_aria': 'Ultimo episodio, già ascoltato. Riascoltalo',
  'play_latest_named': 'Riproduci l’ultimo episodio di {title}',
  'play_random': 'Riproduci a caso',
  'play_random_aria': 'Riproduci un episodio non ascoltato a caso',
  'pull_hint': 'Trascina giù per A seguire e Download',
  'options': 'Opzioni',
  'options_named': 'Opzioni per {title}',
  'pin': 'Fissa in alto',
  'unpin': 'Sblocca',
  'pinned': 'Fissato',
  'members_feed': 'Feed per i membri', // a star by a show followed from a paid members' feed, for screen readers
  'hide': 'Nascondi',
  'hide_suggested': 'Nascondi programmi popolari da provare',
  'hide_suggested_hint': 'La fila di programmi popolari dalla classifica di Apple, sotto i tuoi programmi nella pagina Podcast.',
  'suggested_hidden': 'Programmi popolari nascosti. Puoi riattivarli in Regola questa app.',
  'shows_count_one': '{count} programma',
  'shows_count_other': '{count} programmi',
  'problems_one': '{count} programma non è stato controllato',
  'problems_other': '{count} programmi non sono stati controllati',
  'empty': 'Ancora nessun programma. Trovane uno da seguire, o porta i tuoi da un’altra app di podcast con un file OPML.',
  'up_next': 'Prossimi',
  'up_next_none': 'Niente in coda',
  'up_next_empty': 'Niente in Prossimi. Scorri un episodio verso sinistra, o usa il suo menu ⋯, per aggiungerlo.',
  'up_next_aria_one': 'Prossimi: {count} episodio',
  'up_next_aria_other': 'Prossimi: {count} episodi',
  'now_on': 'In riproduzione',
  'then': 'Poi',
  'downloads': 'Download',
  'downloads_none': 'Niente scaricato',
  'downloads_empty': 'Nessun download. Scarica un episodio per ascoltarlo senza connessione.',
  'episodes_one': '{count} episodio',
  'episodes_other': '{count} episodi',
  'new_count_one': '{count} nuovo episodio',
  'new_count_other': '{count} nuovi episodi',
  'unplayed_count_one': '{count} da ascoltare',
  'unplayed_count_other': '{count} da ascoltare',
  'latest': 'Ultimo: {date}',
  'follow': 'Segui',
  'follow_named': 'Segui {title}',
  'following': 'Seguito',
  'follow_feed': 'Segui questo feed',
  'followed': 'Ora segui {title}.',
  'unfollow': 'Non seguire più',
  'unfollow_named': 'Non seguire più {title}',
  'unfollowed_one': '{count} programma non più seguito',
  'unfollowed_other': '{count} programmi non più seguiti',
  'mark_all_played': 'Segna tutto come ascoltato',
  'mark_all_played_named': 'Segna tutti gli episodi di {title} come ascoltati',
  'marked_played': 'Segnato come ascoltato',
  'select_named': 'Seleziona {title}',
  'selected_one': '{count} selezionato',
  'selected_other': '{count} selezionati',
  'show_gone': 'Non segui più questo programma.',
  'unplayed_only': 'Da ascoltare',
  'no_episodes': 'Questo feed non ha ancora episodi.',
  'more_episodes_hint': 'Scorri verso l’alto per altri episodi',
  'no_unplayed': 'Hai ascoltato tutti gli episodi qui.',
  'played': 'Ascoltato',
  'left': 'mancano {time}',
  'resume': 'Riprendi',
  'play_next': 'Riproduci dopo',
  'play_last': 'Riproduci per ultimo',
  'play_last_named': 'Aggiungi {title} alla fine di Prossimi',
  'added_last': 'Aggiunto a Prossimi',
  'remove_from_queue': 'Togli da Prossimi',
  'remove_named': 'Togli {title} da Prossimi',
  'removed_one': '{count} episodio tolto da Prossimi',
  'removed_other': '{count} episodi tolti da Prossimi',
  'move_top': 'Riproduci dopo',
  'move_top_named': 'Riproduci {title} dopo',
  'move_up_named': 'Sposta su {title}',
  'move_down_named': 'Sposta giù {title}',
  'reorder_hint': 'Tieni premuta la maniglia a destra di un episodio e trascinalo per cambiare l’ordine.',
  'swipe_queue': 'Prossimi',
  'swipe_played': 'Ascoltato',
  'swipe_unplayed': 'Da ascoltare',
  'mark_played': 'Segna come ascoltato',
  'mark_unplayed': 'Segna come da ascoltare',
  'episode_options': 'Opzioni per {title}',
  'show_notes': 'Note dell’episodio',
  'hide_notes': 'Nascondi note',
  'chapters': 'Capitoli',
  'hide_chapters': 'Nascondi capitoli',
  'jump_to': 'Riproduci da {time} {title}',
  'no_notes': 'Questo episodio non ha note.',
  'download': 'Scarica',
  'downloaded': 'Scaricato',
  'downloading': 'Download in corso, {percent}%',
  'downloading_unknown': 'Download in corso…',
  'download_failed': 'Il download non è finito. Riprova con una connessione migliore.',
  'delete_download': 'Elimina download',
  'delete_download_named': 'Elimina il download di {title}',
  'delete_played_downloads': 'Elimina i download ascoltati',
  'delete_played_confirm': 'Eliminare tutti gli episodi scaricati che hai ascoltato? Puoi scaricarli di nuovo.',
  'deleted_downloads_one': '{count} download eliminato',
  'deleted_downloads_other': '{count} download eliminati',
  'search_label': 'Cerca nella directory dei podcast di Apple, o incolla l’indirizzo di un feed',
  'search_placeholder': 'Nome del programma o indirizzo del feed',
  'searching': 'Ricerca…',
  'search_note': 'Le ricerche vanno alla directory gratuita dei podcast di Apple. Episodi e immagini di un programma arrivano dal suo server. Non viene inviato nient’altro.',
  'search_failed': 'Impossibile raggiungere la directory dei podcast. Controlla la connessione e riprova.',
  'no_results': 'Nessun programma trovato per «{query}».',
  'problem_offline': 'Impossibile raggiungere questo feed. Controlla la connessione.',
  'problem_blocked': 'Questo browser non legge questo feed. Funziona nell’app per telefono.',
  'problem_http': 'Il server del feed ha rifiutato la richiesta.',
  'problem_empty': 'Il feed è arrivato vuoto.',
  'problem_not_a_feed': 'Questo indirizzo non è un feed di podcast.',
  'opml_title': 'Sposta i tuoi programmi',
  'opml_note': 'Arrivi da Overcast, Apple Podcasts o un’altra app? Esporta lì un file OPML e importalo qui. L’esportazione salva i tuoi programmi per un’altra app.',
  'import_opml': 'Importa OPML',
  'export_opml': 'Esporta OPML',
  'importing': 'Aggiunta dei programmi…',
  'imported_one': '{count} programma aggiunto.',
  'imported_other': '{count} programmi aggiunti.',
  'import_failed_one': '{count} non è stato letto.',
  'import_failed_other': '{count} non sono stati letti.',
  'not_opml': 'Questo file non contiene feed di podcast.',
  'back15': 'Indietro di 15 secondi',
  'forward30': 'Avanti di 30 secondi',
  'position': 'Posizione nell’episodio',
  'position_of': '{at} di {length}',
  'speed_aria': 'Velocità di riproduzione {speed}. Tocca per la velocità successiva, tieni premuto per sceglierne una.',
  'speed_title': 'Velocità di riproduzione',
  'open_player': 'Apri il lettore: {title}',
  'close_player': 'Chiudi il lettore',
  'nothing_playing': 'Non c’è niente in riproduzione. Scegli un episodio da uno dei tuoi programmi.',
  'play_failed': 'Impossibile riprodurre questo episodio. Controlla la connessione, o scaricalo prima.',
  'tune_title': 'Podcast',
  'tune_note': 'La scheda Podcast. I tuoi download restano su questo telefono.',
  'summary_auto': 'i nuovi episodi si scaricano',
  'summary_manual': 'download a mano',
  'speed_setting': 'Velocità di riproduzione',
  'speed_setting_hint': 'La velocità degli episodi. Anche il pulsante della velocità nel lettore la cambia.',
  'auto_download': 'Scarica automaticamente i nuovi episodi',
  'auto_download_hint': 'Quando un programma che segui ha un nuovo episodio, si scarica al prossimo controllo della scheda Podcast. Può usare dati mobili.',
  'whats_new_title': 'Podcast',
  'whats_new_body': 'Una nuova scheda per i podcast: segui programmi, riprendi da dove eri rimasto, cambia la velocità, metti episodi in coda e scaricali per ascoltarli offline.',
  'sync_title': 'Su tutti i tuoi dispositivi',
  'sync_signed_out': 'Accedi con il tuo Universal ID e i programmi che segui, il punto in cui sei in ogni episodio e «Prossimi» ti seguono sugli altri telefoni e tablet. I download restano su ciascun dispositivo.',
  'sync_sign_in': 'Accedi',
  'sync_signed_in': 'I programmi che segui, il punto in cui sei in ogni episodio e «Prossimi» seguono il tuo Universal ID sugli altri telefoni e tablet. I download restano su ciascun dispositivo.',
  'sync_too_many': 'Segui troppi programmi per tenerli tutti sul tuo account, quindi restano su questo telefono. Il punto in cui sei in ogni episodio e «Prossimi» ti seguono comunque.',
}

export default podcasts

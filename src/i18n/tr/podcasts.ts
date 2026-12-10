// Turkish (tr): the Podcasts tab. Every key in ../en/podcasts.ts.
import type { Draft } from '../en/index.ts'

const podcasts: Draft['podcasts'] = {
  'heading': 'Podcast’ler',
  'find': 'Program bul',
  'refresh': 'Yeni bölümlere bak',
  'refreshing': 'Yeni bölümlere bakılıyor…',
  'pull_refresh': 'Yeni bölümlere bakmak için aşağı çek',
  'release_refresh': 'Yeni bölümlere bakmak için bırak',
  'shows': 'Programlar',
  'suggested': 'Denemeniz için popüler programlar', // the row of popular shows on the Podcasts page (Apple's chart)
  'latest_episodes': 'En yeni bölümler', // the row of the newest unplayed episodes at the top of the Podcasts page
  'episode_order': 'Bölüm sırası', // the row of chips choosing how a show page lists its episodes
  'order_newest': 'En yeni', // chip: newest episode first
  'order_oldest': 'En eskiden', // chip: oldest episode the feed holds first (feeds often carry only their newest few hundred)
  'order_unplayed': 'Dinlenmemiş', // chip: only episodes not yet played
  'order_random': 'Rastgele', // chip: episodes in a shuffled order
  'hide_short': 'Kısaları gizle', // chip: leave out episodes much shorter than the show usually is
  'all_played': 'Hepsi dinlendi', // shown when Unplayed is chosen and every episode has been played
  'no_episode_match': 'Eşleşen bölüm yok.', // a search inside a show found no episode
  'find_shows': 'Programlar', // the switch on the Find page: search for shows
  'find_episodes': 'Bölümler', // the switch on the Find page: search episodes of any show
  'find_episodes_heading': 'Bölüm bul', // the Find page's heading while searching episodes
  'search_everything': 'Podcast ve bölüm ara', // the Podcasts page's search box, pulled down twice
  'search_your_shows': 'Programların', // search results: shows you follow
  'search_your_episodes': 'Bölümlerin', // search results: episodes of shows you follow
  'search_all_episodes': 'Tüm podcast’lerden bölümler', // search results: episodes of any show, from Apple
  'search_more_shows': 'Takip edilecek programlar', // search results: shows you don't follow yet
  'search_nothing': '“{query}” için sonuç yok.', // search results: nothing anywhere
  'episode_search_placeholder': 'Bir konuk, bir isim, bir konu', // placeholder for the episode search
  'episode_search_label': 'Tüm podcast’lerde bölüm ara', // the episode search box, for screen readers
  'alert_me': '“{term}” için haber ver', // button: get a notification when a new episode mentions these words
  'alert_set': '“{term}” için uyarı açık', // button state: the alert exists; a tap removes it
  'alerts': 'Uyarılar', // heading over the saved alerts
  'alerts_note': 'iPhone izin verdiğinde günde birkaç kez kontrol edilir.', // how often alerts are checked
  'alert_new_one': 'Yeni bölüm: {term}', // notification title, one new episode
  'alert_new_other': '{count} yeni bölüm: {term}', // notification title, several new episodes
  'alert_no_permission': 'Jukebox bildirimleri kapalı. Ayarlar uygulamasından açın.', // notifications are refused in iOS Settings
  'alert_removed': 'Uyarı kaldırıldı', // toast after removing an alert, with Undo
  'alert_since': '{date} tarihinden beri', // under an alert: when it was set
  'remove_alert_named': '{term} uyarısını kaldır', // swipe action, for screen readers
  'no_episode_results': '“{query}” için bölüm bulunamadı.', // an episode search found nothing
  'shows_order': 'Programların sırası', // the chips choosing how the Podcasts page lists followed shows
  'shows_order_followed': 'Takip sırası', // chip: shows in the order they were followed
  'shows_order_latest': 'En yeni bölüm', // chip: show with the newest episode first
  'shows_order_name': 'A–Z', // chip: shows by name
  'about_show': 'Bu podcast hakkında',
  'hide_about': 'Bilgiyi gizle',
  'open_show': '{title} programını aç', // the podcast player's record: opens the show's page
  'play_latest': 'En yeniyi oynat',
  'latest_played': 'En yeni dinlendi',
  'latest_played_aria': 'En yeni bölüm zaten dinlendi. Yeniden oynat',
  'play_latest_named': '{title} programının en yeni bölümünü oynat',
  'play_random': 'Rastgele oynat',
  'play_random_aria': 'Dinlenmemiş rastgele bir bölüm oynat',
  'pull_hint': 'Sıradakiler ve İndirilenler için aşağı çekin',
  'options': 'Seçenekler',
  'options_named': '{title} seçenekleri',
  'pin': 'En üste sabitle',
  'unpin': 'Sabitlemeyi kaldır',
  'pinned': 'Sabitlendi',
  'members_feed': 'Üyelere özel yayın', // a star by a show followed from a paid members' feed, for screen readers
  'hide': 'Gizle',
  'hide_suggested': 'Denemeniz için popüler programları gizle',
  'hide_suggested_hint': 'Podcast’ler sayfasında programlarınızın altındaki, Apple listesinden popüler programlar satırı.',
  'suggested_hidden': 'Popüler programlar gizlendi. Bu uygulamayı ayarla bölümünden geri getirin.',
  'shows_count_one': '{count} program',
  'shows_count_other': '{count} program',
  'problems_one': '{count} program kontrol edilemedi',
  'problems_other': '{count} program kontrol edilemedi',
  'empty': 'Henüz program yok. Takip edecek bir program bul ya da kendi programlarını başka bir podcast uygulamasından OPML dosyasıyla getir.',
  'up_next': 'Sıradakiler',
  'up_next_none': 'Sırada bir şey yok',
  'up_next_empty': 'Sıradakiler boş. Eklemek için bir bölümü sola kaydır ya da ⋯ menüsünü kullan.',
  'up_next_aria_one': 'Sıradakiler: {count} bölüm',
  'up_next_aria_other': 'Sıradakiler: {count} bölüm',
  'now_on': 'Şimdi çalıyor',
  'then': 'Sonra',
  'downloads': 'İndirilenler',
  'downloads_none': 'İndirilen bir şey yok',
  'downloads_empty': 'İndirme yok. Bağlantı olmadan dinlemek için bir bölüm indir.',
  'episodes_one': '{count} bölüm',
  'episodes_other': '{count} bölüm',
  'new_count_one': '{count} yeni bölüm',
  'new_count_other': '{count} yeni bölüm',
  'unplayed_count_one': '{count} dinlenmedi',
  'unplayed_count_other': '{count} dinlenmedi',
  'latest': 'Son: {date}',
  'follow': 'Takip et',
  'follow_named': '{title} programını takip et',
  'following': 'Takip ediliyor',
  'follow_feed': 'Bu akışı takip et',
  'followed': 'Artık {title} programını takip ediyorsun.',
  'unfollow': 'Takibi bırak',
  'unfollow_named': '{title} programının takibini bırak',
  'unfollowed_one': '{count} programın takibi bırakıldı',
  'unfollowed_other': '{count} programın takibi bırakıldı',
  'mark_all_played': 'Hepsini dinlendi olarak işaretle',
  'mark_all_played_named': '{title} programının tüm bölümlerini dinlendi olarak işaretle',
  'marked_played': 'Dinlendi olarak işaretlendi',
  'select_named': '{title} seç',
  'selected_one': '{count} seçildi',
  'selected_other': '{count} seçildi',
  'show_gone': 'Bu programı artık takip etmiyorsun.',
  'unplayed_only': 'Dinlenmeyenler',
  'no_episodes': 'Bu akışta henüz bölüm yok.',
  'more_episodes_hint': 'Daha fazla bölüm için yukarı kaydırın',
  'no_unplayed': 'Buradaki tüm bölümler dinlendi.',
  'played': 'Dinlendi',
  'left': '{time} kaldı',
  'resume': 'Devam et',
  'play_next': 'Sonra çal',
  'play_last': 'En sona ekle',
  'play_last_named': '{title} bölümünü Sıradakiler’in sonuna ekle',
  'added_last': 'Sıradakiler’e eklendi',
  'remove_from_queue': 'Sıradakiler’den çıkar',
  'remove_named': '{title} bölümünü Sıradakiler’den çıkar',
  'removed_one': '{count} bölüm Sıradakiler’den çıkarıldı',
  'removed_other': '{count} bölüm Sıradakiler’den çıkarıldı',
  'move_top': 'Sonra çal',
  'move_top_named': '{title} bölümünü sonra çal',
  'move_up_named': '{title} yukarı taşı',
  'move_down_named': '{title} aşağı taşı',
  'reorder_hint': 'Sırayı değiştirmek için bir bölümün sağındaki tutamağı basılı tut ve sürükle.',
  'swipe_queue': 'Sıraya',
  'swipe_played': 'Dinlendi',
  'swipe_unplayed': 'Dinlenmedi',
  'mark_played': 'Dinlendi olarak işaretle',
  'mark_unplayed': 'Dinlenmedi olarak işaretle',
  'episode_options': '{title} seçenekleri',
  'show_notes': 'Bölüm notları',
  'hide_notes': 'Notları gizle',
  'chapters': 'Bölümler',
  'hide_chapters': 'Bölümleri gizle',
  'jump_to': '{time} anından oynat {title}',
  'no_notes': 'Bu bölümün notu yok.',
  'download': 'İndir',
  'downloaded': 'İndirildi',
  'downloading': 'İndiriliyor, %{percent}',
  'downloading_unknown': 'İndiriliyor…',
  'download_failed': 'İndirme bitmedi. Bağlantı daha iyiyken tekrar dene.',
  'delete_download': 'İndirileni sil',
  'delete_download_named': '{title} indirmesini sil',
  'delete_played_downloads': 'Dinlenen indirmeleri sil',
  'delete_played_confirm': 'Dinlediğin tüm indirilmiş bölümler silinsin mi? Onları yeniden indirebilirsin.',
  'deleted_downloads_one': '{count} indirme silindi',
  'deleted_downloads_other': '{count} indirme silindi',
  'search_label': 'Apple’ın podcast dizininde ara ya da bir akış adresi yapıştır',
  'search_placeholder': 'Program adı ya da akış adresi',
  'searching': 'Aranıyor…',
  'search_note': 'Aramalar Apple’ın ücretsiz podcast dizinine gider. Bir programın bölümleri ve görselleri kendi sunucusundan gelir. Başka hiçbir şey gönderilmez.',
  'search_failed': 'Podcast dizinine ulaşılamadı. Bağlantıyı kontrol edip tekrar dene.',
  'no_results': '“{query}” için program bulunamadı.',
  'problem_offline': 'Bu akışa ulaşılamadı. Bağlantıyı kontrol et.',
  'problem_blocked': 'Bu tarayıcı bu akışı okumuyor. Telefon uygulamasında çalışır.',
  'problem_http': 'Akışın sunucusu isteği reddetti.',
  'problem_empty': 'Akış boş geldi.',
  'problem_not_a_feed': 'Bu adres bir podcast akışı değil.',
  'opml_title': 'Programlarını taşı',
  'opml_note': 'Overcast, Apple Podcasts ya da başka bir uygulamadan mı geliyorsun? Orada bir OPML dosyası dışa aktar ve buraya içe aktar. Dışa aktarma, programlarını başka bir uygulama için kaydeder.',
  'import_opml': 'OPML içe aktar',
  'export_opml': 'OPML dışa aktar',
  'importing': 'Programlar ekleniyor…',
  'imported_one': '{count} program eklendi.',
  'imported_other': '{count} program eklendi.',
  'import_failed_one': '{count} tanesi okunamadı.',
  'import_failed_other': '{count} tanesi okunamadı.',
  'not_opml': 'Bu dosyada podcast akışı yok.',
  'back15': '15 saniye geri',
  'forward30': '30 saniye ileri',
  'position': 'Bölümdeki konum',
  'position_of': '{at} / {length}',
  'speed_aria': 'Çalma hızı {speed}. Sonraki hız için dokun, seçmek için basılı tut.',
  'speed_title': 'Çalma hızı',
  'open_player': 'Oynatıcıyı aç: {title}',
  'close_player': 'Oynatıcıyı kapat',
  'nothing_playing': 'Şu an bir şey çalmıyor. Programlarından birinden bir bölüm seç.',
  'play_failed': 'Bu bölüm çalınamadı. Bağlantıyı kontrol et ya da önce indir.',
  'tune_title': 'Podcast’ler',
  'tune_note': 'Podcast’ler sekmesi. İndirdiklerin bu telefonda kalır.',
  'summary_auto': 'yeni bölümler iner',
  'summary_manual': 'elle indirme',
  'speed_setting': 'Çalma hızı',
  'speed_setting_hint': 'Bölümlerin ne kadar hızlı çalacağı. Oynatıcıdaki hız düğmesi de bunu değiştirir.',
  'auto_download': 'Yeni bölümleri otomatik indir',
  'auto_download_hint': 'Takip ettiğin bir programın yeni bölümü çıktığında, Podcast’ler sekmesi bir sonraki kontrolünde onu indirir. Mobil veri kullanabilir.',
  'whats_new_title': 'Podcast’ler',
  'whats_new_body': 'Podcast’ler için yeni bir sekme: programları takip et, kaldığın yerden devam et, hızı değiştir, bölümleri sıraya koy ve çevrimdışı dinlemek için indir.',
  'sync_title': 'Tüm cihazlarında',
  'sync_signed_out': 'Universal ID’nle giriş yap; takip ettiğin programlar, her bölümde kaldığın yer ve Sıradakiler diğer telefonlarına ve tabletlerine seninle gelsin. İndirilenler her cihazda kalır.',
  'sync_sign_in': 'Giriş yap',
  'sync_signed_in': 'Takip ettiğin programlar, her bölümde kaldığın yer ve Sıradakiler, Universal ID’nle diğer telefonlarına ve tabletlerine gelir. İndirilenler her cihazda kalır.',
  'sync_too_many': 'Hesabında tutulamayacak kadar çok program takip ediyorsun, bu yüzden bu telefonda kalıyorlar. Her bölümde kaldığın yer ve Sıradakiler yine seninle gelir.',
}

export default podcasts

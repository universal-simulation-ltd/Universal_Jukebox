// French (fr): the Podcasts tab. Every key in ../en/podcasts.ts.
import type { Draft } from '../en/index.ts'

const podcasts: Draft['podcasts'] = {
  'heading': 'Podcasts',
  'find': 'Trouver des émissions',
  'refresh': 'Chercher de nouveaux épisodes',
  'refreshing': 'Recherche de nouveaux épisodes…',
  'pull_refresh': 'Tirez vers le bas pour chercher de nouveaux épisodes',
  'release_refresh': 'Relâchez pour chercher de nouveaux épisodes',
  'shows': 'Émissions',
  'suggested': 'Émissions populaires à découvrir', // the row of popular shows on the Podcasts page (Apple's chart)
  'latest_episodes': 'Derniers épisodes', // the row of the newest unplayed episodes at the top of the Podcasts page
  'episode_order': 'Ordre des épisodes', // the row of chips choosing how a show page lists its episodes
  'order_newest': 'Plus récents', // chip: newest episode first
  'order_oldest': 'Plus anciens d’abord', // chip: oldest episode the feed holds first (feeds often carry only their newest few hundred)
  'order_unplayed': 'Non écoutés', // chip: only episodes not yet played
  'order_random': 'Au hasard', // chip: episodes in a shuffled order
  'hide_short': 'Masquer les courts', // chip: leave out episodes much shorter than the show usually is
  'all_played': 'Tout est écouté', // shown when Unplayed is chosen and every episode has been played
  'no_episode_match': 'Aucun épisode ne correspond.', // a search inside a show found no episode
  'find_shows': 'Émissions', // the switch on the Find page: search for shows
  'find_episodes': 'Épisodes', // the switch on the Find page: search episodes of any show
  'find_episodes_heading': 'Trouver des épisodes', // the Find page's heading while searching episodes
  'search_everything': 'Rechercher podcasts et épisodes', // the Podcasts page's search box, pulled down twice
  'search_your_shows': 'Tes émissions', // search results: shows you follow
  'search_your_episodes': 'Tes épisodes', // search results: episodes of shows you follow
  'search_all_episodes': 'Épisodes de tous les podcasts', // search results: episodes of any show, from Apple
  'search_more_shows': 'Émissions à suivre', // search results: shows you don't follow yet
  'search_nothing': 'Aucun résultat pour « {query} ».', // search results: nothing anywhere
  'episode_search_placeholder': 'Un invité, un nom, un sujet', // placeholder for the episode search
  'episode_search_label': 'Chercher des épisodes de tous les podcasts', // the episode search box, for screen readers
  'alert_me': 'M’alerter pour « {term} »', // button: get a notification when a new episode mentions these words
  'alert_set': 'Alerte active pour « {term} »', // button state: the alert exists; a tap removes it
  'alerts': 'Alertes', // heading over the saved alerts
  'alerts_note': 'Vérifié quelques fois par jour, quand votre iPhone le permet.', // how often alerts are checked
  'alert_new_one': 'Nouvel épisode : {term}', // notification title, one new episode
  'alert_new_other': '{count} nouveaux épisodes : {term}', // notification title, several new episodes
  'alert_no_permission': 'Les notifications de Jukebox sont désactivées. Activez-les dans l’app Réglages.', // notifications are refused in iOS Settings
  'alert_removed': 'Alerte supprimée', // toast after removing an alert, with Undo
  'alert_since': 'Depuis le {date}', // under an alert: when it was set
  'remove_alert_named': 'Supprimer l’alerte pour {term}', // swipe action, for screen readers
  'no_episode_results': 'Aucun épisode trouvé pour « {query} ».', // an episode search found nothing
  'shows_order': 'Ordre des émissions', // the chips choosing how the Podcasts page lists followed shows
  'shows_order_followed': 'Suivies', // chip: shows in the order they were followed
  'shows_order_latest': 'Dernier épisode', // chip: show with the newest episode first
  'shows_order_name': 'A–Z', // chip: shows by name
  'about_show': 'À propos de ce podcast',
  'hide_about': 'Masquer la présentation',
  'open_show': 'Ouvrir {title}', // the podcast player's record: opens the show's page
  'play_latest': 'Lire le dernier',
  'latest_played': 'Dernier écouté',
  'latest_played_aria': 'Dernier épisode, déjà écouté. Le réécouter',
  'play_latest_named': 'Lire le dernier épisode de {title}',
  'play_random': 'Lecture aléatoire',
  'play_random_aria': 'Lire un épisode non écouté au hasard',
  'pull_hint': 'Tirez vers le bas pour À suivre et les téléchargements',
  'options': 'Options',
  'options_named': 'Options pour {title}',
  'pin': 'Épingler en haut',
  'unpin': 'Désépingler',
  'pinned': 'Épinglé',
  'members_feed': 'Flux réservé aux membres', // a star by a show followed from a paid members' feed, for screen readers
  'hide': 'Masquer',
  'hide_suggested': 'Masquer les émissions populaires à découvrir',
  'hide_suggested_hint': 'La rangée d’émissions populaires du classement d’Apple, sous vos émissions sur la page Podcasts.',
  'suggested_hidden': 'Émissions populaires masquées. Réaffichez-les dans Régler cette application.',
  'shows_count_one': '{count} émission',
  'shows_count_other': '{count} émissions',
  'problems_one': '{count} émission n’a pas pu être vérifiée',
  'problems_other': '{count} émissions n’ont pas pu être vérifiées',
  'empty': 'Aucune émission pour l’instant. Trouvez-en une à suivre, ou importez les vôtres depuis une autre app de podcasts avec un fichier OPML.',
  'up_next': 'À suivre',
  'up_next_none': 'Rien en attente',
  'up_next_empty': 'Rien dans À suivre. Balayez un épisode vers la gauche, ou utilisez son menu ⋯, pour l’ajouter.',
  'up_next_aria_one': 'À suivre : {count} épisode',
  'up_next_aria_other': 'À suivre : {count} épisodes',
  'now_on': 'En cours',
  'then': 'Ensuite',
  'downloads': 'Téléchargements',
  'downloads_none': 'Rien de téléchargé',
  'downloads_empty': 'Aucun téléchargement. Téléchargez un épisode pour l’écouter sans connexion.',
  'episodes_one': '{count} épisode',
  'episodes_other': '{count} épisodes',
  'new_count_one': '{count} nouvel épisode',
  'new_count_other': '{count} nouveaux épisodes',
  'unplayed_count_one': '{count} non écouté',
  'unplayed_count_other': '{count} non écoutés',
  'latest': 'Dernier : {date}',
  'follow': 'Suivre',
  'follow_named': 'Suivre {title}',
  'following': 'Suivi',
  'follow_feed': 'Suivre ce flux',
  'followed': 'Vous suivez maintenant {title}.',
  'unfollow': 'Ne plus suivre',
  'unfollow_named': 'Ne plus suivre {title}',
  'unfollowed_one': '{count} émission retirée',
  'unfollowed_other': '{count} émissions retirées',
  'mark_all_played': 'Tout marquer comme écouté',
  'mark_all_played_named': 'Marquer tous les épisodes de {title} comme écoutés',
  'marked_played': 'Marqué comme écouté',
  'select_named': 'Sélectionner {title}',
  'selected_one': '{count} sélectionné',
  'selected_other': '{count} sélectionnés',
  'show_gone': 'Vous ne suivez plus cette émission.',
  'unplayed_only': 'Non écoutés',
  'no_episodes': 'Pas encore d’épisode dans ce flux.',
  'more_episodes_hint': 'Balayez vers le haut pour plus d’épisodes',
  'no_unplayed': 'Tous les épisodes ici ont été écoutés.',
  'played': 'Écouté',
  'left': 'encore {time}',
  'resume': 'Reprendre',
  'play_next': 'Lire ensuite',
  'play_last': 'Lire en dernier',
  'play_last_named': 'Ajouter {title} à la fin de À suivre',
  'added_last': 'Ajouté à À suivre',
  'remove_from_queue': 'Retirer de À suivre',
  'remove_named': 'Retirer {title} de À suivre',
  'removed_one': '{count} épisode retiré de À suivre',
  'removed_other': '{count} épisodes retirés de À suivre',
  'move_top': 'Lire ensuite',
  'move_top_named': 'Lire {title} ensuite',
  'move_up_named': 'Monter {title}',
  'move_down_named': 'Descendre {title}',
  'reorder_hint': 'Maintenez la poignée à droite d’un épisode et faites-le glisser pour changer l’ordre.',
  'swipe_queue': 'À suivre',
  'swipe_played': 'Écouté',
  'swipe_unplayed': 'Non écouté',
  'mark_played': 'Marquer comme écouté',
  'mark_unplayed': 'Marquer comme non écouté',
  'episode_options': 'Options pour {title}',
  'show_notes': 'Notes de l’épisode',
  'hide_notes': 'Masquer les notes',
  'chapters': 'Chapitres',
  'hide_chapters': 'Masquer les chapitres',
  'jump_to': 'Lire à partir de {time} {title}',
  'no_notes': 'Cet épisode n’a pas de notes.',
  'download': 'Télécharger',
  'downloaded': 'Téléchargé',
  'downloading': 'Téléchargement, {percent} %',
  'downloading_unknown': 'Téléchargement…',
  'download_failed': 'Le téléchargement n’a pas abouti. Réessayez avec une meilleure connexion.',
  'delete_download': 'Supprimer le téléchargement',
  'delete_download_named': 'Supprimer le téléchargement de {title}',
  'delete_played_downloads': 'Supprimer les téléchargements écoutés',
  'delete_played_confirm': 'Supprimer tous les épisodes téléchargés que vous avez écoutés ? Vous pourrez les télécharger à nouveau.',
  'deleted_downloads_one': '{count} téléchargement supprimé',
  'deleted_downloads_other': '{count} téléchargements supprimés',
  'search_label': 'Chercher dans l’annuaire de podcasts d’Apple, ou coller l’adresse d’un flux',
  'search_placeholder': 'Nom de l’émission ou adresse du flux',
  'searching': 'Recherche…',
  'search_note': 'Les recherches vont à l’annuaire de podcasts gratuit d’Apple. Les épisodes et images d’une émission viennent de son propre serveur. Rien d’autre n’est envoyé.',
  'search_failed': 'L’annuaire de podcasts est injoignable. Vérifiez la connexion et réessayez.',
  'no_results': 'Aucune émission trouvée pour « {query} ».',
  'problem_offline': 'Ce flux est injoignable. Vérifiez la connexion.',
  'problem_blocked': 'Ce navigateur ne lit pas ce flux. Il fonctionne dans l’app pour téléphone.',
  'problem_http': 'Le serveur du flux a refusé la demande.',
  'problem_empty': 'Le flux est revenu vide.',
  'problem_not_a_feed': 'Cette adresse n’est pas un flux de podcast.',
  'opml_title': 'Déplacer vos émissions',
  'opml_note': 'Vous venez d’Overcast, d’Apple Podcasts ou d’une autre app ? Exportez-y un fichier OPML et importez-le ici. L’export enregistre vos émissions pour une autre app.',
  'import_opml': 'Importer un OPML',
  'export_opml': 'Exporter en OPML',
  'importing': 'Ajout des émissions…',
  'imported_one': '{count} émission ajoutée.',
  'imported_other': '{count} émissions ajoutées.',
  'import_failed_one': '{count} n’a pas pu être lue.',
  'import_failed_other': '{count} n’ont pas pu être lues.',
  'not_opml': 'Ce fichier ne contient aucun flux de podcast.',
  'back15': 'Reculer de 15 secondes',
  'forward30': 'Avancer de 30 secondes',
  'position': 'Position dans l’épisode',
  'position_of': '{at} sur {length}',
  'speed_aria': 'Vitesse de lecture {speed}. Touchez pour la vitesse suivante, maintenez pour en choisir une.',
  'speed_title': 'Vitesse de lecture',
  'open_player': 'Ouvrir le lecteur : {title}',
  'close_player': 'Fermer le lecteur',
  'nothing_playing': 'Rien en lecture. Choisissez un épisode dans une de vos émissions.',
  'play_failed': 'Impossible de lire cet épisode. Vérifiez la connexion, ou téléchargez-le d’abord.',
  'tune_title': 'Podcasts',
  'tune_note': 'L’onglet Podcasts. Vos téléchargements restent sur ce téléphone.',
  'summary_auto': 'nouveaux épisodes téléchargés',
  'summary_manual': 'téléchargements à la main',
  'speed_setting': 'Vitesse de lecture',
  'speed_setting_hint': 'La vitesse de lecture des épisodes. Le bouton de vitesse du lecteur la change aussi.',
  'auto_download': 'Télécharger automatiquement les nouveaux épisodes',
  'auto_download_hint': 'Quand une émission que vous suivez a un nouvel épisode, il se télécharge à la prochaine vérification de l’onglet Podcasts. Cela peut utiliser les données mobiles.',
  'whats_new_title': 'Podcasts',
  'whats_new_body': 'Un nouvel onglet pour les podcasts : suivez des émissions, reprenez là où vous en étiez, changez la vitesse, mettez des épisodes en file et téléchargez-les pour une écoute hors ligne.',
  'sync_title': 'Sur tous vos appareils',
  'sync_signed_out': 'Connectez-vous avec votre Universal ID : les émissions que vous suivez, où vous en êtes dans chaque épisode et « À suivre » vous accompagnent sur vos autres téléphones et tablettes. Les téléchargements restent sur chaque appareil.',
  'sync_sign_in': 'Se connecter',
  'sync_signed_in': 'Les émissions que vous suivez, où vous en êtes dans chaque épisode et « À suivre » suivent votre Universal ID sur vos autres téléphones et tablettes. Les téléchargements restent sur chaque appareil.',
  'sync_too_many': 'Vous suivez trop d’émissions pour toutes les garder sur votre compte : elles restent donc sur ce téléphone. Où vous en êtes dans chaque épisode et « À suivre » vous suivent quand même.',
}

export default podcasts

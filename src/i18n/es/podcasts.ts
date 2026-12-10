// Spanish (es): the Podcasts tab. Every key in ../en/podcasts.ts.
import type { Draft } from '../en/index.ts'

const podcasts: Draft['podcasts'] = {
  'heading': 'Pódcasts',
  'find': 'Buscar programas',
  'refresh': 'Buscar episodios nuevos',
  'refreshing': 'Buscando episodios nuevos…',
  'pull_refresh': 'Desliza hacia abajo para buscar episodios nuevos',
  'release_refresh': 'Suelta para buscar episodios nuevos',
  'shows': 'Programas',
  'suggested': 'Programas populares para probar', // the row of popular shows on the Podcasts page (Apple's chart)
  'latest_episodes': 'Últimos episodios', // the row of the newest unplayed episodes at the top of the Podcasts page
  'episode_order': 'Orden de los episodios', // the row of chips choosing how a show page lists its episodes
  'order_newest': 'Más recientes', // chip: newest episode first
  'order_oldest': 'Más antiguos primero', // chip: oldest episode the feed holds first (feeds often carry only their newest few hundred)
  'order_unplayed': 'Sin escuchar', // chip: only episodes not yet played
  'order_random': 'Aleatorio', // chip: episodes in a shuffled order
  'hide_short': 'Ocultar cortos', // chip: leave out episodes much shorter than the show usually is
  'all_played': 'Todo escuchado', // shown when Unplayed is chosen and every episode has been played
  'no_episode_match': 'Ningún episodio coincide.', // a search inside a show found no episode
  'find_shows': 'Programas', // the switch on the Find page: search for shows
  'find_episodes': 'Episodios', // the switch on the Find page: search episodes of any show
  'find_episodes_heading': 'Buscar episodios', // the Find page's heading while searching episodes
  'search_everything': 'Buscar podcasts y episodios', // the Podcasts page's search box, pulled down twice
  'search_your_shows': 'Tus programas', // search results: shows you follow
  'search_your_episodes': 'Tus episodios', // search results: episodes of shows you follow
  'search_all_episodes': 'Episodios de todos los podcasts', // search results: episodes of any show, from Apple
  'search_more_shows': 'Programas para seguir', // search results: shows you don't follow yet
  'search_nothing': 'No se encontró nada para «{query}».', // search results: nothing anywhere
  'episode_search_placeholder': 'Un invitado, un nombre, un tema', // placeholder for the episode search
  'episode_search_label': 'Buscar episodios de cualquier podcast', // the episode search box, for screen readers
  'alert_me': 'Avisarme de “{term}”', // button: get a notification when a new episode mentions these words
  'alert_set': 'Aviso activado para “{term}”', // button state: the alert exists; a tap removes it
  'alerts': 'Avisos', // heading over the saved alerts
  'alerts_note': 'Se comprueba varias veces al día, cuando tu iPhone lo permite.', // how often alerts are checked
  'alert_new_one': 'Nuevo episodio: {term}', // notification title, one new episode
  'alert_new_other': '{count} episodios nuevos: {term}', // notification title, several new episodes
  'alert_no_permission': 'Las notificaciones de Jukebox están desactivadas. Actívalas en la app Ajustes.', // notifications are refused in iOS Settings
  'alert_removed': 'Aviso eliminado', // toast after removing an alert, with Undo
  'alert_since': 'Desde el {date}', // under an alert: when it was set
  'remove_alert_named': 'Quitar el aviso de {term}', // swipe action, for screen readers
  'no_episode_results': 'No se encontraron episodios para “{query}”.', // an episode search found nothing
  'shows_order': 'Orden de los programas', // the chips choosing how the Podcasts page lists followed shows
  'shows_order_followed': 'Seguidos', // chip: shows in the order they were followed
  'shows_order_latest': 'Último episodio', // chip: show with the newest episode first
  'shows_order_name': 'A–Z', // chip: shows by name
  'about_show': 'Sobre este pódcast',
  'hide_about': 'Ocultar información',
  'open_show': 'Abrir {title}', // the podcast player's record: opens the show's page
  'play_latest': 'Reproducir el último',
  'latest_played': 'Último escuchado',
  'latest_played_aria': 'Último episodio, ya escuchado. Reproducirlo otra vez',
  'play_latest_named': 'Reproducir el último episodio de {title}',
  'play_random': 'Reproducir al azar',
  'play_random_aria': 'Reproducir un episodio sin escuchar al azar',
  'pull_hint': 'Desliza hacia abajo para A continuación y Descargas',
  'options': 'Opciones',
  'options_named': 'Opciones de {title}',
  'pin': 'Fijar arriba',
  'unpin': 'Dejar de fijar',
  'pinned': 'Fijado',
  'members_feed': 'Feed de miembros', // a star by a show followed from a paid members' feed, for screen readers
  'hide': 'Ocultar',
  'hide_suggested': 'Ocultar programas populares para probar',
  'hide_suggested_hint': 'La fila de programas populares de la lista de Apple, debajo de tus programas en la página Podcasts.',
  'suggested_hidden': 'Programas populares ocultos. Vuelve a mostrarlos en Ajustar esta app.',
  'shows_count_one': '{count} programa',
  'shows_count_other': '{count} programas',
  'problems_one': 'No se pudo comprobar {count} programa',
  'problems_other': 'No se pudieron comprobar {count} programas',
  'empty': 'Aún no hay programas. Busca uno que seguir, o trae los tuyos desde otra app de pódcasts con un archivo OPML.',
  'up_next': 'A continuación',
  'up_next_none': 'Nada en cola',
  'up_next_empty': 'Nada en A continuación. Desliza un episodio hacia la izquierda, o usa su menú ⋯, para añadirlo.',
  'up_next_aria_one': 'A continuación: {count} episodio',
  'up_next_aria_other': 'A continuación: {count} episodios',
  'now_on': 'Sonando ahora',
  'then': 'Después',
  'downloads': 'Descargas',
  'downloads_none': 'Nada descargado',
  'downloads_empty': 'No hay descargas. Descarga un episodio para escucharlo sin conexión.',
  'episodes_one': '{count} episodio',
  'episodes_other': '{count} episodios',
  'new_count_one': '{count} episodio nuevo',
  'new_count_other': '{count} episodios nuevos',
  'unplayed_count_one': '{count} sin escuchar',
  'unplayed_count_other': '{count} sin escuchar',
  'latest': 'Último: {date}',
  'follow': 'Seguir',
  'follow_named': 'Seguir {title}',
  'following': 'Siguiendo',
  'follow_feed': 'Seguir este feed',
  'followed': 'Ahora sigues {title}.',
  'unfollow': 'Dejar de seguir',
  'unfollow_named': 'Dejar de seguir {title}',
  'unfollowed_one': 'Dejaste de seguir {count} programa',
  'unfollowed_other': 'Dejaste de seguir {count} programas',
  'mark_all_played': 'Marcar todo como escuchado',
  'mark_all_played_named': 'Marcar todos los episodios de {title} como escuchados',
  'marked_played': 'Marcado como escuchado',
  'select_named': 'Seleccionar {title}',
  'selected_one': '{count} seleccionado',
  'selected_other': '{count} seleccionados',
  'show_gone': 'Ya no sigues este programa.',
  'unplayed_only': 'Sin escuchar',
  'no_episodes': 'Este feed aún no tiene episodios.',
  'more_episodes_hint': 'Desliza hacia arriba para ver más episodios',
  'no_unplayed': 'Ya escuchaste todos los episodios de aquí.',
  'played': 'Escuchado',
  'left': 'quedan {time}',
  'resume': 'Continuar',
  'play_next': 'Reproducir a continuación',
  'play_last': 'Reproducir al final',
  'play_last_named': 'Añadir {title} al final de A continuación',
  'added_last': 'Añadido a A continuación',
  'remove_from_queue': 'Quitar de A continuación',
  'remove_named': 'Quitar {title} de A continuación',
  'removed_one': '{count} episodio quitado de A continuación',
  'removed_other': '{count} episodios quitados de A continuación',
  'move_top': 'Reproducir luego',
  'move_top_named': 'Reproducir {title} a continuación',
  'move_up_named': 'Subir {title}',
  'move_down_named': 'Bajar {title}',
  'reorder_hint': 'Mantén pulsado el asa a la derecha de un episodio y arrástralo para cambiar el orden.',
  'swipe_queue': 'En cola',
  'swipe_played': 'Escuchado',
  'swipe_unplayed': 'Sin escuchar',
  'mark_played': 'Marcar como escuchado',
  'mark_unplayed': 'Marcar como no escuchado',
  'episode_options': 'Opciones de {title}',
  'show_notes': 'Notas del episodio',
  'hide_notes': 'Ocultar notas',
  'chapters': 'Capítulos',
  'hide_chapters': 'Ocultar capítulos',
  'jump_to': 'Reproducir desde {time} {title}',
  'no_notes': 'Este episodio no tiene notas.',
  'download': 'Descargar',
  'downloaded': 'Descargado',
  'downloading': 'Descargando, {percent} %',
  'downloading_unknown': 'Descargando…',
  'download_failed': 'La descarga no terminó. Vuelve a intentarlo con mejor conexión.',
  'delete_download': 'Eliminar descarga',
  'delete_download_named': 'Eliminar la descarga de {title}',
  'delete_played_downloads': 'Eliminar descargas escuchadas',
  'delete_played_confirm': '¿Eliminar todos los episodios descargados que ya escuchaste? Puedes volver a descargarlos.',
  'deleted_downloads_one': '{count} descarga eliminada',
  'deleted_downloads_other': '{count} descargas eliminadas',
  'search_label': 'Busca en el directorio de pódcasts de Apple, o pega la dirección de un feed',
  'search_placeholder': 'Nombre del programa o dirección del feed',
  'searching': 'Buscando…',
  'search_note': 'Las búsquedas van al directorio gratuito de pódcasts de Apple. Los episodios e imágenes de un programa vienen de su propio servidor. No se envía nada más.',
  'search_failed': 'No se pudo conectar con el directorio de pódcasts. Comprueba la conexión e inténtalo de nuevo.',
  'no_results': 'No se encontraron programas para «{query}».',
  'problem_offline': 'No se pudo conectar con este feed. Comprueba la conexión.',
  'problem_blocked': 'Este navegador no lee este feed. Funciona en la app del móvil.',
  'problem_http': 'El servidor del feed rechazó la solicitud.',
  'problem_empty': 'El feed llegó vacío.',
  'problem_not_a_feed': 'Esa dirección no es un feed de pódcast.',
  'opml_title': 'Trae tus programas',
  'opml_note': '¿Vienes de Overcast, Apple Podcasts u otra app? Exporta allí un archivo OPML e impórtalo aquí. Exportar guarda tus programas para otra app.',
  'import_opml': 'Importar OPML',
  'export_opml': 'Exportar OPML',
  'importing': 'Añadiendo los programas…',
  'imported_one': '{count} programa añadido.',
  'imported_other': '{count} programas añadidos.',
  'import_failed_one': 'No se pudo leer {count}.',
  'import_failed_other': 'No se pudieron leer {count}.',
  'not_opml': 'Ese archivo no tiene feeds de pódcast.',
  'back15': 'Retroceder 15 segundos',
  'forward30': 'Avanzar 30 segundos',
  'position': 'Posición en el episodio',
  'position_of': '{at} de {length}',
  'speed_aria': 'Velocidad de reproducción {speed}. Toca para la siguiente velocidad, mantén pulsado para elegir una.',
  'speed_title': 'Velocidad de reproducción',
  'open_player': 'Abrir el reproductor: {title}',
  'close_player': 'Cerrar el reproductor',
  'nothing_playing': 'No suena nada. Elige un episodio de uno de tus programas.',
  'play_failed': 'No se pudo reproducir este episodio. Comprueba la conexión, o descárgalo antes.',
  'tune_title': 'Pódcasts',
  'tune_note': 'La pestaña Pódcasts. Tus descargas se quedan en este móvil.',
  'summary_auto': 'los episodios nuevos se descargan',
  'summary_manual': 'descargas a mano',
  'speed_setting': 'Velocidad de reproducción',
  'speed_setting_hint': 'La velocidad a la que suenan los episodios. El botón de velocidad del reproductor también la cambia.',
  'auto_download': 'Descargar episodios nuevos automáticamente',
  'auto_download_hint': 'Cuando un programa que sigues tiene un episodio nuevo, se descarga la próxima vez que la pestaña Pódcasts compruebe. Puede usar datos móviles.',
  'whats_new_title': 'Pódcasts',
  'whats_new_body': 'Una pestaña nueva para pódcasts: sigue programas, continúa donde lo dejaste, cambia la velocidad, pon episodios en cola y descárgalos para escucharlos sin conexión.',
  'sync_title': 'En todos tus dispositivos',
  'sync_signed_out': 'Inicia sesión con tu Universal ID y los programas que sigues, por dónde vas en cada episodio y «A continuación» te acompañan a tus otros móviles y tabletas. Las descargas se quedan en cada dispositivo.',
  'sync_sign_in': 'Iniciar sesión',
  'sync_signed_in': 'Los programas que sigues, por dónde vas en cada episodio y «A continuación» siguen a tu Universal ID en tus otros móviles y tabletas. Las descargas se quedan en cada dispositivo.',
  'sync_too_many': 'Sigues demasiados programas para guardarlos todos en tu cuenta, así que se quedan en este móvil. Por dónde vas en cada episodio y «A continuación» te siguen igualmente.',
}

export default podcasts

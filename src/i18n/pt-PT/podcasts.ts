// Portuguese, Portugal (pt-PT): the Podcasts tab. Every key in ../en/podcasts.ts.
import type { Draft } from '../en/index.ts'

const podcasts: Draft['podcasts'] = {
  'heading': 'Podcasts',
  'find': 'Encontrar programas',
  'refresh': 'Procurar episódios novos',
  'refreshing': 'A procurar episódios novos…',
  'pull_refresh': 'Puxe para baixo para procurar episódios novos',
  'release_refresh': 'Largue para procurar episódios novos',
  'shows': 'Programas',
  'suggested': 'Programas populares para experimentar', // the row of popular shows on the Podcasts page (Apple's chart)
  'latest_episodes': 'Episódios mais recentes', // the row of the newest unplayed episodes at the top of the Podcasts page
  'episode_order': 'Ordem dos episódios', // the row of chips choosing how a show page lists its episodes
  'order_newest': 'Mais recentes', // chip: newest episode first
  'order_oldest': 'Mais antigos primeiro', // chip: oldest episode the feed holds first (feeds often carry only their newest few hundred)
  'order_unplayed': 'Por ouvir', // chip: only episodes not yet played
  'order_random': 'Aleatório', // chip: episodes in a shuffled order
  'hide_short': 'Ocultar curtos', // chip: leave out episodes much shorter than the show usually is
  'all_played': 'Tudo ouvido', // shown when Unplayed is chosen and every episode has been played
  'no_episode_match': 'Nenhum episódio corresponde.', // a search inside a show found no episode
  'find_shows': 'Programas', // the switch on the Find page: search for shows
  'find_episodes': 'Episódios', // the switch on the Find page: search episodes of any show
  'find_episodes_heading': 'Encontrar episódios', // the Find page's heading while searching episodes
  'search_everything': 'Pesquisar podcasts e episódios', // the Podcasts page's search box, pulled down twice
  'search_your_shows': 'Os seus programas', // search results: shows you follow
  'search_your_episodes': 'Os seus episódios', // search results: episodes of shows you follow
  'search_all_episodes': 'Episódios de todos os podcasts', // search results: episodes of any show, from Apple
  'search_more_shows': 'Programas para seguir', // search results: shows you don't follow yet
  'search_nothing': 'Nada encontrado para “{query}”.', // search results: nothing anywhere
  'episode_search_placeholder': 'Um convidado, um nome, um tema', // placeholder for the episode search
  'episode_search_label': 'Procurar episódios de qualquer podcast', // the episode search box, for screen readers
  'alert_me': 'Avisar sobre “{term}”', // button: get a notification when a new episode mentions these words
  'alert_set': 'Aviso ativo para “{term}”', // button state: the alert exists; a tap removes it
  'alerts': 'Avisos', // heading over the saved alerts
  'alerts_note': 'Verificado algumas vezes por dia, quando o iPhone permite.', // how often alerts are checked
  'alert_new_one': 'Novo episódio: {term}', // notification title, one new episode
  'alert_new_other': '{count} novos episódios: {term}', // notification title, several new episodes
  'alert_no_permission': 'As notificações do Jukebox estão desativadas. Ative-as na app Definições.', // notifications are refused in iOS Settings
  'alert_removed': 'Aviso removido', // toast after removing an alert, with Undo
  'alert_since': 'Desde {date}', // under an alert: when it was set
  'remove_alert_named': 'Remover o aviso de {term}', // swipe action, for screen readers
  'no_episode_results': 'Nenhum episódio encontrado para “{query}”.', // an episode search found nothing
  'shows_order': 'Ordem dos programas', // the chips choosing how the Podcasts page lists followed shows
  'shows_order_followed': 'Seguidos', // chip: shows in the order they were followed
  'shows_order_latest': 'Último episódio', // chip: show with the newest episode first
  'shows_order_name': 'A–Z', // chip: shows by name
  'about_show': 'Sobre este podcast',
  'hide_about': 'Ocultar informações',
  'open_show': 'Abrir {title}', // the podcast player's record: opens the show's page
  'play_latest': 'Reproduzir o mais recente',
  'latest_played': 'Mais recente ouvido',
  'latest_played_aria': 'Episódio mais recente, já ouvido. Ouvir de novo',
  'play_latest_named': 'Reproduzir o episódio mais recente de {title}',
  'play_random': 'Reproduzir aleatório',
  'play_random_aria': 'Reproduzir um episódio não ouvido aleatório',
  'pull_hint': 'Puxe para baixo para A seguir e Transferências',
  'options': 'Opções',
  'options_named': 'Opções de {title}',
  'pin': 'Fixar no topo',
  'unpin': 'Desafixar',
  'pinned': 'Fixado',
  'members_feed': 'Feed de membros', // a star by a show followed from a paid members' feed, for screen readers
  'hide': 'Ocultar',
  'hide_suggested': 'Ocultar programas populares para experimentar',
  'hide_suggested_hint': 'A fila de programas populares da lista da Apple, abaixo dos seus programas na página Podcasts.',
  'suggested_hidden': 'Programas populares ocultos. Volte a mostrá-los em Ajustar esta aplicação.',
  'shows_count_one': '{count} programa',
  'shows_count_other': '{count} programas',
  'problems_one': 'Não foi possível verificar {count} programa',
  'problems_other': 'Não foi possível verificar {count} programas',
  'empty': 'Ainda não há programas. Encontre um para seguir, ou traga os seus de outra app de podcasts com um ficheiro OPML.',
  'up_next': 'A seguir',
  'up_next_none': 'Nada em fila',
  'up_next_empty': 'Nada em A seguir. Deslize um episódio para a esquerda, ou use o menu ⋯ dele, para o adicionar.',
  'up_next_aria_one': 'A seguir: {count} episódio',
  'up_next_aria_other': 'A seguir: {count} episódios',
  'now_on': 'A tocar agora',
  'then': 'Depois',
  'downloads': 'Transferências',
  'downloads_none': 'Nada transferido',
  'downloads_empty': 'Sem transferências. Transfira um episódio para o ouvir sem ligação.',
  'episodes_one': '{count} episódio',
  'episodes_other': '{count} episódios',
  'new_count_one': '{count} episódio novo',
  'new_count_other': '{count} episódios novos',
  'unplayed_count_one': '{count} por ouvir',
  'unplayed_count_other': '{count} por ouvir',
  'latest': 'Último: {date}',
  'follow': 'Seguir',
  'follow_named': 'Seguir {title}',
  'following': 'A seguir',
  'follow_feed': 'Seguir este feed',
  'followed': 'Agora segue {title}.',
  'unfollow': 'Deixar de seguir',
  'unfollow_named': 'Deixar de seguir {title}',
  'unfollowed_one': 'Deixou de seguir {count} programa',
  'unfollowed_other': 'Deixou de seguir {count} programas',
  'mark_all_played': 'Marcar tudo como ouvido',
  'mark_all_played_named': 'Marcar todos os episódios de {title} como ouvidos',
  'marked_played': 'Marcado como ouvido',
  'select_named': 'Selecionar {title}',
  'selected_one': '{count} selecionado',
  'selected_other': '{count} selecionados',
  'show_gone': 'Já não segue este programa.',
  'unplayed_only': 'Por ouvir',
  'no_episodes': 'Este feed ainda não tem episódios.',
  'more_episodes_hint': 'Deslize para cima para mais episódios',
  'no_unplayed': 'Já ouviu todos os episódios daqui.',
  'played': 'Ouvido',
  'left': 'faltam {time}',
  'resume': 'Continuar',
  'play_next': 'Reproduzir a seguir',
  'play_last': 'Reproduzir no fim',
  'play_last_named': 'Adicionar {title} ao fim de A seguir',
  'added_last': 'Adicionado a A seguir',
  'remove_from_queue': 'Retirar de A seguir',
  'remove_named': 'Retirar {title} de A seguir',
  'removed_one': '{count} episódio retirado de A seguir',
  'removed_other': '{count} episódios retirados de A seguir',
  'move_top': 'Reproduzir a seguir',
  'move_top_named': 'Reproduzir {title} a seguir',
  'move_up_named': 'Subir {title}',
  'move_down_named': 'Descer {title}',
  'reorder_hint': 'Mantenha premida a pega à direita de um episódio e arraste-o para mudar a ordem.',
  'swipe_queue': 'A seguir',
  'swipe_played': 'Ouvido',
  'swipe_unplayed': 'Por ouvir',
  'mark_played': 'Marcar como ouvido',
  'mark_unplayed': 'Marcar como por ouvir',
  'episode_options': 'Opções de {title}',
  'show_notes': 'Notas do episódio',
  'hide_notes': 'Ocultar notas',
  'chapters': 'Capítulos',
  'hide_chapters': 'Ocultar capítulos',
  'jump_to': 'Reproduzir a partir de {time} {title}',
  'no_notes': 'Este episódio não tem notas.',
  'download': 'Transferir',
  'downloaded': 'Transferido',
  'downloading': 'A transferir, {percent}%',
  'downloading_unknown': 'A transferir…',
  'download_failed': 'A transferência não terminou. Tente outra vez com melhor ligação.',
  'delete_download': 'Apagar transferência',
  'delete_download_named': 'Apagar a transferência de {title}',
  'delete_played_downloads': 'Apagar transferências ouvidas',
  'delete_played_confirm': 'Apagar todos os episódios transferidos que já ouviu? Pode transferi-los de novo.',
  'deleted_downloads_one': '{count} transferência apagada',
  'deleted_downloads_other': '{count} transferências apagadas',
  'search_label': 'Pesquise no diretório de podcasts da Apple, ou cole o endereço de um feed',
  'search_placeholder': 'Nome do programa ou endereço do feed',
  'searching': 'A pesquisar…',
  'search_note': 'As pesquisas vão para o diretório gratuito de podcasts da Apple. Os episódios e imagens de um programa vêm do servidor dele. Mais nada é enviado.',
  'search_failed': 'Não foi possível chegar ao diretório de podcasts. Verifique a ligação e tente outra vez.',
  'no_results': 'Nenhum programa encontrado para «{query}».',
  'problem_offline': 'Não foi possível chegar a este feed. Verifique a ligação.',
  'problem_blocked': 'Este navegador não lê este feed. Funciona na app do telemóvel.',
  'problem_http': 'O servidor do feed recusou o pedido.',
  'problem_empty': 'O feed chegou vazio.',
  'problem_not_a_feed': 'Esse endereço não é um feed de podcast.',
  'opml_title': 'Traga os seus programas',
  'opml_note': 'Vem do Overcast, do Apple Podcasts ou de outra app? Exporte lá um ficheiro OPML e importe-o aqui. Exportar guarda os seus programas para outra app.',
  'import_opml': 'Importar OPML',
  'export_opml': 'Exportar OPML',
  'importing': 'A adicionar os programas…',
  'imported_one': '{count} programa adicionado.',
  'imported_other': '{count} programas adicionados.',
  'import_failed_one': 'Não foi possível ler {count}.',
  'import_failed_other': 'Não foi possível ler {count}.',
  'not_opml': 'Esse ficheiro não tem feeds de podcast.',
  'back15': 'Recuar 15 segundos',
  'forward30': 'Avançar 30 segundos',
  'position': 'Posição no episódio',
  'position_of': '{at} de {length}',
  'speed_aria': 'Velocidade {speed}. Toque para a velocidade seguinte, mantenha premido para escolher uma.',
  'speed_title': 'Velocidade de reprodução',
  'open_player': 'Abrir o leitor: {title}',
  'close_player': 'Fechar o leitor',
  'nothing_playing': 'Nada a tocar. Escolha um episódio de um dos seus programas.',
  'play_failed': 'Não foi possível reproduzir este episódio. Verifique a ligação, ou transfira-o primeiro.',
  'tune_title': 'Podcasts',
  'tune_note': 'O separador Podcasts. As suas transferências ficam neste telemóvel.',
  'summary_auto': 'episódios novos são transferidos',
  'summary_manual': 'transferências à mão',
  'speed_setting': 'Velocidade de reprodução',
  'speed_setting_hint': 'A velocidade dos episódios. O botão de velocidade do leitor também a muda.',
  'auto_download': 'Transferir episódios novos automaticamente',
  'auto_download_hint': 'Quando um programa que segue tem um episódio novo, é transferido da próxima vez que o separador Podcasts verificar. Pode usar dados móveis.',
  'whats_new_title': 'Podcasts',
  'whats_new_body': 'Um separador novo para podcasts: siga programas, continue onde ficou, mude a velocidade, ponha episódios em fila e transfira-os para ouvir sem ligação.',
  'sync_title': 'Em todos os seus dispositivos',
  'sync_signed_out': 'Inicie sessão com o seu Universal ID e os programas que segue, onde ficou em cada episódio e "A seguir" acompanham-no nos seus outros telemóveis e tablets. As transferências ficam em cada dispositivo.',
  'sync_sign_in': 'Iniciar sessão',
  'sync_signed_in': 'Os programas que segue, onde ficou em cada episódio e "A seguir" acompanham o seu Universal ID nos seus outros telemóveis e tablets. As transferências ficam em cada dispositivo.',
  'sync_too_many': 'Segue demasiados programas para os guardar todos na sua conta, por isso ficam neste telemóvel. Onde ficou em cada episódio e "A seguir" continuam a acompanhá-lo.',
}

export default podcasts

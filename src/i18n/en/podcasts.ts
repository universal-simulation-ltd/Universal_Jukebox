// English (en-GB): the Podcasts tab (phone app). Never the long dash in these:
// a comma, colon, full stop or brackets instead (the suite's rule).
export default {
  'heading': 'Podcasts', // the tab's page heading
  'find': 'Find shows',
  'refresh': 'Check for new episodes',
  'refreshing': 'Checking for new episodes…',
  'pull_refresh': 'Pull down to check for new episodes',
  'release_refresh': 'Let go to check for new episodes',
  'shows': 'Shows', // section label above the shows followed
  'suggested': 'Popular shows to try', // the row of popular shows on the Podcasts page (Apple's chart)
  'latest_episodes': 'Latest episodes', // the row of the newest unplayed episodes at the top of the Podcasts page
  'episode_order': 'Episode order', // the row of chips choosing how a show page lists its episodes
  'order_newest': 'Newest', // chip: newest episode first
  'order_oldest': 'Oldest first', // chip: oldest episode the feed holds first (feeds often carry only their newest few hundred)
  'order_unplayed': 'Unplayed', // chip: only episodes not yet played
  'order_random': 'Random', // chip: episodes in a shuffled order
  'hide_short': 'Hide short', // chip: leave out episodes much shorter than the show usually is
  'all_played': 'All played', // shown when Unplayed is chosen and every episode has been played
  'no_episode_match': 'No episodes match.', // a search inside a show found no episode
  'find_shows': 'Shows', // the switch on the Find page: search for shows
  'find_episodes': 'Episodes', // the switch on the Find page: search episodes of any show
  'find_episodes_heading': 'Find episodes', // the Find page's heading while searching episodes
  'search_everything': 'Search podcasts and episodes', // the Podcasts page's search box, pulled down twice
  'search_your_shows': 'Your shows', // search results: shows you follow
  'search_your_episodes': 'Your episodes', // search results: episodes of shows you follow
  'search_all_episodes': 'Episodes from all podcasts', // search results: episodes of any show, from Apple
  'search_more_shows': 'Shows to follow', // search results: shows you don't follow yet
  'search_nothing': 'Nothing found for “{query}”.', // search results: nothing anywhere
  'episode_search_placeholder': 'A guest, a name, a topic', // placeholder for the episode search
  'episode_search_label': 'Search episodes of any podcast', // the episode search box, for screen readers
  'alert_me': 'Alert me about “{term}”', // button: get a notification when a new episode mentions these words
  'alert_set': 'Alert on for “{term}”', // button state: the alert exists; a tap removes it
  'alerts': 'Alerts', // heading over the saved alerts
  'alerts_note': 'Checked a few times a day, when your iPhone allows.', // how often alerts are checked
  'alert_new_one': 'New episode: {term}', // notification title, one new episode
  'alert_new_other': '{count} new episodes: {term}', // notification title, several new episodes
  'alert_no_permission': 'Notifications are off for Jukebox. Turn them on in the Settings app to be told.', // notifications are refused in iOS Settings
  'alert_removed': 'Alert removed', // toast after removing an alert, with Undo
  'alert_since': 'Since {date}', // under an alert: when it was set
  'remove_alert_named': 'Remove the alert for {term}', // swipe action, for screen readers
  'no_episode_results': 'No episodes found for “{query}”.', // an episode search found nothing
  'shows_order': 'How the shows are listed', // the chips choosing how the Podcasts page lists followed shows
  'shows_order_followed': 'Followed', // chip: shows in the order they were followed
  'shows_order_latest': 'Latest episode', // chip: show with the newest episode first
  'shows_order_name': 'A–Z', // chip: shows by name
  'about_show': 'About this podcast',
  'hide_about': 'Hide about',
  'open_show': 'Open {title}', // the podcast player's record: opens the show's page
  'play_latest': 'Play latest',
  'latest_played': 'Latest played',
  'latest_played_aria': 'Latest episode, already played. Play it again',
  'play_latest_named': 'Play the latest episode of {title}',
  'play_random': 'Play random',
  'play_random_aria': 'Play a random unplayed episode',
  'pull_hint': 'Pull down for Up Next and Downloads',
  'options': 'Options',
  'options_named': 'Options for {title}',
  'pin': 'Pin to top',
  'unpin': 'Unpin',
  'pinned': 'Pinned',
  'members_feed': "Members' feed", // a star by a show followed from a paid members' feed, for screen readers
  'hide': 'Hide',
  'hide_suggested': 'Hide popular shows to try',
  'hide_suggested_hint': 'The row of popular shows from Apple’s chart, below your shows on the Podcasts page.',
  'suggested_hidden': 'Popular shows to try hidden. Bring them back in Tune this app.',
  'shows_count_one': '{count} show',
  'shows_count_other': '{count} shows',
  'problems_one': '{count} show could not be checked',
  'problems_other': '{count} shows could not be checked',
  'empty': 'No shows yet. Find one to follow, or bring yours over from another podcast app with an OPML file.',
  'up_next': 'Up Next', // the podcast queue
  'up_next_none': 'Nothing queued',
  'up_next_empty': 'Nothing in Up Next. Swipe an episode to the left, or use its ⋯ menu, to add it.',
  'up_next_aria_one': 'Up Next: {count} episode',
  'up_next_aria_other': 'Up Next: {count} episodes',
  'now_on': 'Playing now',
  'then': 'Then',
  'downloads': 'Downloads',
  'downloads_none': 'Nothing downloaded',
  'downloads_empty': 'No downloads. Download an episode to listen without a connection.',
  'episodes_one': '{count} episode',
  'episodes_other': '{count} episodes',
  'new_count_one': '{count} new episode',
  'new_count_other': '{count} new episodes',
  'unplayed_count_one': '{count} unplayed',
  'unplayed_count_other': '{count} unplayed',
  'latest': 'Latest {date}', // {date} is a short date, e.g. 3 Dec
  'follow': 'Follow',
  'follow_named': 'Follow {title}',
  'following': 'Following',
  'follow_feed': 'Follow this feed',
  'followed': 'Now following {title}.',
  'unfollow': 'Unfollow',
  'unfollow_named': 'Unfollow {title}',
  'unfollowed_one': '{count} show unfollowed',
  'unfollowed_other': '{count} shows unfollowed',
  'mark_all_played': 'Mark all played',
  'mark_all_played_named': 'Mark every episode of {title} played',
  'marked_played': 'Marked as played',
  'select_named': 'Select {title}',
  'selected_one': '{count} selected',
  'selected_other': '{count} selected',
  'show_gone': 'This show is not followed any more.',
  'unplayed_only': 'Unplayed',
  'no_episodes': 'No episodes in this feed yet.',
  'more_episodes_hint': 'Swipe up for more episodes',
  'no_unplayed': 'Every episode here has been played.',
  'played': 'Played',
  'left': '{time} left', // {time} is e.g. "12 min"
  'resume': 'Resume',
  'play_next': 'Play next',
  'play_last': 'Play last',
  'play_last_named': 'Add {title} to the end of Up Next',
  'added_last': 'Added to Up Next',
  'remove_from_queue': 'Remove from Up Next',
  'remove_named': 'Remove {title} from Up Next',
  'removed_one': '{count} episode removed from Up Next',
  'removed_other': '{count} episodes removed from Up Next',
  'move_top': 'Play next', // swipe action and bar button in Up Next: moves to the top
  'move_top_named': 'Play {title} next',
  'move_up_named': 'Move {title} up',
  'move_down_named': 'Move {title} down',
  'reorder_hint': 'Hold the grip on the right of an episode and drag it to change the order.',
  'swipe_queue': 'Up Next', // short swipe action label
  'swipe_played': 'Played', // short swipe action label: mark played
  'swipe_unplayed': 'Unplayed', // short swipe action label: mark unplayed
  'mark_played': 'Mark played',
  'mark_unplayed': 'Mark unplayed',
  'episode_options': 'Options for {title}',
  'show_notes': 'Show notes',
  'hide_notes': 'Hide notes',
  'chapters': 'Chapters',
  'hide_chapters': 'Hide chapters',
  'jump_to': 'Play from {time} {title}',
  'no_notes': 'This episode has no show notes.',
  'download': 'Download',
  'downloaded': 'Downloaded',
  'downloading': 'Downloading, {percent}%',
  'downloading_unknown': 'Downloading…',
  'download_failed': 'The download did not finish. Try again when the connection is better.',
  'delete_download': 'Delete download',
  'delete_download_named': 'Delete the download of {title}',
  'delete_played_downloads': 'Delete played downloads',
  'delete_played_confirm': 'Delete every downloaded episode you have played? They can be downloaded again.',
  'deleted_downloads_one': '{count} download deleted',
  'deleted_downloads_other': '{count} downloads deleted',
  'search_label': 'Search Apple’s podcast directory, or paste a feed address',
  'search_placeholder': 'Show name or feed address',
  'searching': 'Searching…',
  'search_note': 'Searches go to Apple’s free podcast directory. A show’s episodes and pictures come from its own server. Nothing else is sent anywhere.',
  'search_failed': 'The podcast directory could not be reached. Check the connection and try again.',
  'no_results': 'No shows found for “{query}”.',
  'problem_offline': 'Could not reach this feed. Check the connection.',
  'problem_blocked': 'This browser will not read this feed. It works in the phone app.',
  'problem_http': 'The feed’s server refused the request.',
  'problem_empty': 'The feed came back empty.',
  'problem_not_a_feed': 'That address is not a podcast feed.',
  'opml_title': 'Move your shows', // section label: OPML import and export
  'opml_note': 'Coming from Overcast, Apple Podcasts or another app? Export an OPML file there and import it here. Export saves your shows for another app.',
  'import_opml': 'Import OPML',
  'export_opml': 'Export OPML',
  'importing': 'Adding the shows…',
  'imported_one': '{count} show added.',
  'imported_other': '{count} shows added.',
  'import_failed_one': '{count} could not be read.',
  'import_failed_other': '{count} could not be read.',
  'not_opml': 'That file has no podcast feeds in it.',
  'back15': 'Back 15 seconds',
  'forward30': 'Forward 30 seconds',
  'position': 'Position in the episode',
  'position_of': '{at} of {length}',
  'speed_aria': 'Playback speed {speed}. Tap for the next speed, hold to choose one.',
  'speed_title': 'Playback speed',
  'open_player': 'Open the player: {title}',
  'close_player': 'Close the player',
  'nothing_playing': 'Nothing is playing. Pick an episode from one of your shows.',
  'play_failed': 'This episode could not be played. Check the connection, or download it first.',
  'tune_title': 'Podcasts', // Tune this app section
  'tune_note': 'The Podcasts tab. Your downloads stay on this phone.',
  'summary_auto': 'new episodes download',
  'summary_manual': 'downloads by hand',
  'speed_setting': 'Playback speed',
  'speed_setting_hint': 'How fast episodes play. The speed button on the player changes it too.',
  'auto_download': 'Download new episodes automatically',
  'auto_download_hint': 'When a show you follow has a new episode, it downloads the next time the Podcasts tab checks. This can use mobile data.',
  'whats_new_title': 'Podcasts',
  'whats_new_body': 'A new tab for podcasts: follow shows, carry on where you left off, change the speed, queue episodes and download them for offline listening.',
  'sync_title': 'On all your devices', // Tune ▸ Podcasts, the library on the account
  'sync_signed_out': 'Sign in with your Universal ID and the shows you follow, where you are in each episode and Up Next follow you to your other phones and tablets. Downloads stay on each device.',
  'sync_sign_in': 'Sign in',
  'sync_signed_in': 'The shows you follow, where you are in each episode and Up Next follow your Universal ID to your other phones and tablets. Downloads stay on each device.',
  'sync_too_many': 'You follow too many shows to keep them all on your account, so they stay on this phone. Where you are in each episode and Up Next still follow you.',
}

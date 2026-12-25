import type { Article } from './types'

const articles: Article[] = [
  {
    id: 'audio-formats',
    title: 'Audioformate, und warum manche Titel nicht abspielen',
    summary: 'MP3, FLAC, WAV und die anderen – und was die Wiedergabe einer Datei verhindert.',
    group: 'Grundlagen',
    body: `Eine Musikdatei ist aufgenommener Klang, der als Zahlen gespeichert und auf eine bestimmte Weise verpackt wurde. Diese Verpackung nennt man Format, und die Buchstaben am Ende des Dateinamens verraten meist, welches es ist: .mp3, .m4a, .flac und so weiter.

## Zwei Familien von Formaten

- **Verlustbehaftete** Formate wie MP3 und AAC (meist in .m4a-Dateien) machen Dateien deutlich kleiner, indem sie Details weglassen, die den meisten Hörern kaum auffallen. Die meiste Musik, die in den letzten zwanzig Jahren gekauft oder von CDs gerippt wurde, liegt in einem dieser Formate vor.
- **Verlustfreie** Formate wie FLAC, WAV und AIFF bewahren jedes Detail der Originalaufnahme. Die Dateien sind größer, aber es wurde nichts weggelassen.

## Was Universal Jukebox abspielt

Universal Jukebox spielt MP3, M4A und AAC, FLAC, WAV und AIFF ab. Ogg- und Opus-Dateien werden ebenfalls abgespielt, sofern dein Gerät sie unterstützt – das tun die meisten, aber nicht alle.

Die App hat keine eigenen Decoder: Sie nutzt die in dein Gerät eingebaute Audiowiedergabe. Deshalb kann die obige Liste von Gerät zu Gerät leicht abweichen.

## Warum ein Titel nicht abspielt

- **Er ist kopiergeschützt.** Titel, die mit Kopierschutz verkauft wurden (zum Beispiel ältere iTunes-Käufe mit der Endung .m4p), und Songs, die über ein Streaming-Abo heruntergeladen wurden, lassen sich nur mit der App des Shops oder Dienstes abspielen. Kein anderer Player kann sie öffnen.
- **Nichts auf deinem Gerät kann ihn dekodieren.** Dateien im Format Windows Media Audio (.wma), Monkey’s Audio (.ape) und WavPack (.wv) können nicht abgespielt werden. Universal Converter kann WMA- und APE-Dateien direkt auf deinem Gerät in Formate umwandeln, die diese App abspielt.
- **Es ist ein Hörbuch.** Das Hörbuchformat .m4b wird nicht abgespielt.
- **Es ist gar keine Aufnahme.** Eine MIDI-Datei (.mid) enthält Anweisungen – welche Noten wann gespielt werden – statt aufgenommenen Klangs, es gibt also nichts zu hören.
- **Die Datei ist beschädigt**, zum Beispiel ein Download, der mittendrin abgebrochen ist.

## Den Grund erfahren

Standardmäßig werden Titel, die sich nicht abspielen lassen, stillschweigend übersprungen. Wenn du lieber wissen möchtest, warum, setze in „Diese App anpassen“ unter „Mitteilungen“ ein Häkchen bei **Fehlermeldungen anzeigen**. Die App nennt dann jede Datei, die sie nicht abspielen konnte, und was damit nicht stimmte.`,
  },
  {
    id: 'tags-and-artwork',
    title: 'Tags und Cover: woher deine Mediathek kommt',
    summary: 'Wie die App Interpret, Album und Cover jedes Titels kennt.',
    group: 'Grundlagen',
    body: `Universal Jukebox schlägt deine Musik nirgendwo nach. Alles, was du in der Mediathek siehst – Titel, Interpreten, Alben, Titelnummern, Jahre, Genres und Cover –, wird aus deinen eigenen Dateien gelesen.

## Was Tags sind

Die meisten Musikdateien tragen ein kleines Etikett in sich, die sogenannten Tags. Tags enthalten Angaben zur Aufnahme: den Titel des Songs, den Interpreten, das Album, die Titel- und CD-Nummer, das Jahr, das Genre und oft ein Bild des Albumcovers. Geschrieben werden sie von dem, was die Datei erstellt hat – dem Shop, bei dem du sie gekauft hast, dem Programm, das die CD gerippt hat, oder einem Tag-Editor.

Die App liest die gängigen Tag-Arten von MP3-, M4A-, FLAC- und Ogg-Dateien. Beim Einlesen wird nur der Teil jeder Datei gelesen, in dem die Tags stehen, nicht der ganze Song – so ist selbst eine große Mediathek schnell eingelesen.

## Wenn Tags fehlen oder falsch sind

- **Eine Datei ohne Tags** wird mit ihrem Dateinamen angezeigt, wobei eine vorangestellte Titelnummer entfernt wird. Die App errät keinen Interpreten aus dem Dateinamen, denn eine falsche Vermutung ist schlimmer als ein leeres Feld.
- **Ein in zwei geteiltes Album** bedeutet meist, dass seine Titel uneinheitlich getaggt wurden – zum Beispiel mit zwei verschiedenen Schreibweisen des Interpreten.
- **Ein fehlendes Cover** kann bedeuten, dass das Bild nie in den Dateien gespeichert wurde oder dass es in einem späteren Titel statt im ersten steckt.

## Aufräumen

**Mediathek aufräumen** in „Diese App anpassen“ unter „Deine Mediathek“ sucht nach zwei Dingen: Covern, die bereits auf deinem Gerät liegen, aber nicht verwendet wurden (ein Bild mit einem typischen Cover-Namen wie cover.jpg neben den Titeln oder ein Bild in einem späteren Titel), und Platten, die durch uneinheitliche Tags in zwei geteilt wurden. Jeder Vorschlag wird dir mit dem Bild angezeigt, das verwendet würde, und nichts ändert sich, bevor du auf die Schaltfläche tippst.

Alles, worüber sie sich nicht sicher sein kann, lehnt die Funktion bewusst ab. Zwei gleichnamige Alben in verschiedenen Ordnern oder ein Ordner mit zwei verschiedenen Alben bleiben unverändert.

## Deine Dateien werden nie verändert

Das Aufräumen korrigiert nur die Mediathek in der App. Es schreibt keine Tags um, benennt keine Dateien um und verschiebt nichts, und deine Korrekturen werden nach einem erneuten Einlesen automatisch wieder angewendet.`,
  },
  {
    id: 'where-your-music-lives',
    title: 'Wo deine Musik liegt',
    summary: 'Ordner, Smartphones und erneutes Einlesen – und warum ein Browser erneut fragen kann.',
    group: 'So funktioniert es',
    body: `Universal Jukebox ist kein Streamingdienst und hat keine eigene Musik. Die App spielt Dateien ab, die bereits auf deinem Gerät liegen oder auf einem Laufwerk, auf das dein Gerät zugreifen kann. Sie lädt sie nie hoch, verschiebt sie nicht und bearbeitet sie nicht.

## Musik hinzufügen

Öffne das Menü und wähle **Deine gesamte Mediathek**. Dort kannst du einen Ordner hinzufügen, neu einlesen oder einen Ordner entfernen. Ein hinzugefügter Ordner ergänzt deine Mediathek, statt sie zu ersetzen, und beim Entfernen verschwinden nur die Titel dieses Ordners. Wie Ordner funktionieren, hängt davon ab, wo du die App nutzt:

- **Chrome und Edge** können sich den gewählten Ordner merken. Wenn du wiederkommst, wirst du eventuell einmal gebeten, den Zugriff mit einem Tippen zu bestätigen.
- **Firefox und Safari** können die Berechtigung, einen Ordner zu lesen, nicht über Besuche hinweg behalten, daher wählst du den Ordner jedes Mal neu. Mediathek, Cover und Einstellungen bleiben trotzdem erhalten, sodass nichts erneut gelesen werden muss.
- **Die iPhone-App** hat einen eigenen Ordner namens Universal Jukebox in der Dateien-App. Alles, was du dort hineinkopierst, per AirDrop sendest oder speicherst, wird Teil deiner Mediathek. Du kannst auch weitere Ordner hinzufügen und die Songs aus der Musik-Mediathek deines iPhones abspielen, die auf dem Gerät gespeichert sind, etwa solche, die von einem Computer synchronisiert wurden.
- **Die Android-App** bittet dich, jeden Ordner einmal in der Systemauswahl zu wählen, und Android merkt sich die Berechtigung.

## Neu einlesen

Die App bemerkt nicht von selbst, wenn Dateien hinzukommen oder verschwinden. Nachdem du außerhalb der App Musik hinzugefügt oder gelöscht hast, wähle **Neu einlesen**. Beim erneuten Einlesen werden neue Titel aufgenommen, verschwundene entfernt und deine Aufräum-Korrekturen beibehalten.

## Titel aus der Musik-Mediathek des iPhones

Titel, die du von einem Computer auf das iPhone synchronisierst, können abgespielt werden. Beim ersten Abspielen legt die App eine Arbeitskopie in einem begrenzten Speicherbereich auf dem Gerät an. Titel, die über ein Apple-Music-Abo heruntergeladen wurden, und Titel, die in iCloud, aber nicht auf dem Gerät liegen, kann keine andere App abspielen; die App teilt dir mit, wie viele sie auslassen musste.

## Was die App speichert

Die App speichert auf deinem Gerät einen Katalog deiner Mediathek – Titel, Interpreten, Alben und kleine Kopien der Cover –, damit sie beim nächsten Mal schnell startet. Dieser Katalog wird weder gesichert noch zwischen Geräten geteilt: Jedes Gerät erstellt seinen eigenen. Wenn du in einem Browser die Daten dieser Website löschst, wird der Katalog gelöscht, aber nie deine Musik. Deine Regale, Wünsche und Einstellungen lassen sich sichern: siehe „Deine Musik sicher aufbewahren“.`,
  },
  {
    id: 'cloud-and-streaming',
    title: 'Musik in der Cloud oder bei einem Streamingdienst',
    summary: 'Deine eigenen Dateien im Cloud-Speicher: ja. Spotify, Apple Music und Co.: nein.',
    group: 'Grundlagen',
    body: `Universal Jukebox spielt Musikdateien ab, die du besitzt. Ob die App Musik aus der Cloud abspielen kann, hängt davon ab, wem die Dateien gehören.

## Streamingdienste: nein

Spotify, Apple Music, YouTube Music, Amazon Music, Tidal und Deezer lassen sich in Universal Jukebox nicht abspielen – und auch in keinem anderen Player. Ihre Songs, selbst die zum Offline-Hören heruntergeladenen, sind so gesperrt, dass nur die eigene App des Dienstes sie öffnen kann. Das ist Teil der Vereinbarung des Dienstes mit den Plattenfirmen, und keine App kann das umgehen.

Songs, die du als Dateien gekauft hast, sind etwas anderes. Musik aus dem iTunes Store, von Bandcamp oder Qobuz oder von deinen eigenen CDs kopierte Musik gehört dir, und du kannst sie überall abspielen, auch in Universal Jukebox.

## Deine eigenen Dateien im Cloud-Speicher: ja

Liegen deine Musikdateien in iCloud Drive, Proton Drive, Google Drive, Dropbox oder OneDrive, kann Universal Jukebox sie abspielen:

1. Auf einem iPhone oder iPad muss der Cloud-Dienst in der Dateien-App erscheinen. Unter Android muss er in der Ordnerauswahl erscheinen.
2. Wähle auf dem ersten Bildschirm **Ein Musikordner** oder in „Diese App anpassen“ **Ordner hinzufügen**, und wähle deinen Musikordner in der Cloud aus.
3. Nachdem du dort Songs hinzugefügt oder entfernt hast, durchsuche deine Musik in „Diese App anpassen“ erneut.

Songs, die nur in der Cloud liegen, müssen erst auf dein Gerät geladen werden, bevor sie abgespielt werden können. Sorge also dafür, dass der Ordner geladen bleibt, wenn du ohne Verbindung hören möchtest. Leg dazu in der Dateien-App den Finger auf den Ordner und wähle **Geladen lassen**, sofern dein Cloud-Dienst das anbietet.

## Musik auf einem Computer

Synchronisiere sie mit dem Finder oder der Musik-App auf dem Computer auf dein iPhone oder iPad, und wähle dann **Meine Apple Music-Mediathek**. Oder kopiere die Dateien in den Jukebox-Ordner: Dateien › Auf meinem iPhone › Jukebox. Unter Android kopierst du sie in einen Ordner auf dem Smartphone und wählst diesen Ordner.`,
  },
  {
    id: 'keeping-your-music-safe',
    title: 'Deine Musik sicher aufbewahren',
    summary: 'Deine Musik in deiner eigenen Cloud und eine Sicherung deiner Regale.',
    group: 'So funktioniert es',
    body: `Universal Jukebox lädt deine Musik nie hoch – und kann sie deshalb auch nicht verlieren. Deine Musik ist nur so sicher wie der Ort, an dem du sie aufbewahrst. Ein verlorenes oder kaputtes Smartphone sollte deine Sammlung nicht mitnehmen, also bewahre eine Kopie woanders auf.

## Deine Musik in deiner eigenen Cloud

Jeder Cloud-Speicher, den du bereits nutzt, eignet sich: Proton Drive, iCloud Drive, Google Drive, OneDrive oder ein Computer, den du sicherst. Auf deinem Smartphone:

1. Leg deinen Musikordner in deinen Cloud-Speicher.
2. Mach den Ordner in der App dieses Dienstes offline verfügbar, damit die Songs auf dem Smartphone gespeichert sind und ohne Verbindung abgespielt werden. Songs, die nur online liegen, können nicht abgespielt werden.
3. Öffne in Jukebox das Menü, wähle **Deine gesamte Mediathek** und füge den Ordner hinzu. Auf einem iPhone muss der Cloud-Dienst in der Dateien-App erscheinen, unter Android in der Ordnerauswahl.

Wähle **Neu einlesen**, nachdem du in der Cloud Songs hinzugefügt oder entfernt hast.

## Sichern, was du in Jukebox angelegt hast

Deine Regale, deine Wünsche, deine Einstellungen und alle Songtext-Dateien, die du hinzugefügt hast, gibt es nur in der App. Um sie zu behalten, öffne **Diese App anpassen** und dann **Sicherung**:

- **Sicherungsdatei speichern** erstellt eine kleine Datei, die du überall aufbewahren kannst. Ein Konto ist nicht nötig. In den Smartphone-Apps wird sie im Ordner „Dokumente“ der App gespeichert, und du kannst sie in der Dateien-App verschieben.

## Playlists aus einem anderen Player

Wähle auf der Seite mit den Regalen **Playlist importieren** und dann eine M3U- oder M3U8-Datei. Die Songs darin kommen in ein Regal mit demselben Namen, sofern sie in deiner Mediathek sind. Die anderen werden aufgelistet. Importierst du die Datei erneut, nachdem du sie hinzugefügt hast, werden die Lücken gefüllt.

Um ein Regal in einem anderen Player zu nutzen, wähle **Bearbeiten** und dann **Als Playlist sichern** und lege die Datei in deinen Musikordner.

## Auf einem neuen Smartphone

Kopiere deine Musik hinüber oder mach sie offline verfügbar, füge den Ordner hinzu und warte, bis die Mediathek geladen ist. Stelle dann deine Sicherung wieder her. Deine Einstellungen werden durch die der Sicherung ersetzt. Deren Regale und Wünsche kommen zu deinen hinzu, und nichts wird entfernt.

Songs werden anhand von Titel, Interpret und Album wiedergefunden, sodass ein Regal zurückkommt, obwohl die Dateien neue Kopien sind. Ein Song, der noch nicht in deiner Mediathek ist, wird ausgelassen. Stelle nach dem Hinzufügen weiterer Musik noch einmal wieder her, um ihn zurückzuholen.`,
  },
  {
    id: 'between-songs',
    title: 'Überblendungen, Ein- und Ausblenden und Pausen zwischen Titeln',
    summary: 'Was Überblenden und lückenlose Wiedergabe bedeuten, und was zwischen zwei Titeln passiert.',
    group: 'So funktioniert es',
    body: `Was in den ein, zwei Sekunden zwischen zwei Titeln passiert, verändert erstaunlich stark, wie sich ein Album anfühlt. Ein paar Begriffe sind nützlich.

## Die Begriffe

- **Eine Pause** ist die Stille, die ein Player zwischen zwei Titeln lassen kann. Auf den meisten Alben fällt sie nicht auf, aber bei einem Live-Album oder einem durchgehenden Mix zerreißt sie die Musik.
- **Lückenlose Wiedergabe** (gapless) bedeutet, dass ein Titel ohne zusätzliche Stille in den nächsten übergeht – so, wie das Album gedacht ist.
- **Eine Überblendung** (Crossfade) lässt das Ende eines Songs und den Anfang des nächsten überlappen: Der erste wird leiser, während der zweite lauter wird, sodass nie Stille entsteht.
- **Ein- oder Ausblenden** lässt einen einzelnen Song am Anfang aus der Stille ansteigen oder am Ende in die Stille abklingen.

## Was Universal Jukebox macht

**Titel desselben Albums** gehen mit einer kurzen, sanften Überblendung direkt ineinander über. Der neue Titel wird erst lauter, während der alte leiser wird – der Übergang ist also fließend, statt dass zwei Songs gleichzeitig laut spielen.

**Wenn der nächste Titel auf einer anderen Platte ist**, werden die beiden standardmäßig ebenfalls überblendet, während im Bild ein Player hinausgleitet und der nächste hereingleitet. Wenn du lieber einen klaren Schnitt möchtest, setze in „Diese App anpassen“ ein Häkchen bei **Keine Überblendung zwischen Platten**: Die Nadel hebt sich, es folgt ein Moment der Stille, und sie setzt auf der nächsten Platte auf.

**Einblenden** und **Ausblenden** in „Diese App anpassen“ unter „Ton“ fügen am Anfang oder Ende jedes Titels eine Blende von bis zu acht Sekunden hinzu, auch beim letzten Song eines Albums. Beide sind aus, bis du sie einstellst. Auf einem Gerät, auf dem die App die Lautstärke nicht steuern kann, sind Blenden nicht verfügbar, und „Diese App anpassen“ weist darauf hin.

## Die Animation ist davon getrennt

Die Plattenwechsel-Animation und wie oft sie erscheint, betrifft das Bild und seinen Soundeffekt, nicht die Musik. Wenn du die Animation ausschaltest, entstehen keine Pausen: Titel desselben Albums gehen weiterhin ineinander über.`,
  },
  {
    id: 'lyrics',
    title: 'Songtexte: woher die Worte kommen',
    summary: 'Zuerst die Texte in deinen Dateien oder daneben, dazu eine optionale Online-Suche.',
    group: 'So funktioniert es',
    body: `Tippe unter „Läuft gerade“ auf **Textblatt anzeigen**, um den Text des laufenden Songs zu sehen. Er kann aus zwei Quellen stammen, immer in dieser Reihenfolge.

## 1. Deine eigene Datei

Viele Musikdateien enthalten den Songtext in ihren Tags, eingetragen vom Shop, einem Ripping-Programm oder einem Tag-Editor. Die App sieht zuerst dort nach. Das funktioniert ohne Internetverbindung, und weil es deine eigene Datei ist, hat es immer Vorrang vor allem, was online gefunden wird.

Eine Textdatei neben einem Song wird ebenfalls gelesen, wenn sie den Namen des Songs trägt und auf **.lrc** endet: *Song.mp3* und *Song.lrc*. Sie wird beim Durchsuchen des Ordners eingelesen. Durchsuche deine Musik also erneut, nachdem du Textdateien hinzugefügt hast. Eine Textdatei, die du im Songtext-Bereich zu einem einzelnen Song hinzufügst, hat Vorrang vor beiden.

## Welche Songs Texte haben

Eine kleine Sprechblase nach dem Namen eines Songs bedeutet, dass sein Text angezeigt werden kann: aus der Datei, aus einer Songtextdatei oder aus einer früheren Online-Suche. Ein Album zeigt sie, wenn mindestens einer seiner Songs einen Text hat. Eine bereits vorhandene Mediathek prüft die App im Hintergrund, Song für Song, daher können die Sprechblasen bei einer großen Mediathek ein paar Minuten brauchen.

## Songtexte für die ganze Mediathek

Haben deine Dateien keine Texte, kann ein kostenloses Programm für Computer namens **LRCGET** sie für einen ganzen Ordner auf einmal holen, entweder als .lrc-Dateien neben deinen Songs oder direkt in die Songs geschrieben. Der Artikel **Songtexte für die ganze Mediathek mit LRCGET** zeigt Schritt für Schritt, wie es geht.

## 2. Eine Online-Suche, nur wenn du sie einschaltest

Auf iPhone und iPad gibt es keine Online-Suche: Füge stattdessen Textdateien wie oben beschrieben hinzu. Anderswo gilt: Hat ein Song keinen eigenen Text, kann die App bei lrclib.net nachfragen, einer kostenlosen, von einer Community gepflegten Sammlung von Songtexten. Diese Funktion ist **aus**, bis du in „Diese App anpassen“ unter „Songtexte“ ein Häkchen bei **Fehlende Songtexte online suchen** setzt.

Ist sie eingeschaltet, sendet die Suche nach einem Song nur Interpret, Titel, Album und Länge, direkt von deinem Gerät an lrclib.net. Nichts weiter über dich, dein Gerät oder deine Mediathek wird gesendet, und die Anfrage läuft nicht über UNI·SIM. Die Antwort wird auf deinem Gerät gespeichert, sodass jeder Song nur einmal abgefragt wird. Wurde kein Text gefunden, versucht es die App eventuell nach einigen Tagen erneut. „Diese App anpassen“ zeigt, wie viele Songs abgefragt wurden, und bietet eine Schaltfläche, um alle zu vergessen.

Da die Sammlung von Freiwilligen erstellt wird, kann ein Text gelegentlich ungenau oder leicht verschoben sein.

## Songtexte, die der Musik folgen

Manche Songtexte haben am Anfang jeder Zeile eine Zeitmarke. Man spricht von synchronisierten Songtexten, oft in einem Format namens LRC. Damit folgt die Textanzeige dem Song während der Wiedergabe, und ein Tippen auf eine Zeile springt an diese Stelle im Song. Texte ohne Zeitmarken werden als normaler Text angezeigt.

Bei synchronisierten Texten laufen die Worte beim Singen auch rund um die sich drehende Platte. Wenn du sie dort nicht haben möchtest, setze in „Diese App anpassen“ unter „Songtexte“ das Häkchen bei **Kein Songtext rund um die Platte**. An derselben Stelle zeigt **Songtext auf dem Sperrbildschirm** die gerade gesungene Zeile in den Musiksteuerelementen deines Smartphones.`,
  },
  {
    id: 'lyrics-with-lrcget',
    title: 'Songtexte für die ganze Mediathek mit LRCGET',
    summary: 'Ein kostenloses Programm für deinen Computer, das die Texte für alle Songs auf einmal findet.',
    group: 'So funktioniert es',
    body: `**LRCGET** ist ein kostenloses Programm für Windows, Mac und Linux, das die Texte für alle Songs in einem Musikordner in einem Durchgang sucht. Es stammt von den Machern von lrclib.net, einer kostenlosen, von einer Community gepflegten Sammlung von Songtexten, nicht von UNI·SIM. Lade es unter **github.com/tranxuanthang/lrcget/releases** herunter.

## Die Texte holen

1. Öffne LRCGET und wähle den Ordner, in dem deine Musik liegt. Das Programm liest den Ordner ein und listet deine Songs auf.
2. Klicke auf **Download all lyrics** (alle Texte herunterladen), wähle die Songs aus, für die Texte geholt werden sollen, und lass das Häkchen bei **Synced lyrics (.lrc)** gesetzt.
3. Klicke auf **Download**. LRCGET speichert neben jedem Song, für den es einen Text findet, eine .lrc-Datei: *Song.mp3* und *Song.lrc*.

Spielt Universal Jukebox diesen Ordner direkt ab, durchsuche deine Musik in „Diese App anpassen“ erneut, und die Texte sind da.

## Die Texte in die Songs schreiben

Eine .lrc-Datei reist nur mit einem Song mit, wenn der ganze Ordner mitkommt. Gelangt deine Musik über die Musik-App oder den Finder auf dein iPhone oder iPad, werden nur die Musikdateien kopiert. Die Texte müssen also in den Dateien selbst stecken.

1. Öffne in LRCGET die **Settings** und setze unter Experimental ein Häkchen bei **Enable embed lyrics option**. LRCGET warnt, dass dies deine Musikdateien beschädigen könnte. Sichere deine Mediathek deshalb vorher.
2. Klicke erneut auf **Download all lyrics**, setze zusätzlich ein Häkchen bei **Embed into track** und klicke dann auf **Download**.
3. Titel, die schon auf deinem iPhone oder iPad sind, behalten ihre alte Kopie, denn eine normale Synchronisierung überträgt einen geänderten Titel nicht noch einmal. Nimm sie also herunter und spiel sie neu auf: Schließ das Gerät an den Computer an und wähle es im Finder aus (unter Windows in der App „Apple Geräte“).
4. Deaktiviere im Tab **Musik** das Synchronisieren der Musik (oder nur der Interpreten und Alben, die jetzt Liedtexte haben) und synchronisiere. Die Titel werden vom Gerät entfernt.
5. Aktiviere sie wieder und synchronisiere noch einmal. Sie kommen frisch zurück, mit den Liedtexten darin.
6. Tippe in Universal Jukebox in „Diese App anpassen“ auf **Musik-Mediathek meines iPhone aktualisieren** (auf einem iPad auf **Musik-Mediathek meines iPad aktualisieren**).

Wenn du einen Ordner statt der Musik-Mediathek abspielst, kopiere die geänderten Titel erneut hinein und durchsuche den Ordner dann in „Diese App anpassen“ neu.

Songs, die bei Apple Music gekauft oder von dort gestreamt werden, sind geschützt und können von anderen Apps weder verändert noch abgespielt werden. Das funktioniert daher nur mit deinen eigenen Dateien.`,
  },
  {
    id: 'playing-in-the-background',
    title: 'Musik bei ausgeschaltetem Bildschirm',
    summary: 'Wiedergabe im Hintergrund, Steuerung auf dem Sperrbildschirm, Sleep-Timer und mehr.',
    group: 'So funktioniert es',
    body: `Ein Musikplayer muss weiterspielen, wenn das Smartphone in der Tasche steckt. So verhält sich Universal Jukebox, wenn die App nicht im Vordergrund ist.

## Auf dem Smartphone

- **iPhone:** Die App spielt weiter, wenn du das Gerät sperrst oder zu einer anderen App wechselst. Song, Interpret und Cover erscheinen auf dem Sperrbildschirm und im Kontrollzentrum, mit Wiedergabe, Pause und Titelsprung.
- **Android:** Während Musik läuft, zeigt die App eine Wiedergabe-Benachrichtigung mit denselben Steuerelementen an; dadurch kann Android sie bei ausgeschaltetem Bildschirm weiterlaufen lassen. Sie bleibt, bis die Warteschlange endet oder du die App wegwischst. Tasten an Kopfhörern und Bluetooth-Geräten funktionieren ebenfalls.

Die App übernimmt nicht die Audiowiedergabe deines Smartphones. Ein Anruf oder eine andere Musik-App pausiert sie, wie man es erwartet.

## Im Browser oder am Computer

Im Browser erscheint der Song meist in den Mediensteuerelementen deines Computers oder Smartphones, und Medientasten auf der Tastatur funktionieren. Ob ein Browser im Hintergrund weiterspielt, besonders auf dem Smartphone, liegt am Browser. Für zuverlässiges Hören bei ausgeschaltetem Bildschirm nutze die iPhone- oder Android-App.

## Der Sleep-Timer

**Sleep-Timer** unter den runden Schaltflächen bei „Läuft gerade“ beendet die Musik für dich:

1. Tippe darauf, um nacheinander 15, 30, 45 und 60 Minuten und dann Aus einzustellen.
2. Oder halte die Schaltfläche gedrückt, um eine beliebige Dauer bis zu 12 Stunden zu wählen.
3. In der letzten Minute wird die Musik sanft leiser und pausiert dann.

Der Timer läuft auch bei gesperrtem Smartphone weiter.

## Bildschirm eingeschaltet lassen

Wenn du der Platte gern beim Drehen zusiehst, verhindert **Bildschirm an**, dass der Bildschirm dunkler wird oder sich sperrt, solange „Läuft gerade“ geöffnet ist.

## Eine Benachrichtigung pro Song

**Bei jedem neuen Song benachrichtigen** in „Diese App anpassen“ zeigt Song, Interpret und Cover an, sobald ein neuer Song beginnt, während die App nicht im Vordergrund ist. Es wird immer nur eine angezeigt, die vom nächsten Song ersetzt wird, und sie gibt keinen Ton von sich. Die Funktion ist aus, bis du sie einschaltest – und erst dann fragt dein Gerät nach der Berechtigung.`,
  },
  {
    id: 'privacy',
    title: 'Was dein Gerät verlässt',
    summary: 'Nichts wird hochgeladen – und die drei optionalen Abfragen im Einzelnen.',
    group: 'Datenschutz und Sicherheit',
    body: `Universal Jukebox ist so gebaut, dass alles auf deinem eigenen Gerät passiert. Deine Musik wird nie hochgeladen, du brauchst kein Konto, und die App funktioniert ohne Internetverbindung.

## Was auf deinem Gerät bleibt

- **Deine Musikdateien.** Sie werden dort gelesen, wo sie liegen, und nie auf einen Server kopiert.
- **Der Katalog deiner Mediathek**: Titel, Interpreten, Alben, kleine Kopien der Cover und etwaige Aufräum-Korrekturen.
- **Deine Einstellungen, deine Wünsche und die Stelle, an der du aufgehört hast.** Sie bleiben in der App auf diesem Gerät. Angemeldet werden deine Einstellungen aus „Diese App anpassen“ auch in deinem Konto gespeichert (siehe Kein Konto).

Nichts davon verlässt dein Gerät, es sei denn, du erstellst eine Sicherung. Eine Sicherungsdatei landet dort, wo du sie speicherst. Sie enthält deine Einstellungen, Regale, Wünsche und etwaige von dir hinzugefügte Songtexte, benannt nach Titel, Interpret und Album; deine Musik enthält sie nie. Wenn du Jukebox auf zwei Geräten nutzt, hat jedes seine eigene Mediathek.

## Die drei Abfragen

Nur drei Funktionen senden überhaupt etwas über deine Musik, und keine davon tut etwas, bevor du es möchtest. Jede geht direkt von deinem Gerät an den genannten Dienst, ohne Umweg über UNI·SIM, und sendet nur das Aufgeführte.

- **Songtext-Suche** (nicht auf iPhone oder iPad; sonst aus, bis du sie in „Diese App anpassen“ einschaltest): sendet Interpret, Titel, Album und Länge eines Songs an lrclib.net, für Songs ohne eigenen Text.
- **Über diesen Song** (aus, bis du es einschaltest – in „Diese App anpassen“ oder direkt im Bereich selbst): sendet den Songtitel und den Namen des Interpreten an Wikipedia, um anzuzeigen, was Wikipedia darüber schreibt. Antworten werden 90 Tage auf dem Gerät gespeichert, und nach einem Song ohne Artikel wird nach einigen Tagen erneut gefragt.
- **Bild suchen** bei einem Wunsch: sendet die von dir eingegebenen Wörter an Apples iTunes-Suche, und zwar nur, wenn du darauf tippst. Das gewählte Bild wird mit dem Wunsch gespeichert.

Die Antworten der ersten beiden werden auf deinem Gerät gespeichert, sodass ein Song nur einmal abgefragt wird. „Diese App anpassen“ zeigt, wie viele es sind, und lässt dich sie vergessen. Audio verlässt dein Gerät nie.

## Podcasts und Hörbücher

Auf dem Handy liest der Tab Podcasts den Feed jeder Sendung von ihrem eigenen Server und sucht die eingegebenen Wörter in Apples Podcast-Verzeichnis. Der Tab Hörbücher durchsucht die Bücher von LibriVox im Internet Archive (archive.org) und spielt die Kapitel von dort ab. Keiner der beiden sendet etwas über deine Musik. Die Sendungen, denen du folgst, dein Bücherregal und deine Stelle bleiben auf deinem Gerät; angemeldet folgen die Sendungen und deine Stelle darin auch deinem Konto.

## Kein Konto

Nichts in Jukebox erfordert eine Anmeldung, auf keinem Gerät. Bist du auf der Website oder auf deinem Smartphone bereits bei einer UNI·SIM-App angemeldet, erkennt Jukebox dich und setzt deinen Namen in den Titel, und speichert deine Einstellungen aus „Diese App anpassen“ in deinem Konto, damit deine anderen Geräte ihnen folgen (die neueste Änderung gilt). Lautstärke und Pegel, Wachhalten, Song-Benachrichtigungen, die Ansicht der Mediathek und die Tipps bleiben auf jedem Gerät. Abgemeldet speichert Jukebox nichts in einem Konto. Jukebox selbst fordert dich nie zur Anmeldung auf, und die Windows-App hat überhaupt keine Anmeldung. Jukebox zählt nicht, wie oft es geöffnet wird. Die Smartphone- und Windows-Apps senden beim Start nichts (angemeldet holen die Smartphone-Apps deine Einstellungen aus „Diese App anpassen“); die Website vermerkt nur bei angemeldeten Personen einmal, dass sie geöffnet wurde, ohne etwas über deine Musik.

## Berechtigungen

Die App bittet nur dann um Zugriff, wenn eine Funktion ihn braucht: auf einen Ordner, den du wählst, auf die Musik-Mediathek deines iPhones, wenn du diese abspielen möchtest, und auf Benachrichtigungen, wenn du sie einschaltest. Jede dieser Berechtigungen kannst du in den Einstellungen deines Geräts widerrufen.`,
  },
]

export default articles

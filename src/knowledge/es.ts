import type { Article } from './types'

const articles: Article[] = [
  {
    id: 'audio-formats',
    title: 'Formatos de audio, y por qué algunas canciones no se reproducen',
    summary: 'MP3, FLAC, WAV y los demás, y qué impide que un archivo se reproduzca.',
    group: 'Lo básico',
    body: `Un archivo de música es sonido grabado, guardado como números y empaquetado de una manera concreta. Esa manera se llama formato, y las letras al final del nombre del archivo suelen indicar cuál es: .mp3, .m4a, .flac, etc.

## Dos familias de formatos

- Los formatos **con pérdida**, como MP3 y AAC (normalmente en archivos .m4a), hacen que los archivos ocupen mucho menos al eliminar detalles que la mayoría de los oyentes difícilmente notará. Casi toda la música comprada o extraída de CD en los últimos veinte años está en uno de ellos.
- Los formatos **sin pérdida**, como FLAC, WAV y AIFF, conservan todos los detalles de la grabación original. Los archivos ocupan más, pero no se ha descartado nada.

## Qué reproduce Universal Jukebox

Universal Jukebox reproduce MP3, M4A y AAC, FLAC, WAV y AIFF. Los archivos Ogg y Opus también se reproducen cuando tu dispositivo los admite, algo que ocurre en la mayoría, aunque no en todos.

La aplicación no tiene decodificadores propios: se apoya en la reproducción de audio integrada en tu dispositivo. Por eso la lista anterior puede variar ligeramente de un dispositivo a otro.

## Por qué una canción puede no reproducirse

- **Está protegida contra copia.** Las pistas vendidas con protección (por ejemplo, antiguas compras de iTunes con la extensión .m4p) y las canciones descargadas mediante una suscripción de streaming solo pueden reproducirse en la aplicación de la tienda o del servicio. Ningún otro reproductor puede abrirlas.
- **Nada en tu dispositivo puede decodificarla.** Los archivos Windows Media Audio (.wma), Monkey’s Audio (.ape) y WavPack (.wv) no se pueden reproducir. Universal Converter puede convertir los archivos WMA y APE a formatos que esta aplicación reproduce, en tu propio dispositivo.
- **Es un audiolibro.** El formato de audiolibro .m4b no se reproduce.
- **No es una grabación.** Un archivo MIDI (.mid) contiene instrucciones —qué notas tocar y cuándo— en lugar de sonido grabado, así que no hay nada que escuchar.
- **El archivo está dañado**, por ejemplo, una descarga que se interrumpió a medias.

## Ver el motivo

De forma predeterminada, las canciones que no se pueden reproducir se omiten sin avisar. Si prefieres saber por qué, marca **Mostrar los mensajes de error** en Ajustar esta app, apartado Mensajes, y la aplicación indicará cada archivo que no pudo reproducir y qué le ocurría.`,
  },
  {
    id: 'tags-and-artwork',
    title: 'Etiquetas y carátulas: de dónde sale tu biblioteca',
    summary: 'Cómo sabe la aplicación el artista, el álbum y la carátula de cada canción.',
    group: 'Lo básico',
    body: `Universal Jukebox no busca tu música en ningún sitio. Todo lo que ves en la biblioteca —títulos, artistas, álbumes, números de pista, años, géneros y carátulas— se lee de tus propios archivos.

## Qué son las etiquetas

La mayoría de los archivos de música llevan dentro una pequeña ficha, llamada etiquetas. Las etiquetas contienen datos sobre la grabación: el título de la canción, el artista, el álbum, el número de pista y de disco, el año, el género y, a menudo, una imagen de la carátula. Las escribe lo que creó el archivo: la tienda donde lo compraste, el programa que extrajo el CD o un editor de etiquetas.

La aplicación lee los tipos de etiquetas habituales en archivos MP3, M4A, FLAC y Ogg. El análisis lee solo la parte de cada archivo donde se guardan las etiquetas, no la canción entera, así que incluso una biblioteca grande se analiza rápido.

## Cuando las etiquetas faltan o son incorrectas

- **Un archivo sin etiquetas** se muestra con su nombre de archivo, sin el número de pista que pueda llevar al principio. La aplicación no adivina el artista a partir del nombre del archivo, porque una suposición equivocada es peor que un campo vacío.
- **Un disco partido en dos** suele indicar que sus pistas se etiquetaron de forma incoherente; por ejemplo, con el nombre del artista escrito de dos maneras.
- **Una carátula que falta** puede deberse a que la imagen nunca se guardó en los archivos, o a que se guardó en una pista posterior en lugar de en la primera.

## Poner orden

**Ordenar la biblioteca**, en Ajustar esta app, apartado Tu biblioteca, busca dos cosas: carátulas que ya están en tu dispositivo pero no se usaron (una imagen con nombre de carátula, como cover.jpg, junto a las pistas, o una imagen guardada en una pista posterior) y álbumes que unas etiquetas incoherentes han partido en dos. Te muestra cada sugerencia, con la imagen que usaría, y nada cambia hasta que pulses el botón.

Rechaza a propósito todo aquello de lo que no pueda estar seguro. Dos álbumes con el mismo nombre en carpetas distintas, o una carpeta con dos álbumes diferentes, se dejan como están.

## Tus archivos nunca se modifican

Poner orden corrige solo la biblioteca dentro de la aplicación. No reescribe etiquetas, no cambia nombres de archivos ni mueve nada, y tus correcciones se vuelven a aplicar automáticamente tras un nuevo análisis.`,
  },
  {
    id: 'where-your-music-lives',
    title: 'Dónde está tu música',
    summary: 'Carpetas, teléfonos y nuevos análisis, y por qué un navegador puede volver a pedir permiso.',
    group: 'Cómo funciona',
    body: `Universal Jukebox no es un servicio de streaming y no tiene música propia. Reproduce archivos que ya están en tu dispositivo, o en una unidad a la que tu dispositivo puede acceder. La aplicación nunca los sube, los mueve ni los modifica.

## Añadir música

Abre el menú y elige **Tu biblioteca completa**. Desde ahí puedes añadir una carpeta, volver a analizar o quitar una carpeta. Añadir una carpeta amplía tu biblioteca en lugar de sustituirla, y quitar una elimina solo las canciones de esa carpeta. El funcionamiento de las carpetas depende de dónde uses la aplicación:

- **Chrome y Edge** pueden recordar la carpeta que elegiste. Al volver, puede que se te pida confirmar el acceso una vez, con un solo toque.
- **Firefox y Safari** no pueden conservar el permiso para leer una carpeta entre visitas, así que tendrás que elegir la carpeta cada vez. Tu biblioteca, tus carátulas y tus ajustes se siguen recordando, de modo que no hay que volver a leer nada.
- **La aplicación para iPhone** tiene su propia carpeta, llamada Universal Jukebox, en la app Archivos. Todo lo que copies, envíes por AirDrop o guardes en ella pasa a formar parte de tu biblioteca. También puedes añadir otras carpetas y reproducir las canciones de la biblioteca de Música del iPhone que estén guardadas en el teléfono, como las sincronizadas desde un ordenador.
- **La aplicación para Android** te pide que elijas cada carpeta una vez en el selector del sistema, y Android recuerda el permiso.

## Volver a analizar

La aplicación no detecta por sí sola cuándo aparecen o desaparecen archivos. Después de añadir o borrar música fuera de la aplicación, elige **Volver a escanear**. Un nuevo análisis incorpora las canciones nuevas, quita las que ya no están y conserva las correcciones que hayas hecho al poner orden.

## Canciones de la biblioteca de Música del iPhone

Se pueden reproducir las canciones sincronizadas con el iPhone desde un ordenador. La primera vez que suena una, la aplicación crea una copia de trabajo en un espacio limitado del teléfono. Las canciones descargadas con una suscripción a Apple Music, y las que están en iCloud pero no en el teléfono, no puede reproducirlas ninguna otra aplicación; la aplicación te indica cuántas ha tenido que dejar fuera.

## Qué guarda la aplicación

La aplicación guarda en tu dispositivo un catálogo de tu biblioteca —títulos, artistas, álbumes y copias pequeñas de las carátulas— para abrirse rápido la próxima vez. Ese catálogo no se comparte entre dispositivos: cada dispositivo crea el suyo. Borrar los datos de este sitio en un navegador borra el catálogo, pero nunca tu música. Puedes hacer una copia de seguridad de tus estantes, peticiones y ajustes: consulta «Mantener tu música a salvo».`,
  },
  {
    id: 'cloud-and-streaming',
    title: 'Música en la nube o en un servicio de streaming',
    summary: 'Tus propios archivos en la nube, sí. Spotify, Apple Music y similares, no.',
    group: 'Lo básico',
    body: `Universal Jukebox reproduce archivos de música que tú tienes. Que pueda reproducir música en la nube depende de quién sea el dueño de esos archivos.

## Servicios de streaming: no

Spotify, Apple Music, YouTube Music, Amazon Music, Tidal y Deezer no se pueden reproducir en Universal Jukebox, ni tampoco en ningún otro reproductor. Sus canciones, incluso las descargadas para escucharlas sin conexión, están bloqueadas para que solo la propia app del servicio pueda abrirlas. Forma parte del acuerdo del servicio con las discográficas, y ninguna aplicación puede saltárselo.

Las canciones que compraste como archivos son otra cosa. La música comprada en el iTunes Store, Bandcamp o Qobuz, o copiada de tus propios CD, es tuya y puedes reproducirla en cualquier parte, también en Universal Jukebox.

## Tus propios archivos en la nube: sí

Si tus archivos de música están en iCloud Drive, Proton Drive, Google Drive, Dropbox u OneDrive, Universal Jukebox puede reproducirlos:

1. En un iPhone o iPad, el servicio en la nube tiene que aparecer en la app Archivos. En Android, tiene que aparecer en el selector de carpetas.
2. En la primera pantalla, elige **Una carpeta de música**, o **Añadir una carpeta** en Ajustar esta app, y selecciona tu carpeta de música en la nube.
3. Después de añadir o quitar canciones allí, vuelve a explorar tu música en Ajustar esta app.

Las canciones que solo están en la nube tienen que descargarse en tu dispositivo antes de poder sonar, así que mantén la carpeta descargada si quieres escuchar sin conexión. En la app Archivos, mantén pulsada la carpeta y elige **Mantener descargado**, si tu servicio en la nube lo ofrece.

## Música en un ordenador

Sincronízala con tu iPhone o iPad desde el Finder o la app Música del ordenador y, después, elige **Mi biblioteca de Apple Music**. O copia los archivos en la carpeta Jukebox: Archivos › En mi iPhone › Jukebox. En Android, cópialos en una carpeta del teléfono y elige esa carpeta.`,
  },
  {
    id: 'keeping-your-music-safe',
    title: 'Mantener tu música a salvo',
    summary: 'Tu música en tu propia nube, y una copia de seguridad de tus estantes.',
    group: 'Cómo funciona',
    body: `Universal Jukebox nunca sube tu música, así que tampoco puede perderla. Tu música está tan segura como el lugar donde la guardes. Un teléfono perdido o averiado no debería llevarse tu colección consigo, así que guarda una copia en otro sitio.

## Guarda tu música en tu propia nube

Sirve cualquier almacenamiento en la nube que ya uses: Proton Drive, iCloud Drive, Google Drive, OneDrive o un ordenador del que hagas copias de seguridad. En el teléfono:

1. Pon tu carpeta de música en tu almacenamiento en la nube.
2. En la aplicación de ese servicio, haz que la carpeta esté disponible sin conexión, para que las canciones se guarden en el teléfono y suenen sin conexión. Las canciones que solo están en línea no se pueden reproducir.
3. En Jukebox, abre el menú, elige **Tu biblioteca completa** y añade la carpeta. En un iPhone, el servicio en la nube tiene que aparecer en la app Archivos; en Android, en el selector de carpetas.

Después de añadir o quitar canciones en la nube, elige **Volver a escanear**.

## Haz una copia de seguridad de lo que has creado en Jukebox

Tus estantes, tus peticiones, tus ajustes y los archivos de letras que hayas añadido solo existen en la aplicación. Para conservarlos, abre **Ajustar esta app** y luego **Copia de seguridad**:

- **Guardar un archivo de copia de seguridad** crea un único archivo pequeño que puedes guardar donde quieras. No hace falta ninguna cuenta. En las aplicaciones para teléfono se guarda en la carpeta Documentos de la aplicación, y puedes moverlo desde la app Archivos.

## Playlists de otro reproductor

En la página de los estantes, elige **Importar una playlist** y selecciona un archivo M3U o M3U8. Sus canciones van a un estante con el mismo nombre, si están en tu biblioteca. Las que no están aparecen en una lista, y al importar el archivo otra vez después de añadirlas se completan los huecos.

Para usar un estante en otro reproductor, elige **Editar** y luego **Guardar como playlist**, y deja el archivo en tu carpeta de música.

## En un teléfono nuevo

Copia tu música o haz que esté disponible sin conexión, añade la carpeta y espera a que se cargue la biblioteca. Después, restaura tu copia de seguridad. Tus ajustes se sustituyen por los de la copia. Sus estantes y peticiones se suman a lo que ya tienes, y no se quita nada.

Las canciones se vuelven a encontrar por su título, artista y álbum, así que un estante vuelve aunque los archivos sean copias nuevas. Una canción que aún no esté en tu biblioteca se queda fuera. Restaura otra vez después de añadir más música para recuperarla.`,
  },
  {
    id: 'between-songs',
    title: 'Fundidos encadenados, fundidos y pausas entre canciones',
    summary: 'Qué significan fundido encadenado y reproducción sin pausas, y qué ocurre entre pistas.',
    group: 'Cómo funciona',
    body: `Lo que ocurre en el segundo o dos que hay entre canciones cambia sorprendentemente la forma en que se vive un álbum. Conviene conocer algunos términos.

## Los términos

- **Una pausa** es el silencio que un reproductor puede dejar entre dos pistas. En la mayoría de los álbumes pasa desapercibida, pero en un disco en directo o una mezcla continua rompe la música.
- **La reproducción sin pausas** (gapless) consiste en pasar de una pista a la siguiente sin añadir silencio, tal como el álbum se concibió para escucharse.
- **Un fundido encadenado** (crossfade) superpone el final de una canción con el principio de la siguiente: la primera baja mientras la segunda sube, de modo que nunca hay silencio.
- **Un fundido de entrada o de salida** hace que una canción suba desde el silencio al empezar, o baje hasta el silencio al terminar.

## Qué hace Universal Jukebox

**Las canciones de un mismo álbum** se enlazan directamente con un fundido encadenado corto y suave. La canción que llega solo sube a medida que baja la que se va, así que la unión es fluida y no suenan dos canciones fuertes a la vez.

**Cuando la siguiente canción es de otro disco**, las dos también se funden de forma predeterminada, mientras en la imagen un reproductor sale deslizándose y entra el siguiente. Si prefieres un corte limpio, marca **Sin fundido encadenado entre discos** en Ajustar esta app: la aguja se levanta, hay un momento de silencio y cae sobre el siguiente disco.

**Fundido de entrada** y **Fundido de salida**, en Ajustar esta app, apartado Sonido, añaden un fundido de hasta ocho segundos al principio o al final de cada pista, incluida la última canción de un álbum. Ambos están desactivados hasta que los ajustes. En un dispositivo que no permite a la aplicación controlar el volumen, los fundidos no están disponibles, y la página Ajustar esta app lo indica.

## La animación es independiente

La animación de cambio de disco, y la frecuencia con que aparece, afecta a la imagen y a su efecto de sonido, no a la música. Desactivar la animación no añade pausas: las canciones de un mismo álbum siguen enlazándose.`,
  },
  {
    id: 'lyrics',
    title: 'Letras: de dónde salen las palabras',
    summary: 'Primero las letras de tus archivos o guardadas junto a ellos, y una búsqueda en línea opcional.',
    group: 'Cómo funciona',
    body: `Pulsa **Mostrar la hoja de letras** en la pantalla Reproduciendo para ver la letra de la canción que está sonando. Puede venir de dos sitios, siempre en este orden.

## 1. Tu propio archivo

Muchos archivos de música llevan la letra dentro de sus etiquetas, puesta ahí por la tienda, un programa de extracción o un editor de etiquetas. La aplicación mira ahí primero. Esto funciona sin conexión a Internet y, como se trata de tu propio archivo, siempre tiene preferencia sobre lo que se encuentre en línea.

También lee un archivo de letra guardado junto a una canción, siempre que tenga el nombre de la canción y termine en **.lrc**: *Cancion.mp3* y *Cancion.lrc*. Se lee al explorar la carpeta, así que, después de añadir archivos de letras, vuelve a explorar tu música. Un archivo de letra que añadas a una canción desde el panel de letras tiene prioridad sobre ambos.

## Qué canciones tienen letra

Un pequeño bocadillo junto al nombre de una canción indica que su letra se puede mostrar: desde el archivo, desde un archivo de letra o gracias a una búsqueda en línea anterior. Un álbum lo muestra cuando al menos una de sus canciones tiene letra. La app revisa en segundo plano una biblioteca que ya tenías, canción por canción, así que en una biblioteca grande los bocadillos pueden tardar unos minutos en aparecer.

## Letras para toda tu biblioteca

Si tus archivos no tienen letras, un programa gratuito para ordenador llamado **LRCGET** puede descargarlas para una carpeta entera de una vez, ya sea como archivos .lrc junto a tus canciones o escritas dentro de las propias canciones. El artículo **Letras para toda tu biblioteca, con LRCGET** explica cómo hacerlo, paso a paso.

## 2. Una búsqueda en línea, solo si la activas

En iPhone y iPad no hay búsqueda en línea: añade archivos de letras como se explica arriba. En los demás casos, si una canción no tiene letra propia, la aplicación puede consultar lrclib.net, una colección de letras gratuita mantenida por una comunidad. Esta opción está **desactivada** hasta que marques **Buscar en internet las letras que falten** en Ajustar esta app, apartado Letras.

Cuando está activada, buscar una canción envía solo su artista, título, álbum y duración, directamente desde tu dispositivo a lrclib.net. No se envía nada más sobre ti, tu dispositivo o tu biblioteca, y la solicitud no pasa por UNI·SIM. La respuesta se guarda en tu dispositivo, de modo que cada canción se consulta una sola vez. Si no se encontró letra, la aplicación puede volver a intentarlo al cabo de unos días. La página Ajustar esta app muestra cuántas canciones se han consultado, con un botón para olvidarlas todas.

Como la colección la escriben voluntarios, alguna letra puede ser inexacta o ir algo desfasada.

## Letras que siguen la música

Algunas letras incluyen una marca de tiempo al principio de cada línea. Se llaman letras sincronizadas y suelen estar en un formato llamado LRC. Con ellas, el panel de letras sigue la canción mientras suena, y al tocar una línea se salta a ese momento de la canción. Las letras sin marcas de tiempo se muestran como texto normal.

Con las letras sincronizadas, las palabras también aparecen alrededor del disco que gira a medida que se cantan. Si prefieres no verlas ahí, marca **Sin letra alrededor del disco** en Ajustar esta app, apartado Letras. En el mismo sitio, **Letra en la pantalla de bloqueo** muestra la línea que se está cantando en los controles de música del teléfono.`,
  },
  {
    id: 'lyrics-with-lrcget',
    title: 'Letras para toda tu biblioteca, con LRCGET',
    summary: 'Un programa gratuito para tu ordenador que encuentra de una vez la letra de todas tus canciones.',
    group: 'Cómo funciona',
    body: `**LRCGET** es un programa gratuito para Windows, Mac y Linux que busca de una sola vez la letra de todas las canciones de una carpeta de música. Lo hacen los responsables de lrclib.net, una colección de letras gratuita mantenida por una comunidad, no UNI·SIM. Descárgalo de **github.com/tranxuanthang/lrcget/releases**.

## Descargar las letras

1. Abre LRCGET y elige la carpeta donde está tu música. El programa lee la carpeta y muestra la lista de tus canciones.
2. Haz clic en **Download all lyrics** (descargar todas las letras), elige para qué canciones quieres buscarlas y deja marcada la opción **Synced lyrics (.lrc)**.
3. Haz clic en **Download**. LRCGET guarda un archivo .lrc junto a cada canción para la que encuentra letra: *Cancion.mp3* y *Cancion.lrc*.

Si Universal Jukebox reproduce esa carpeta directamente, vuelve a explorar tu música en Ajustar esta app y ya tendrás las letras.

## Poner las letras dentro de las canciones

Un archivo .lrc solo acompaña a una canción si se copia la carpeta entera. Cuando tu música llega al iPhone o al iPad a través de la aplicación Música o del Finder, solo se copian los archivos de música, así que las letras tienen que ir dentro de ellos.

1. En LRCGET, abre **Settings** y, en el apartado Experimental, marca **Enable embed lyrics option**. LRCGET advierte de que esto podría dañar tus archivos de música, así que haz antes una copia de seguridad de tu biblioteca.
2. Vuelve a hacer clic en **Download all lyrics**, marca también **Embed into track** y, después, haz clic en **Download**.
3. Las canciones que ya están en tu iPhone o iPad conservan su copia antigua, porque una sincronización normal no vuelve a enviar una canción modificada. Así que quítalas y vuelve a ponerlas: conecta el dispositivo al ordenador y selecciónalo en el Finder (en Windows, en la app Dispositivos Apple).
4. En la pestaña **Música**, desmarca la sincronización de música (o solo los artistas y álbumes que ahora tienen letra) y sincroniza. Las canciones se eliminan del dispositivo.
5. Vuelve a marcarlas y sincroniza otra vez. Vuelven como nuevas, con la letra dentro.
6. En Universal Jukebox, pulsa **Actualizar la biblioteca de Música del móvil** (en un iPad, **Actualizar la biblioteca de Música del iPad**) en Ajustar esta app.

Si reproduces una carpeta en lugar de la biblioteca de Música, vuelve a copiar en ella las canciones modificadas y luego vuelve a explorar la carpeta en Ajustar esta app.

Las canciones compradas en Apple Music o escuchadas en streaming desde allí están protegidas y ninguna otra aplicación puede modificarlas ni reproducirlas, así que esto solo funciona con tus propios archivos.`,
  },
  {
    id: 'playing-in-the-background',
    title: 'Escuchar con la pantalla apagada',
    summary: 'Reproducción en segundo plano, controles en la pantalla bloqueada, temporizador y más.',
    group: 'Cómo funciona',
    body: `Un reproductor de música tiene que seguir sonando cuando se guarda el teléfono en el bolsillo. Así se comporta Universal Jukebox cuando no está en pantalla.

## En un teléfono

- **iPhone:** la aplicación sigue sonando cuando bloqueas el teléfono o cambias a otra aplicación. La canción, el artista y la carátula aparecen en la pantalla bloqueada y en el Centro de control, con reproducir, pausa y saltar.
- **Android:** mientras suena la música, la aplicación muestra una notificación de reproducción con los mismos controles, que es lo que permite a Android mantenerla en marcha con la pantalla apagada. Permanece hasta que termina la cola o hasta que cierras la aplicación deslizándola. Los botones de los auriculares y de los dispositivos Bluetooth también funcionan.

La aplicación no se adueña del audio del teléfono. Una llamada u otra aplicación de música la ponen en pausa, como cabe esperar.

## En un navegador o en un ordenador

En un navegador, la canción suele aparecer en los controles multimedia del ordenador o del teléfono, y las teclas multimedia del teclado funcionan. Que el navegador siga reproduciendo en segundo plano, sobre todo en un teléfono, depende del navegador. Para escuchar de forma fiable con la pantalla apagada, usa la aplicación para iPhone o Android.

## El temporizador

**Dormir**, entre los botones redondos de la pantalla Reproduciendo, detiene la música por ti:

1. Tócalo para pasar por 15, 30, 45 y 60 minutos y, después, desactivarlo.
2. O mantenlo pulsado para elegir cualquier duración, hasta 12 horas.
3. Durante el último minuto la música baja suavemente y después se pone en pausa.

El temporizador sigue funcionando con el teléfono bloqueado.

## Mantener la pantalla encendida

Si te gusta ver girar el disco, **No apagar** impide que la pantalla se atenúe o se bloquee mientras la pantalla Reproduciendo está abierta.

## Una notificación por canción

**Avisarme de cada canción nueva**, en Ajustar esta app, muestra la canción, el artista y la carátula cuando empieza cada canción nueva mientras la aplicación no está en pantalla. Solo se muestra una cada vez, sustituida por la siguiente, y no hace ningún sonido. Está desactivada hasta que la actives, y es entonces cuando tu dispositivo te pide permiso.`,
  },
  {
    id: 'privacy',
    title: 'Qué sale de tu dispositivo',
    summary: 'No se sube nada, y las tres búsquedas opcionales, con exactitud.',
    group: 'Privacidad y seguridad',
    body: `Universal Jukebox está pensado para funcionar por completo en tu propio dispositivo. Tu música nunca se sube, no hace falta ninguna cuenta y la aplicación funciona sin conexión a Internet.

## Qué se queda en tu dispositivo

- **Tus archivos de música.** Se leen donde están y nunca se copian a un servidor.
- **El catálogo de tu biblioteca**: títulos, artistas, álbumes, copias pequeñas de las carátulas y las correcciones que hayas hecho al poner orden.
- **Tus ajustes, tus peticiones y el punto en que lo dejaste.** Se quedan en la aplicación, en este dispositivo. Con la sesión iniciada, tus ajustes de Ajustar esta app también se guardan en tu cuenta (consulta Sin cuenta).

Nada de esto sale de tu dispositivo a menos que hagas una copia de seguridad. Un archivo de copia de seguridad va adonde tú lo guardes. Contiene tus ajustes, estantes, peticiones y las letras que hayas añadido, identificados por título, artista y álbum; nunca contiene tu música. Si usas Jukebox en dos dispositivos, cada uno conserva su propia biblioteca.

## Las tres búsquedas

Solo tres funciones envían algo sobre tu música, y ninguna hace nada hasta que tú lo pidas. Cada una va directamente de tu dispositivo al servicio indicado, sin pasar por UNI·SIM, y envía solo lo que se detalla.

- **Búsqueda de letras** (no disponible en iPhone ni iPad; en los demás, desactivada hasta que la actives en Ajustar esta app): envía el artista, el título, el álbum y la duración de una canción a lrclib.net, para las canciones que no tienen letra propia.
- **Acerca de esta canción** (desactivada hasta que la actives, en Ajustar esta app o en el propio panel): envía el título de la canción y el nombre del artista a Wikipedia, para mostrar lo que Wikipedia dice de ellos. Las respuestas se guardan en el dispositivo durante 90 días, y una canción sin artículo se vuelve a consultar al cabo de unos días.
- **Buscar una imagen**, en una petición: envía las palabras que escribiste a la búsqueda de iTunes de Apple, solo cuando lo tocas. La imagen que elijas se guarda con la petición.

Las respuestas de las dos primeras se guardan en tu dispositivo, así que cada canción se consulta una sola vez. La página Ajustar esta app muestra cuántas hay y te permite olvidarlas. Ningún audio sale nunca de tu dispositivo.

## Pódcasts y audiolibros

En el móvil, la pestaña Pódcasts lee el feed de cada programa desde su propio servidor y busca las palabras que escribes en el directorio de pódcasts de Apple. La pestaña Audiolibros busca los libros de LibriVox en Internet Archive (archive.org) y reproduce los capítulos desde allí. Ninguna envía nada sobre tu música. Los programas que sigues, tu estantería de libros y dónde te quedaste se guardan en tu dispositivo; con la sesión iniciada, los programas que sigues y dónde te quedaste también siguen a tu cuenta.

## Sin cuenta

Nada en Jukebox requiere iniciar sesión, en ningún dispositivo. Si ya has iniciado sesión en una app de UNI·SIM en el sitio web o en tu móvil, Jukebox te reconoce y pone tu nombre en el título, y guarda tus ajustes de Ajustar esta app en tu cuenta para que tus otros dispositivos los sigan (gana el cambio más reciente). El volumen y el nivel, mantener la pantalla encendida, los avisos de canciones, la vista de la biblioteca y los consejos se quedan en cada dispositivo. Sin sesión iniciada, Jukebox no guarda nada en una cuenta. Jukebox nunca te pide iniciar sesión, y la app de Windows no tiene inicio de sesión. Jukebox no cuenta cuántas veces se abre. Las apps para móvil y Windows no envían nada al iniciarse (con la sesión iniciada, las apps para móvil recuperan tus ajustes de Ajustar esta app); el sitio web, solo si has iniciado sesión, anota una vez que se ha abierto, sin nada sobre tu música.

## Permisos

La aplicación solo pide acceso cuando una función lo necesita: a una carpeta que tú elijas, a la biblioteca de Música del iPhone si pides reproducirla, y a las notificaciones si las activas. Puedes retirar cualquiera de estos permisos en los ajustes de tu dispositivo.`,
  },
]

export default articles

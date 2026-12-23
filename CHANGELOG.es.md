# Cambios

Todo lo anterior a la 1.0 es alfa: puede tener detalles, y me sirve que me los cuentes en los [issues](https://github.com/rossmelabasto/ross_visualizer/issues).

## Sin publicar

### Novedades

- **Letras sincronizadas.** Préndelas con L o con el botón de letras y las líneas de la canción salen sobre la escena, al ritmo de la música. Vienen de LRCLIB, una base de letras libre y gratuita; el nombre de la canción solo se manda ahí mientras las letras están prendidas.
- **Nueve estilos de letras** que se mueven con la música: Clásico, Karaoke, Subida (las palabras saltan desde abajo de la pantalla), Caída, Dispersión (las letras llegan desde todos lados y explotan al salir), Terminal, Ola, Cinética (una palabra gigante a la vez) y Glitch.
- **Un overlay de letras** sobre todas tus ventanas: elige el estilo, dónde va, su tamaño, su color y cualquier otro estilo del overlay detrás (Halo, Órbita, Lluvia rOS…).
- **Letras en negativo:** cada letra toma el color opuesto a lo que tiene detrás, así se leen sobre cualquier cosa, oscura o clara.
- **El panel del overlay:** `ross-visualizer panel` (o Super+Ctrl+O, o la bandeja) abre una tarjeta flotante solo con los estilos y ajustes del overlay, para cambiarlos sin abrir la app. Se cierra con Escape o con un clic afuera.
- **El overlay sin abrir la app, en Android:** su notificación tiene *Siguiente estilo*, *Ajustes* (un panel flotante con los estilos y sus opciones, sobre cualquier app) y *Apagar*, y un mosaico de Ajustes rápidos lo prende y lo apaga.
- **Letras, adelantar, aleatorio, repetir y volumen también en Android**, en los reproductores que los ofrecen (Spotify sí).
- **Más controles del reproductor:** una barra para adelantar, y aleatorio, repetir y volumen en los reproductores que se los ofrecen a otras apps (los botones solo aparecen cuando funcionan). También funcionan con un archivo local en la versión web.

### Cambios

- La interfaz usa los grises neutros y el morado de la marca. Las escenas conservan sus colores.

### Arreglos

- Más liviana en la compu: abrir y cerrar el panel o apagar y prender el overlay dejaba un proceso de ~100 MB cada vez (ahora se reutilizan), la ventana escondida y el overlay apagado ya no reciben el audio, y el overlay se dibuja a 30 cuadros por segundo por defecto (cerca de un tercio menos de CPU; 60 es una opción).
- Android: a veces la música dejaba de mover las escenas aunque siguiera sonando, sobre todo con la app y el overlay abiertos a la vez (cada uno le quitaba el audio al otro). Ahora comparten uno, y si Android lo corta vuelve solo en segundos.
- Las letras podían volver un instante a la línea anterior al cambiar de línea.

## 0.2.1

### Cambios

- Ícono nuevo: barras de ecualizador en diagonal, más fácil de reconocer en chico. Lo demás es igual a la 0.2.0.

## 0.2.0

### Novedades

- **App para Android (alfa).** Las mismas escenas en tu celular, reaccionando a todo lo que suena (Spotify, YouTube, cualquier app) y pintando con la portada de la canción, con anterior, play/pausa y siguiente. Un tutorial te guía por los dos permisos que necesita y para qué sirve cada uno.
- **Overlay en Android:** los siete estilos encima de tus otras apps, dejando pasar tus toques, con un slider de opacidad. Sigue andando con la app cerrada y se apaga desde su notificación.
- **Suavidad del Halo**, en Linux y Android: desde el brillo que se difumina hacia la pantalla hasta una franja sólida de borde nítido.
- **Dos barras abajo**, en la web, Linux y Android: una para el reproductor (anterior, play/pausa, siguiente) y otra para las escenas. Apiladas con la pantalla vertical, lado a lado cuando es ancha.
- La app de Android se actualiza con el [repositorio F-Droid](https://repo.rossmel.com/ross-visualizer/#android) de repo.rossmel.com, o se descarga directo como APK.

## 0.1.1

### Novedades

- Fuente de audio en Ajustes. «Todo lo que suena» ahora también escucha las apps que suenan por otra salida: antes, con Discord en el audífono y Spotify en los parlantes, solo se oía Discord. O elige una sola app para que, en una llamada, las voces no muevan las escenas.
- Tutorial de bienvenida la primera vez que abres la app: qué hace, las escenas, el overlay y los atajos de teclado para tu escritorio (niri, Hyprland, Sway o KDE), listos para copiar. Se vuelve a abrir desde Ajustes.
- Botón para volver a la canción anterior en la barra de abajo.
- La escena rOS muestra tu usuario y el nombre de tu compu en el prompt.
- Acciones en el ícono de la app: clic derecho → "Overlay sí/no" o "Siguiente estilo de overlay".
- Los atajos de teclado para cada escritorio, también en repo.rossmel.com y en la documentación.

## 0.1.0

Primera alfa de la app de escritorio para Linux.

### Novedades

- App de escritorio para Linux: escucha todo lo que suena en la compu, sin elegir fuente de audio y sin iniciar sesión.
- Sigue al reproductor MPRIS que esté sonando (Spotify, un navegador…) para la portada y los botones de reproducir y siguiente.
- Todas las escenas de la web en pantalla completa.
- Overlay sobre todas las ventanas, sin bloquear clics, en siete estilos con sus ajustes: Halo, Horizon, Orbit, Curtain, Embers, rOS rain y Wave.
- Comandos para asignar a atajos de teclado: `ross-visualizer overlay toggle|off|next|prev|<estilo>`.
- Paquetes: repositorio pacman, repositorio APT, repositorio DNF y AppImage.
- Comprobación que te dice qué va a funcionar en tu sistema antes de instalar nada.

### Límites conocidos

- Solo x86_64.
- Necesita PipeWire; PulseAudio solo no alcanza.
- El overlay necesita Wayland con layer-shell (KDE, Hyprland, Sway, niri…). En GNOME o X11 tienes la pantalla completa, sin overlay.

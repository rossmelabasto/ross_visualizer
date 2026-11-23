# ross_visualizer

**Tu música, hecha luz.** Un visualizer de música en tiempo real para el navegador: los colores salen de la portada y el movimiento sale del sonido.

**Demo → [visualizer.rossmel.com](https://visualizer.rossmel.com)** · [English](README.md)

![Escena Galaxia](docs/screenshots/galaxy.jpg)

## Qué hace

- **Buscas cualquier canción** y suena su vista previa de 30 s (API de búsqueda de iTunes, sin iniciar sesión), mientras las escenas toman la paleta de su portada.
- **O escucha tu propio audio**: el micrófono, el audio de tu PC (en Chrome/Edge, compartiendo pantalla con "Compartir audio"), un archivo local (lee la portada incrustada en las etiquetas MP3/FLAC) o una pista sintetizada que viene incluida.
- **Siete escenas** con transición entre ellas: tinta que la música vierte en el agua (un simulador de fluidos de Navier–Stokes de verdad: cada banda echa su propio color y los beats lanzan chorros), una nebulosa volumétrica de gas brillante y polvo oscuro, una galaxia de 120 mil partículas que cambia entre espiral, barrada, anillo y elíptica, una aurora boreal volumétrica vista desde la orilla de un lago, un caleidoscopio hecho con la portada, un túnel de líneas de contorno tipo queso que se abre en varios agujeros y una terminal que dibuja el espectro en ASCII.
- Funciona en el celular: deslizas para cambiar de escena, se instala como PWA y no deja que la pantalla se apague.
- **App de escritorio (Linux)** que escucha todo lo que suena en la PC, sigue al reproductor que está sonando (Spotify, un navegador…) para tomar la portada y suma un **overlay** encima de todas las ventanas que deja pasar los clics.

## Instalar en Linux

La app de escritorio está en **alfa**. Mira qué va a funcionar en tu sistema sin instalar nada:

```sh
curl -fsSL https://repo.rossmel.com/check.sh | bash
```

Hay repositorios firmados para pacman (CachyOS, Arch), APT (Ubuntu, Debian) y DNF (Fedora), además de un AppImage. AUR llegará pronto. Los comandos, requisitos y paquetes están en **[repo.rossmel.com](https://repo.rossmel.com/ross-visualizer/)** y en la [guía de instalación](docs/INSTALL.es.md); lo que cambia en cada versión está en el [registro de cambios](CHANGELOG.es.md).

## App para Android

La misma página en un build Android de Tauri v2 (`src-tauri/gen/android`). `NativeBridge.kt` lee el Visualizer de audio de Android en la sesión 0 (la mezcla de todo lo que suena) y las sesiones multimedia activas (con el acceso a notificaciones), y la página lo alcanza como `window.RossAndroid` (`src/android/native.ts`). `AudioTap.kt` abre ese Visualizer una sola vez para toda la app (`AudioHub.kt`: la app y el overlay lo comparten, porque dos clientes se quitaban el control entre sí) y un vigilante lo reabre cuando se queda callado mientras un reproductor dice que está sonando. `MediaWatcher.kt` también informa posición, duración y volumen, y aleatorio y repetir a través de `MediaControllerCompat` de AndroidX. `OverlayService.kt` dibuja `overlay.html` en una ventana intocable encima de las otras apps, con 80 % de opacidad como máximo para que pasen los toques; su notificación tiene *Siguiente estilo*, *Ajustes* (`panel.html` en una ventana flotante tocable, que la alcanza como `window.RossPanel`) y *Apagar*, un mosaico de Ajustes rápidos (`OverlayTile.kt`) lo prende y lo apaga, y `OverlayPrefs.kt` guarda el último estilo y sus opciones para ellos. Se instala desde el [repositorio F-Droid o como APK](https://repo.rossmel.com/ross-visualizer/#android); `npm run android` la compila (SDK y NDK de Android, JDK 21).

## App de escritorio

El mismo visualizer en una app de [Tauri](https://tauri.app) (`src-tauri/`). No hay que elegir fuente: escucha todo el sistema y pinta con la portada de lo que esté sonando.

- **Audio**: `pw-record` captura sin conectarse solo y `src-tauri/src/route.rs` lee el grafo de PipeWire (`pw-dump`) para conectarle el monitor de la salida por defecto más las apps que suenan por otras salidas, o una sola app si eliges una en Ajustes. Manda el PCM crudo a la página por IPC binario; `src/audio/pcm.ts` hace la misma FFT con ventana Blackman que un `AnalyserNode`, así el detector de beats es el mismo de la web.
- **Qué suena**: `playerctl` sigue a todos los reproductores MPRIS y elige el que está sonando; la portada se descarga de forma nativa (sin CORS, `file://` funciona). La barra del reproductor lo maneja: anterior, pausa, siguiente, una barra para adelantar, y aleatorio, repetir y volumen cuando ese reproductor los tiene (a cada uno se le pregunta una vez qué soporta). La posición llega con cada cambio que avisa `playerctl --follow` y se revisa cada 2 s; entre medio la página la cuenta sola (`src/media/clock.ts`).
- **Letras**: letras sincronizadas de [LRCLIB](https://lrclib.net) (gratis, abierto, sin clave), línea por línea. Salen sobre la escena en la ventana principal (L o el botón de letras) y en el estilo *Letras* del overlay, en uno de nueve estilos animados que se mueven con la música: *Clásico*, *Karaoke* (se llena mientras se canta), *Subida* (las palabras saltan desde el borde de abajo), *Caída*, *Dispersión* (las letras llegan desde toda la pantalla), *Terminal* (se tipea detrás de un prompt), *Ola* (una ola que crece con los graves), *Cinética* (una palabra gigante a la vez) y *Glitch*. El color puede ser el de la portada, blanco, negro o *negativo*: sobre la escena es una diferencia real píxel por píxel; sobre otras ventanas el overlay no puede verlas, así que mide los colores de la pantalla justo alrededor del texto (`grim`) y le da a cada letra el inverso de lo que tiene detrás. Solo se buscan mientras se muestran: entonces el título, artista, álbum y duración van a LRCLIB, y la respuesta se guarda para pedir cada canción una sola vez.
- **Overlay**: una ventana transparente en la capa *overlay* de layer-shell, anclada a los bordes, sin foco de teclado y con la zona de clics vacía, así los clics llegan a las ventanas de abajo. Ocho estilos: *Halo* (el marco de la pantalla brilla con el espectro alrededor), *Horizonte* (barras espejadas abajo), *Órbita* (una burbuja con el caleidoscopio y el espectro alrededor), *Cortina* (aurora que cuelga desde arriba), *Brasas*, *Lluvia rOS*, *Onda* y *Letras*, la letra de la canción en cualquiera de los estilos de arriba, con cualquier otro estilo del overlay detrás si quieres. Cada estilo tiene sus opciones en la ventana principal y en el **panel del overlay** (`ross-visualizer panel`: una tarjeta flotante solo con los controles del overlay, también en el menú de la bandeja) (el color del Halo, en qué borde van Horizonte y Onda y qué tan altos, dónde va Órbita y su tamaño); la burbuja de Órbita se desvanece cuando el mouse la toca. La mayoría se desvanece tras unos segundos de silencio y deja de dibujar; Lluvia rOS se queda, verde y glitcheada, y toma los colores de la portada cuando hay música.

Necesita PipeWire (`pw-record`), `playerctl`, `webkit2gtk-4.1` y `gtk-layer-shell` (compositores Wayland con layer-shell: niri, Hyprland, Sway, KDE…).

```sh
npm run desktop                  # versión de desarrollo con recarga en caliente
scripts/install-desktop.sh       # build release en ~/.local/bin con lanzador
ross-visualizer                  # abre la ventana (también queda en la bandeja)
ross-visualizer overlay toggle   # o off | next | prev | halo | horizon | orbit | curtain | embers | rain | wave | lyrics
ross-visualizer panel            # abre o cierra el panel del overlay
```

Una instancia abierta recibe estos comandos, así que sirven como atajos de teclado (en [INSTALL.es.md](docs/INSTALL.es.md#atajos-de-teclado) están para niri, Hyprland, Sway y KDE), por ejemplo en niri:

```kdl
Mod+Ctrl+V { spawn "ross-visualizer" "overlay" "toggle"; }
Mod+Ctrl+B { spawn "ross-visualizer" "overlay" "next"; }
Mod+Ctrl+O { spawn "ross-visualizer" "panel"; }
```

No se sube nada: todo el análisis de audio ocurre en tu navegador. Lo único que sale es el nombre de la canción, hacia LRCLIB, y solo mientras las letras están prendidas.

## Cómo funciona

- **Audio** (`src/audio/features.ts`): cuatro bandas con control automático de ganancia, detección de beats por *spectral flux* en el rango del bombo (40–160 Hz) con umbral adaptativo, y tempo estimado con un histograma de intervalos entre golpes.
- **Paleta** (`src/color/palette.ts`): la portada se reduce a 64×64, se agrupa con k-means en **OKLab** (un espacio de color perceptual) y los grupos se puntúan para llenar cinco roles: fondo, primario, secundario, acento y brillo. Las portadas apagadas conservan su tono; las de blanco y negro usan el lima de la marca como acento.
- **Render** (`src/gl/`): WebGL2 con bloom, tonemapping ACES y resolución adaptativa. Los shaders son GLSL ES 3.00 para poder reutilizarlos en Android.

## Correrlo

```sh
npm install
npm run dev      # http://127.0.0.1:5190
npm test
npm run build
```

## Teclas

`1`–`7` escenas · `←`/`→` · `Espacio` reproducir/pausar · `F` pantalla completa · `H` ocultar la interfaz · `/` buscar · `O` siguiente estilo de overlay (escritorio)

## Lo que viene

- Más escenas.

## Créditos

El simulador de fluidos está adaptado de [WebGL Fluid Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation) de Pavel Dobryakov (MIT). El ruido 3D por textura y el domain warping siguen a [Inigo Quilez](https://iquilezles.org/articles/warp/), y el aspecto de la aurora las notas de Toni Sagristà en [Rendering volume aurorae and nebulae](https://tonisagrista.com/blog/2024/rendering-aurorae-nebulae/).

Hecho por [Rossmel Abasto](https://portfolio.rossmel.com) · Licencia MIT

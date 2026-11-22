# Arquitectura

Creator Studio es una aplicación **local** (sin servicios cloud obligatorios) escrita en TypeScript estricto. Un único proceso Node orquesta herramientas especializadas: FFmpeg (video), whisper.cpp (voz), Apple Vision (rostros), Remotion (composición) y un DSP de audio propio.

```
IMPORTAR → ANALIZAR → TRANSCRIBIR → BUSCAR RECURSOS → PLAN EDITORIAL → COMPONER → RENDERIZAR → EXPORTAR
 ingestion   analysis   transcription      stock           editorial       audio      rendering    export
```

Cada etapa lee artefactos del paso anterior desde disco y escribe los suyos, de modo que el proceso es **reanudable** y **auditable** (todo intermedio es un archivo legible en `projects/<id>/`).

## Módulos (`src/`)

| Capa | Ruta | Responsabilidad |
|---|---|---|
| A. Aplicación e interfaz | `app/server`, `app/web` | API HTTP local + SSE con eventos reales; SPA React (Vite) |
| B. Gestión de proyectos | `modules/projects` | `project.json` (esquema Zod), escritura atómica, configuración por proyecto |
| C. Procesamiento de video | `modules/ingestion`, `modules/analysis` | FFprobe, integridad, unión de tomas, mezzanine CFR, proxy, HDR→SDR, silencios, rostros |
| D. Transcripción | `modules/transcription` | whisper.cpp, palabras desde tokens, alineación por energía, corrección con guion, SRT |
| E. Motor editorial | `modules/editorial` | jump cuts, análisis de momentos, puntuación, EDL, descripción para redes |
| F. Recursos visuales | `modules/stock` | Proveedores Pixabay (por defecto) y Pexels tras una interfaz común (`StockProvider`), pertinencia semántica, caché 24 h, registro de uso |
| G. Composición y animación | `remotion/` | Presentador + cámara virtual, B-roll, gráficos, subtítulos (3 estilos), identidad |
| H. Renderizado | `modules/rendering` | Bundle cacheado, servidor de archivos local, perfiles, control de memoria, reintentos |
| I. Exportación | `modules/export` | Mux AAC 48 kHz, verificación automática, SRT, créditos, descripción |
| Audio | `modules/audio` | DSP en TypeScript: denoise espectral, EQ, compresor, LUFS BS.1770, limitador, ducking |
| Orquestación | `modules/pipeline` | Pipeline por etapas, cola SQLite persistente, worker único, modo watch |
| Compartido | `shared/` | Rutas, entorno, esquemas Zod, eventos, logger, ejecución de procesos |

## Decisiones técnicas clave

**FFmpeg aislado.** Homebrew ya no publica *bottles* para Intel, así que compilar FFmpeg arrastraría ~14 dependencias. Se usa el FFmpeg 7.1 que Remotion instala vía npm dentro de `node_modules` (`DYLD_LIBRARY_PATH` apunta a sus dylibs). Es un build reducido: tiene H.264/HEVC, `scale`, `crop`, `trim`, `concat`, `zscale/tonemap`, `loudnorm`, pero **no** tiene filtros de audio avanzados ni `fps`/`setpts`/`setsar`. Por eso:

- La conversión a 30 fps CFR se hace con `-r 30 -fps_mode cfr`.
- **Toda la cadena de audio es DSP propio** (`modules/audio/dsp`). Ventaja: determinista y probado con tests.
- Se puede usar otro FFmpeg con `FFMPEG_PATH`/`FFPROBE_PATH`.

**Mezzanine + cortes en Remotion.** La ingesta crea `work/mezzanine.mov` (H.264 CFR, GOP 15, PCM 48 kHz). Los jump cuts no se re-codifican: cada segmento conservado es un `<Sequence>` con `<OffthreadVideo trimBefore=…>`. Los cortes se alinean a la rejilla de frames, y el audio se corta exactamente en los mismos instantes (con micro-fundidos de 12 ms), garantizando sincronía.

**Audio separado del render.** Remotion renderiza el video *mudo*; la mezcla final (voz procesada + música con ducking) se calcula en PCM y se une en la exportación (AAC 192 kbps, 48 kHz, `+faststart`).

**Marcas de tiempo honestas.** whisper.cpp entrega offsets por token, que **no** son una alineación forzada. Se reconstruyen palabras y se aplica una etapa de **refinamiento por energía** (los límites se ajustan a los ataques/caídas reales del audio). Se probó DTW de whisper.cpp: en este hardware llegaba 130–300 ms tarde frente a los offsets refinados, así que no se usa. La transcripción original se conserva en `transcript.raw.json`; la corregida con guion en `transcript.json` (con `original` en cada palabra cambiada y `suspect` en las dudosas).

**Pertinencia del B-roll.** Un concepto solo se ilustra si (1) está en el léxico de conceptos visualizables, (2) no forma parte de una expresión idiomática ni está negado, y (3) el recurso devuelto por el proveedor **contiene en su descripción** (etiquetas de Pixabay, slug/alt de Pexels) uno de los términos del concepto. Si no hay recurso pertinente, se mantiene al presentador o se usa un gráfico. Nunca se asume que un recurso muestra algo que no muestra.

**Navegador de render fijado.** La build 158 de `chrome-headless-shell` que Remotion descarga por defecto no dispara `requestAnimationFrame` en macOS 15 Intel y el render se bloquea. Se fija la 157 (`CHROME_HEADLESS_VERSION`), descargada dentro del proyecto. `BROWSER_EXECUTABLE` permite usar otro.

**Calidad de stock sin ampliar.** Un recurso se acepta a pantalla completa solo si cubre 1080×1920 sin escalar hacia arriba (vertical o 4K horizontal recortado a 9:16); como tarjeta, si cubre ~900 px de ancho. Se elige el archivo más ligero que cumpla (máx. 60 MB) para no saturar la conexión.

**SQLite nativo.** `node:sqlite` (Node ≥ 22.13) evita compilar módulos nativos. Tablas: `jobs`, `stock_assets`, `stock_usage`, `search_cache`, `processed_inputs`.

## Edit Decision List

`projects/<id>/edit/edit-decision-list.json` describe el video completo y es reproducible (incluye `inputHash`). Tiempos en segundos sobre la línea de tiempo final, salvo `srcStart/srcEnd` (mezzanine).

```jsonc
{
  "output":   { "width": 1080, "height": 1920, "fps": 30, "durationSec": 38.2 },
  "source":   { "file": "work/mezzanine.mov", "framing": { "x": 0.5, "y": 0.36 }, "faceBox": {…} },
  "video":    { "segments": [{ "srcStart": 0.77, "srcEnd": 4.1, "outStart": 0, "outEnd": 3.33 }], "removed": [{ "reason": "silence" }] },
  "audio":    { "voice": "audio/voice.wav", "music": { "trackId": "…", "underVoiceDb": -24 }, "crossfadeMs": 12 },
  "camera":   [{ "start": 0, "end": 3.2, "zoom": 1.12, "anchor": {…}, "ease": 0, "reason": "Gancho inicial…" }],
  "broll":    [{ "start": 1.4, "end": 3.9, "file": "stock/video-123.mp4", "layout": "full", "reason": "\"pescador\" → video que muestra man fishing…" }],
  "graphics": [{ "type": "number", "placement": "full", "props": { "display": "20%" }, "reason": "Cifra relevante…" }],
  "subtitles":{ "style": "editorial", "y": 0.7, "cues": [{ "lines": [[{ "text": "precio", "emphasis": true }]] }] },
  "transitions": [{ "type": "fade", "reason": "Cierre del video" }],
  "credits":  [{ "provider": "pexels", "author": "…", "sourceUrl": "…", "license": "…" }]
}
```

## Reglas editoriales (resumen)

| Momento | Detección | Decisión |
|---|---|---|
| Gancho | primera frase | punch-in 112 % |
| Pregunta | `¿?` o interrogativo acentuado al inicio | punch-in 112 % |
| Impacto | `!`, marcadores ("la clave", "nunca"…), frase corta tras una larga | zoom 118 % en la palabra + palabra destacada |
| Cifra | dígitos, palabras numéricas, %, moneda | tarjeta con cifra animada (+ barra si es %) |
| Comparación | marcador + 2 cifras | gráfico comparativo |
| Explicación | "porque", "significa" | diagrama causa → efecto |
| Enumeración | "primero, segundo…" | etiqueta con progreso "2 de 3" |
| Conclusión | "en resumen", "por eso"… | tarjeta de síntesis + acercamiento progresivo |
| Concepto visual | léxico + pertinencia | B-roll (video vertical o tarjeta editorial con foto) |
| Jump cut sin otro movimiento | límite de segmento | encuadre 106 % alterno para disimular el corte |

Restricciones: separación mínima entre cambios de cámara (2.5 s), sin repetir el mismo zoom consecutivo, B-roll ≤ 35 % del video, separación entre B-rolls de frases distintas ≥ 3 s, un gráfico a la vez, sin gráficos sobre B-roll, subtítulos siempre bajo el rostro y fuera de la zona inferior de las apps.

## Identidad visual adaptable

`config/brands/<marca>.json` define colores, fuentes (archivos en `public/fonts`), estilo de subtítulos y lista de bloqueo de estética. Los componentes Remotion leen la marca por props: cambiar la identidad no requiere tocar el motor.

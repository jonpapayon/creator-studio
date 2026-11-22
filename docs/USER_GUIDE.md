# Guía de uso

## Grabar

- Teléfono en **vertical**, a la altura de los ojos, rostro en el tercio superior.
- Habla con naturalidad: las pausas largas, repeticiones ("el el…") y frases reiniciadas se recortan solas (se conserva la **última** versión de una frase repetida).
- Puedes grabar en varias tomas: nómbralas `toma-01.mov`, `toma-02.mov`… (se unen por orden de nombre).
- Formatos: MP4, MOV, M4V. HDR de iPhone se convierte automáticamente a SDR.

## Opción 1 · Carpeta automática (máxima automatización)

```bash
npm run process:watch
```

Copia a `videos/pendientes/`:

- **Un archivo** → un proyecto. Si junto a él hay `mismo-nombre.md` o `.txt`, se usa como guion.
- **Una carpeta** → varias tomas del mismo video (+ guion opcional dentro).

El sistema espera a que la copia termine (tamaño estable), mueve los originales a `videos/procesando/` y, al terminar, a `videos/terminados/`. **Los originales nunca se modifican ni se borran.** El resultado aparece en `exports/<proyecto>/`.

Los trabajos se procesan uno a uno (el Mac no se satura). Si apagas el equipo a mitad, al volver a iniciar se reanudan desde la etapa en que se quedaron.

## Opción 2 · Interfaz web

```bash
npm run app            # http://127.0.0.1:4321
npm run app -- --watch # interfaz + carpeta automática
```

- **Dashboard**: proyectos recientes, estado, errores, estado de Whisper/Pixabay/música.
- **Nuevo proyecto**: arrastra archivos (o elige los que ya están en `videos/pendientes`), pega el guion, nombre, estilo de subtítulos y perfil de salida.
- **Procesamiento**: las 8 etapas con progreso **real** (segundos procesados por FFmpeg, porcentaje de whisper, frames renderizados).
- **Resultado**: reproductor, duración, resolución, abrir carpeta, créditos, descripción sugerida (con botón copiar) y "Volver a procesar".

## Opción 3 · Terminal

```bash
npm run process -- --input ./videos/pendientes/video-01.mp4
npm run process -- --input toma1.mov --input toma2.mov --name "Inflación explicada" --script guion.md
npm run process -- --input ./mi-carpeta-de-tomas --style boxed --profile high
npm run process -- --project 2026-11-22-inflacion-explicada --from editorial   # rehacer desde una etapa
```

Opciones: `--profile preview|standard|high`, `--style editorial|boxed|minimal`, `--no-music`, `--no-broll`, `--from <etapa>` (import, analysis, transcription, stock, editorial, composition, render, export).

## Entregables (`exports/<proyecto>/`)

| Archivo | Contenido |
|---|---|
| `<proyecto>.mp4` | 1080×1920, 30 fps, H.264 yuv420p, AAC 48 kHz, `faststart` |
| `<proyecto>.srt` | subtítulos sincronizados con el video final |
| `descripcion.txt` | gancho, resumen, llamada a la acción, hashtags y créditos |
| `creditos.txt` / `.json` | autores y URLs de cada recurso de Pixabay/Pexels y música |
| `verificacion.json` | comprobaciones automáticas (resolución, FPS, códecs, duración, sincronía, integridad) |

## Perfiles

| Perfil | Uso | Detalle |
|---|---|---|
| `preview` | revisar rápido | 540×960, CRF 26 (**no** para publicar) |
| `standard` | publicar | 1080×1920, CRF 20, x264 medium |
| `high` | máxima nitidez | 1080×1920, CRF 17, x264 slow (más lento) |

Si falta memoria, el sistema reduce la **concurrencia y las cachés** del render y reintenta; **nunca** baja la calidad final sin que lo pidas.

## Ajustar la edición sin tocar código

Cada proyecto guarda su configuración en `projects/<id>/project.json → settings`. Edítala y reprocesa desde `editorial`:

```jsonc
"cuts":   { "minSilence": 0.5, "keepPause": 0.18, "silenceThresholdDb": -30 },   // umbral relativo a la voz
"zoom":   { "emphasis": 1.12, "strong": 1.18, "minGap": 2.5 },
"broll":  { "maxCoverage": 0.35, "minDuration": 1.8, "maxDuration": 4.2 },
"subtitles": { "style": "editorial", "maxCharsPerLine": 20, "maxLines": 2 },
"audio":  { "targetLufs": -14, "musicUnderVoiceDb": -24, "denoise": true }
```

Los valores por defecto para proyectos nuevos están en `config/defaults.json`.

## Personalizar la identidad visual

Edita `config/brands/jonatan-constantino.json` (colores, fuentes, tamaño/peso de subtítulos, color de énfasis, lista de bloqueo de estética). Para otra marca, copia el archivo con otro nombre, añade sus fuentes a `public/fonts` y cambia `"brand"` en `config/defaults.json`. Vista previa interactiva: `npm run studio`.

## Ampliar el léxico de B-roll

`src/modules/editorial/lexicon.ts` contiene los conceptos visualizables (formas en español → consulta en inglés → términos que el recurso debe mostrar). Añadir una fila amplía lo que el sistema sabe ilustrar.

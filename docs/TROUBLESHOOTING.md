# Resolución de problemas

Cada proyecto guarda un log detallado en `projects/<id>/logs/pipeline.jsonl` (una línea JSON por evento, incluye comandos ejecutados y trazas). El estado de cada etapa está en `projects/<id>/project.json → stages`.

Para reintentar sin repetir lo que ya funcionó:

```bash
npm run process -- --project <id>                    # reanuda desde la etapa fallida
npm run process -- --project <id> --from editorial   # fuerza desde una etapa concreta
```

## Instalación

| Síntoma | Causa | Solución |
|---|---|---|
| `whisper.cpp no está compilado` | no se ejecutó setup o falló cmake | `npm run setup`; instala cmake (`brew install cmake`) y `xcode-select --install` |
| `Falta el modelo …` | modelo no descargado | `scripts/setup-whisper.sh base-q5_1` |
| `dyld: Library not loaded: libavdevice.dylib` al usar `node_modules/@remotion/compositor-darwin-x64/ffmpeg` a mano | el FFmpeg de Remotion necesita sus dylibs | ejecútalo con `DYLD_LIBRARY_PATH=$(dirname <ruta-ffmpeg>)`; la app ya lo hace sola |
| `Node … es demasiado antiguo` | `node:sqlite` requiere Node ≥ 22.13 | usa nvm/fnm con `.nvmrc` sin cambiar el Node global |
| npm avisa de *install-scripts* bloqueados (esbuild) | npm 11 bloquea scripts por defecto | es inofensivo: esbuild usa su binario opcional precompilado |

## Importación

| Síntoma | Causa | Solución |
|---|---|---|
| `No se puede decodificar el archivo cerca de …s (¿archivo incompleto?)` | copia interrumpida o archivo dañado | vuelve a copiar el original desde el teléfono |
| `Formato no soportado` | extensión distinta de MP4/MOV/M4V | exporta desde el teléfono en MP4/MOV |
| Colores lavados | video HDR sin metadatos | se detecta HLG/PQ automáticamente; si falta metadato, graba en "Más compatible" (H.264/SDR) |
| El video horizontal sale recortado | la salida es 9:16 | se recorta centrado en el rostro; graba en vertical para mejor resultado |

## Transcripción

| Síntoma | Solución |
|---|---|
| Palabras mal reconocidas | usa `small-q5_1` (`WHISPER_MODEL`), añade el guion (corrige palabras dudosas parecidas) o revisa `transcript.json` (campo `suspect`) |
| Faltan signos `¿?` | el modelo base los omite; las preguntas se detectan igualmente por palabras interrogativas acentuadas |
| "Idioma detectado distinto" | aviso informativo; se transcribe en el idioma configurado (`settings.whisper.language`) |
| Subtítulos adelantados/atrasados | revisa `transcript.raw.json` vs `transcript.json`; el refinamiento por energía usa `cuts.silenceThresholdDb` (sube a −26 si hay mucho ruido de fondo) |

## Cortes y edición

| Síntoma | Ajuste en `project.json → settings` |
|---|---|
| Cortes demasiado agresivos | `cuts.minSilence: 0.7`, `cuts.keepPause: 0.25` |
| Quedan pausas largas | `cuts.minSilence: 0.4`; si hay ruido constante, `cuts.silenceThresholdDb: -24` |
| Se eliminó una repetición intencional | `cuts.removeRepetitions: false` |
| Demasiado/poco B-roll | `broll.maxCoverage` (0–1) |
| No aparece B-roll | sin `PIXABAY_API_KEY`, sin conexión, o el concepto no está en el léxico / ningún recurso mostraba el concepto (ver `edit/stock-plan.json → rejected`) |
| Zooms demasiado frecuentes | `zoom.minGap: 4` o `zoom.enabled: false` |

## Render

| Síntoma | Causa | Solución |
|---|---|---|
| `Waiting for root component to load … not cleared` | build de chrome-headless-shell que no dispara `requestAnimationFrame` en macOS Intel (ocurre con la 158) | el proyecto fija la 157. Prueba otra con `CHROME_HEADLESS_VERSION=…` o usa Chrome instalado: `BROWSER_EXECUTABLE="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"` |
| El render tarda horas o se reinicia | el Mac entró en reposo (cerrar la tapa o reposo programado) | mientras procesa se mantiene despierto con `caffeinate -i` (reposo por inactividad), pero **cerrar la tapa lo duerme**: deja la tapa abierta o conecta un monitor externo. Al despertar, el render continúa |
| Render muy lento | CPU de 4 núcleos | usa `--profile preview` para revisar; cierra apps pesadas; el perfil `high` es ~2× más lento |
| `Timed out … while trying to connect to the browser` | Chrome se actualizó con una instancia antigua abierta | automático: se cambia a Chrome for Testing dentro del proyecto. También puedes cerrar Chrome por completo y reintentar |
| `Render falló (intento 1)` y reintenta | memoria insuficiente | automático: reintenta con concurrencia 1 y cachés menores (misma calidad). Si persiste, cierra apps y reintenta |
| El progreso se queda fijo (p. ej. "Frames renderizados 95/1183") | un frame queda bloqueado en Chrome y el codificador espera indefinidamente | automático: un *watchdog* cancela el render tras 90 s sin progreso (`RENDER_STALL_MS`) y reintenta con concurrencia 1 |
| `Verificación fallida` | el MP4 no cumple resolución/FPS/códec/duración | revisa `exports/<id>/verificacion.json` y el log |

## Pixabay / Pexels

| Mensaje | Solución |
|---|---|
| `PIXABAY_API_KEY no configurada` | añade la clave a `.env` (`open -e .env`); obtenla en pixabay.com/api/docs con sesión iniciada |
| `API key de Pixabay inválida` | copia de nuevo la clave desde pixabay.com/api/docs |
| `Límite de solicitudes alcanzado` | Pixabay: 100/min; Pexels: 200/h. Las búsquedas se cachean (24 h / 7 días); reintenta más tarde |
| Pocos B-roll a pantalla completa | normal con Pixabay (mayoría de videos horizontales 1080p → tarjeta). Es intencional: no se amplía material |
| `Sin conexión con Pixabay/Pexels` | el video se completa con recursos ya descargados (caché local) o sin B-roll |

## Modo watch

- Un archivo no se procesa: espera ~10 s tras terminar la copia; los archivos que empiezan por `.` se ignoran.
- "ya fue procesado": se detectó el mismo nombre y tamaño; se movió a `terminados/` para evitar un render duplicado. Renómbralo si quieres reprocesarlo.
- Dos procesos a la vez (watch + interfaz): solo uno procesa la cola (bloqueo en `database/worker.lock`); el otro solo encola.

## Empezar de cero un proyecto

Borra `projects/<id>/` (los originales están en `videos/terminados/` o en su ubicación original; nunca dentro del proyecto).

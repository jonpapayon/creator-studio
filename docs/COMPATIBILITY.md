# Informe de compatibilidad del equipo (auditoría inicial, 2026-11-22)

| Elemento | Resultado | Decisión |
|---|---|---|
| macOS | 15.7.7 (24G720), x86_64 | soportado |
| CPU | Intel Core i5-8257U 1.4 GHz, 4 núcleos / 8 hilos, AVX2 + FMA + F16C | whisper.cpp compilado con AVX2; render con concurrencia 1–3 según memoria |
| RAM | 8 GB | procesamiento estrictamente secuencial; modelos cuantizados; cachés limitadas |
| GPU | Intel Iris Plus 645 (1.5 GB compartida) | no se depende de GPU (whisper sin Metal, render por CPU) |
| Disco | 97 GB libres | suficiente; mezzanine/proxies por proyecto, stock enlazado (hardlink) desde caché |
| Node.js | v26.13.0 (instalador oficial en /usr/local/bin), npm 11.20 | usado tal cual; `node:sqlite` nativo (sin módulos nativos que compilar) |
| Otras instalaciones de Node | kegs antiguos de Homebrew (15.8, 17.3) sin enlazar | no se tocan; `.nvmrc` disponible para aislar |
| Homebrew | 7.0.13 | **sin bottles para Intel** de ffmpeg/whisper-cpp → no se usa |
| FFmpeg/FFprobe del sistema | no instalados | se usa FFmpeg 7.1 incluido en `@remotion/compositor-darwin-x64` (npm, local) |
| Python | 3.12 (3 instalaciones) | no necesario |
| Swift | 6.1.2 | detector de rostros con Apple Vision |
| cmake / clang | presentes / Apple clang 17 | compilación local de whisper.cpp v1.9.5 |
| Voces es_MX | Paulina y otras | narración de prueba autorizada |
| chrome-headless-shell (Remotion) | 157 y 158 no disparan `requestAnimationFrame` en este Mac | render con Chrome en modo headless nuevo (Google Chrome instalado o Chrome for Testing) |

Limitaciones del FFmpeg incluido (y cómo se resolvieron): sin filtros de audio avanzados (→ DSP propio en TypeScript), sin `fps/setpts/setsar` (→ `-r 30 -fps_mode cfr`, trims desde 0), sin muxer `null` con encoder por defecto (→ `-c:v rawvideo -c:a pcm_s16le -f null`), sin demuxer AIFF (→ WAV).

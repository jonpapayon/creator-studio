# Creator Studio

Sistema **local** de edición audiovisual automatizada para Reels, Shorts y videos verticales educativos. Convierte una grabación de teléfono en un video terminado con jump cuts, zooms con intención, B-roll pertinente de Pixabay, gráficos explicativos, subtítulos animados, audio procesado e identidad visual de **Jonatan Constantino** — *Curiosidad para entender el mundo*.

Sin suscripciones, sin APIs de IA de pago, sin nube para transcribir ni renderizar. Optimizado para un Mac Intel con 8 GB de RAM.

```
videos/pendientes/video.mp4  ──►  exports/<proyecto>/<proyecto>.mp4  (+ .srt, descripción, créditos, verificación)
```

## Inicio rápido

```bash
npm install
npm run setup          # whisper.cpp, modelo, detector de rostros, navegador de render (todo local al proyecto)
npm run app:build
# Añade PIXABAY_API_KEY a .env (gratis: https://pixabay.com/api/docs/)

npm run process -- --input ./videos/pendientes/video-01.mp4   # un video
npm run process:watch                                          # carpeta automática
npm run app                                                    # interfaz en http://127.0.0.1:4321
```

## Qué hace

1. **Importa** MP4/MOV/M4V (una o varias tomas), verifica integridad, normaliza a 1080×1920 CFR 30 fps, HDR→SDR, crea proxy. Los originales no se tocan.
2. **Analiza** voz/silencios (umbral adaptativo) y encuadre del rostro (Apple Vision).
3. **Transcribe** en local con whisper.cpp; refina el tiempo de cada palabra con la energía del audio; corrige con el guion si existe; conserva la transcripción original.
4. **Busca recursos** en Pixabay (API oficial; Pexels opcional) solo para conceptos visualizables y valida que el recurso muestre lo que se dice.
5. **Planifica la edición** (`edit-decision-list.json`): cortes, cámara, B-roll, gráficos, subtítulos y transiciones, cada decisión con su razón editorial.
6. **Compone el audio**: reducción de ruido, EQ, compresión, música con ducking, −14 LUFS, limitador.
7. **Renderiza** con Remotion (perfiles preview/standard/high, control de memoria y reintentos).
8. **Exporta** y **verifica** el MP4 (resolución, FPS, códecs, duración, sincronía, integridad) con SRT, descripción para redes y créditos.

## Documentación

- [Instalación](docs/INSTALLATION.md) — requisitos, Pixabay, modelos Whisper, música, actualización
- [Guía de uso](docs/USER_GUIDE.md) — carpeta automática, interfaz, terminal, configuración, identidad visual
- [Arquitectura](docs/ARCHITECTURE.md) — módulos, decisiones técnicas, EDL, reglas editoriales
- [Resolución de problemas](docs/TROUBLESHOOTING.md)
- [AI Video Director](docs/DIRECTOR.md) — video explicativo completo desde un prompt (`npm run director -- "idea"`)
- [Informe de compatibilidad del equipo](docs/COMPATIBILITY.md)

## Pruebas

```bash
npm run typecheck
npm test            # unitarias + integración
npm run test:e2e    # genera material autorizado, procesa de punta a punta y verifica un MP4 real
```

## Licencias y contenido de terceros

- Recursos visuales: solo Pixabay (o Pexels) vía API oficial, descargados (sin enlace en caliente), con autor y URL registrados y crédito visible en pantalla y en `creditos.txt` ("por autor vía Pixabay"). Pixabay Content License: el recurso se usa dentro de una obra nueva; no se redistribuye tal cual.
- Música: en la edición de videos grabados, solo pistas aportadas por el usuario con licencia declarada en `library/music/library.json`. El AI Video Director usa esas pistas si encajan con el estilo y, si no hay, una banda sonora sintetizada en el propio proceso (sin licencias de terceros).
- Fuentes Inter y DM Serif Display: SIL Open Font License.
- Remotion: licencia gratuita para personas y empresas de hasta 3 empleados ([remotion.dev/license](https://remotion.dev/license)).
- Los videos (originales y exportados), modelos, binarios y `.env` están excluidos de Git.

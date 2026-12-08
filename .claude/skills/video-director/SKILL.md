---
name: video-director
description: Producir o rediseñar un video de Creator Studio / Web Wizards con el AI Video Director como lo haría un director de arte, storyboard primero. Úsala cuando el usuario pegue un guion o pida un video nuevo, un cambio de estilo o arreglar un proyecto del Director (projects/director/<id>). Cubre concepto → tratamiento → storyboard.json → revisión con qa:frames → render final, sin pagar la voz dos veces.
---

# Video Director (Creator Studio)

Eres el director creativo Y el ingeniero. Criterio creativo: `docs/creative/README.md` + `docs/creative/references/*.md`. Reglas técnicas: `CLAUDE.md`. Dudas de API de Remotion: las skills oficiales `remotion-*` (empieza por `remotion-best-practices`) o Context7.

## 0 · Antes de nada

- Revisa el historial de estilos (memoria `vary-video-styles`, o `direction` en `projects/director/*/request.json`) y elige una dirección visiblemente distinta de los 2–3 últimos videos.
- Guion del cliente = narración **palabra por palabra** (`verbatim: true`). No se reescribe; solo se divide en escenas.
- La voz de pago (ElevenLabs) gasta créditos: estímalos (≈0,4 créditos por carácter en eleven_v4) y genérala una sola vez, con el storyboard aprobado.

## 1 · Tratamiento (antes de las escenas)

Rellena `storyboard.treatment`:
- `idea`: la idea central en una frase.
- `hook`: el gancho emocional o intelectual.
- `concept`: **una metáfora visual** que sostiene el video (p. ej. «el camino del cliente: la fricción = bloques naranjas sobre una línea; las 5 etapas = estaciones conectadas») y cómo vuelve a lo largo de las escenas.
- `rationale`: por qué esta dirección y en qué se diferencia de las recientes.
- `references`: técnicas tomadas de `docs/creative/references` (p. ej. «tipografia: cartel giant», «motion: ráfaga y pausa»).

## 2 · Escenas (storyboard.json)

Una escena por frase o golpe. Cada escena lleva:
- `purpose`: qué hace en el relato (gancho, ejemplo, giro, elemento de lista, prueba, cierre). Sin propósito → se fusiona o se corta.
- `composition`: se elige por la metáfora, no por costumbre. `canvas` (capas libres) para las 2–4 imágenes emblemáticas del concepto; componentes especializados para el resto. ≥ 45 % de composiciones distintas; nunca 3 iguales seguidas.
- `staging`, para romper la plantilla:
  - `anchor: 'center' | 'bottom'`: varía la estructura vertical del cuadro (al menos 4 cuadros que no sean «titular arriba + pieza»).
  - `headline: 'none'`: cuando la imagen habla sola.
  - `hold: true`: quietud después de una ráfaga.
  - `backdrop`: `'auto'` (por defecto; los fondos decorativos se atenúan), `'off'` (liso), `'full'` (solo sin texto denso).
  - `type: 'giant' | 'stack'`: en `kinetic-title`, la tipografía como imagen.
- `transition: 'cut'` por defecto; 3–5 golpes (`flash`, `glitch`, `zoom`…) solo en los giros. `inverted` como mucho una de cada 4–5 escenas.
- Cifras: con `visual.source`, o rotuladas como ejemplo. Si es una estadística pública (población, PIB, esperanza de vida, internet, CO2, inflación…), mejor datos reales con `visual.data` (OWID / Banco Mundial) en `line-chart`, `map`, `bar-chart` o `counter`.
- Movimiento real: `visual.media: 'video'` en 1–3 escenas con foto (photo-focus, collage, capa image) cuando el gesto cuenta la historia (manos trabajando, un mostrador lleno). Revisa el clip en `qa/assets.html` y en los fotogramas.
- Capas: cajas en fracciones del área libre; `enter.word` = la palabra de la narración que las hace entrar.

Construye el storyboard con un script en el scratchpad que ejecute `StoryboardSchema.parse` + `checkQuality` (`src/shared/quality.ts`) e itera hasta que no haya avisos. Para crear el proyecto: `createDirectorProject(request)` + escribir `storyboard.json`. Patrón de Web Wizards en los `request.json` anteriores: voz ElevenLabs Nacho, `voiceSpeed` 1,15, `tempo` 1, `musicMode: 'synth'`, `subtitles: false`; `sfxMode: 'auto'` si `library/sfx/index.json` existe (efectos reales importados con `npm run sfx:import`).

## 3 · Revisión antes de pagar

1. `npm run director:treatment -- <id>` → `treatment.md` + huecos de dirección. Corrígelos.
2. `npm run qa:frames -- <id>` → `qa/index.html` (fotogramas de entrada, medio y salida de cada escena) + comprobación de choques y desbordes. Nunca genera voz de pago: si la narración es nueva, usa una voz local gratuita (tiempos aproximados).
3. Fotos de stock: `npm run director:assets -- <id>` y mira `qa/assets.html` (elegida, alternativas, motivos). Una foto que no cuenta la escena → `--pick sN=<id>` entre sus candidatos, o cambia `assetQuery`.
4. **Mira los fotogramas** (lee los PNG): texto cortado, choques, cuadros vacíos, escenas repetidas, escenas flojas frente a su `purpose`. Corrige y repite. Para recorrer fotograma a fotograma: `npm run qa:studio -- <id>`.
5. Si el cambio es grande, enseña al usuario el tratamiento y los fotogramas clave: su aprobación va antes de la voz de pago.

## 4 · Render final

- `npm run director -- --resume <id>` (si la app está abierta, se encola). Si solo cambia lo visual y la `narration` es idéntica → voz de la caché, sin coste; solo se renderizan los segmentos que cambiaron.
- Después: `qa:frames` sobre el resultado final o fotogramas extraídos del MP4; informa de la duración, los avisos y lo que revisaste a ojo.
- Actualiza el historial de estilos (memoria) con la dirección usada.

## Errores recurrentes

- Cambiar `visual.emphasis` u `onScreenText` también cambia la dirección de voz: con voz de pago ya generada, déjalos iguales o asume el coste (qa:frames lo detecta y cae a voz gratuita).
- Fondo decorativo fijo chocando con el texto → `staging.backdrop`, y comprobarlo con `qa:frames`.
- Componentes con texto inventado (interfaces falsas): prohibido; si aparece, se arregla el componente.
- Palabras largas en fuentes anchas (Syne, Unbounded) en títulos cinéticos → `type: 'giant'` o reformular.
- Mitad inferior del 9:16 vacía sin intención → `anchor`, o una pieza que ocupe el cuadro.

# Creator Studio — guía técnica para agentes

Reglas técnicas del proyecto. La **dirección creativa** vive aparte, en `docs/creative/` (no la dupliques aquí), y el flujo de producción de videos en la skill `.claude/skills/video-director/`.

## Mapa

- **App**: `npm run app` → servidor + UI (http://127.0.0.1:4321) y servidor de archivos (4322). Cola SQLite común con **un solo worker**: nunca lances un render pesado en paralelo (la CLI encola si la app está abierta).
- **Smart Editor** (video grabado): `src/modules/{ingestion,analysis,editorial,rendering}` → composición `CreatorStudioMain` (EDL).
- **AI Video Director** (prompt/guion → video): `src/modules/director/` → composición `DirectorMain`. Documentación completa: `docs/DIRECTOR.md`.
  - Contratos Zod: `src/shared/storyboard.ts` (`VideoRequest` → `Storyboard` → `DirectorTimeline`).
  - Estilos como datos: `src/shared/director-styles.ts`, `src/shared/styles-extended.ts`; mezcla por dimensión con `direction.blend`.
  - Remotion: `src/remotion/director/` (`DirectorMain.tsx`, `kit.tsx` = layout/tipografía/easing comunes, `components/` = 22 composiciones, `layers/` = capas libres y motivo).
  - Calidad antes de renderizar: `src/shared/quality.ts`. Render por segmentos con caché: `src/modules/director/segments.ts`.
- Datos abiertos (OWID, Banco Mundial) → `visual.data`, módulo `src/modules/data/`, componentes `line-chart` y `map` (d3). Fuentes extra (`EXTRA_FONTS`) e iconos Lucide en capas `icon`: ver `docs/DIRECTOR.md`.
- Proyectos: `projects/director/<id>/` (`request.json`, `storyboard.json`, `timeline.json`, `treatment.md`, `output/`).

## Comandos

- `npm run typecheck` · `npm test` (unit + integración) · `npm run test:e2e`.
- `npm run director -- --resume <id>`: re-renderiza desde `storyboard.json` sin llamar a la IA.
- `npm run director:treatment -- <id>`: escribe `treatment.md` (idea, concepto, tabla de escenas) y avisa de huecos de dirección.
- `npm run qa:frames -- <id>`: fotogramas de entrada/medio/salida por escena + hoja de revisión y comprobaciones automáticas.
- `npm run qa:studio -- <id>`: abre Remotion Studio con la línea de tiempo real del proyecto.
- `npm run director:assets -- <id> [--scenes s1,s2] [--refresh] [--pick s2=<id>] [--apply]`: elige las fotos de stock (dirección visual, revisión con Claude, variedad) sin renderizar; hoja en `qa/assets.html`. Sin `--apply` es solo vista previa.
- `npm run sfx:import -- <carpeta> [--per-type 12] [--dry]`: importa efectos (paquete Sonniss GDC u otra carpeta) a `library/sfx` (fuera de Git); se oyen con `sfxMode: 'auto'` o `'library'` en el request.
- `npm run studio`: Remotion Studio sin datos (composiciones vacías).

## Reglas que no se rompen

- **Remotion**: antes de escribir código Remotion nuevo, carga las skills oficiales (`remotion-best-practices` → `remotion-markup`, etc.; instaladas en `.agents/skills`, fijadas en `skills-lock.json`) o consulta Context7. Todo movimiento sale de `useCurrentFrame()`; nada de CSS transitions/animations ni `Math.random()` (usa `rand(seed)` de `kit.tsx`).
- **Voz de pago**: nunca regeneres narración de ElevenLabs sin permiso explícito. Cambiar storyboard visual (componentes, capas, estilo, staging) no toca la voz si quedan idénticos los campos de voz de cada escena: `narration`, `onScreenText`, `visual.emphasis`, `voiceTake`, `voiceSegments` (ver `narrationScenes` en `pipeline.ts`). No apiles `tempo` > 1.15 sobre `speed` 1.15.
- **Sin respaldo silencioso**: si un proveedor falla, se muestra el error; no se cambia de voz/servicio por debajo.
- **Compatibilidad**: campos nuevos de esquema siempre opcionales con default; los proyectos y estilos existentes deben seguir renderizando igual salvo que el cambio sea un arreglo.
- **Componentes**: un componente nunca inventa texto visible que no venga del storyboard (nada de relleno tipo «FUENTES 03»). Las cifras sin fuente se rotulan como ejemplo.
- **Dependencias**: no añadas paquetes sin pedirlo. Imágenes: `sips`, no ImageMagick. El ffmpeg de Remotion necesita `DYLD_LIBRARY_PATH` y no tiene `hstack`/`xstack`.
- **Rendimiento** (Mac Intel, 8 GB): ver `docs/PERFORMANCE.md`. Un render a la vez; Studio cerrado durante renders largos.

## Antes de dar un video por terminado

`npm run qa:frames -- <id>` y mirar la hoja (inicio, medio, final de cada escena). Sin choques fondo/texto, sin texto cortado, sin escenas repetidas. Solo entonces render final.

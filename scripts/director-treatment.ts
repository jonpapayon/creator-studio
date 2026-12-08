/**
 * Storyboard primero: escribe projects/director/<id>/treatment.md a partir del storyboard (tratamiento,
 * dirección y tabla de escenas con propósito, composición, puesta en escena y tiempo estimado) para revisarlo
 * y aprobarlo ANTES de generar voz de pago o el render final.
 *
 *   npm run director:treatment -- <id>
 *
 * Avisa de lo que falta para un storyboard dirigido: tratamiento, propósito por escena, variedad de
 * composiciones y de puesta en escena.
 */
import fs from 'node:fs';
import path from 'node:path';
import { directorPaths } from '../src/modules/director/store';
import { readJson } from '../src/modules/projects/store';
import { checkQuality } from '../src/shared/quality';
import { StoryboardSchema, VideoRequestSchema, DEFAULT_STAGING, COMPOSITION_LABELS } from '../src/shared/storyboard';
import { WORDS_PER_SEC } from '../src/modules/director/creative/budget';

const id = process.argv[2];
if (!id) throw new Error('Uso: npm run director:treatment -- <id>');
const p = directorPaths(id);
const request = VideoRequestSchema.parse(readJson(p.request));
const sb = StoryboardSchema.parse(readJson(p.storyboard));
const wps = WORDS_PER_SEC[request.language] * request.voiceSpeed;
const words = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;

const gaps: string[] = [];
if (!sb.treatment) gaps.push('Falta el tratamiento (idea, gancho, concepto visual).');
const noPurpose = sb.scenes.filter((s) => !s.purpose).map((s) => s.id);
if (noPurpose.length) gaps.push(`Escenas sin propósito: ${noPurpose.join(', ')}.`);
const comps = new Set(sb.scenes.map((s) => s.composition));
if (comps.size < Math.min(8, Math.ceil(sb.scenes.length * 0.45))) gaps.push(`Poca variedad: ${comps.size} composiciones distintas en ${sb.scenes.length} escenas.`);
const staged = sb.scenes.filter((s) => s.staging && JSON.stringify({ ...DEFAULT_STAGING, ...s.staging }) !== JSON.stringify(DEFAULT_STAGING)).length;
if (staged === 0) gaps.push('Ninguna escena usa puesta en escena propia (anclaje, quietud, fondo, tipografía): riesgo de que todos los cuadros compartan la misma estructura.');
const transitions = sb.scenes.filter((s) => s.transition !== 'cut').length;
if (transitions > sb.scenes.length * 0.4) gaps.push(`${transitions} transiciones no-corte de ${sb.scenes.length}: reserva los golpes para los giros.`);

const q = checkQuality(sb, { format: request.format, language: request.language, requestedSec: request.durationSec });
const est = sb.scenes.reduce((a, s) => a + Math.max(s.minDurationSec ?? 0, words(s.narration) / wps + 0.35), 0);

const stagingText = (s: (typeof sb.scenes)[number]) => {
  if (!s.staging) return '';
  const d = DEFAULT_STAGING;
  const st = s.staging;
  return [st.backdrop !== d.backdrop && `fondo ${st.backdrop}`, st.anchor !== d.anchor && `ancla ${st.anchor}`, st.headline !== d.headline && 'sin titular', st.hold && 'quieta', st.type !== d.type && `tipo ${st.type}`].filter(Boolean).join(', ');
};
const cell = (t: string) => t.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const t = sb.treatment;
const dir = sb.direction;
const md = `# ${sb.title}

> Tratamiento para aprobar antes de la voz de pago y el render final. Generado de \`storyboard.json\` (${new Date().toISOString().slice(0, 16).replace('T', ' ')}).

## Idea

- **Idea central:** ${t?.idea ?? '—'}
- **Gancho:** ${t?.hook ?? sb.hook}
- **Concepto visual y metáfora:** ${t?.concept ?? '—'}
- **Por qué esta dirección:** ${t?.rationale || dir?.rationale || '—'}
- **Referencias:** ${t?.references.length ? t.references.join(' · ') : '—'}

## Dirección

- **Base:** ${dir?.base ?? sb.style}${dir?.blend.length ? ` · mezcla: ${dir.blend.map((b) => `${b.style} (${b.dims.join(', ')})`).join('; ')}` : ''}${dir?.overrides && Object.keys(dir.overrides).length ? ` · ajustes: ${JSON.stringify(dir.overrides)}` : ''}
- **Nombre:** ${dir?.name ?? '—'}
- **Motivo persistente:** ${sb.motif ? `${sb.motif.kind} (${Object.values(sb.motif.states).join(' → ')})` : '—'}
- **Duración estimada:** ≈${Math.round(est)} s (pedido ${request.durationSec} s) · ${sb.scenes.length} escenas · ${comps.size} composiciones distintas

## Escenas

| # | Propósito | Narración | Componente | Puesta en escena | Transición | ≈s |
|---|---|---|---|---|---|---|
${sb.scenes
  .map((s) => `| ${s.id} | ${cell(s.purpose ?? '—')} | ${cell(s.narration)} | ${COMPOSITION_LABELS[s.composition]}${s.inverted ? ' (negativo)' : ''} · «${cell(s.onScreenText)}» | ${stagingText(s) || '—'} | ${s.transition} | ${Math.max(s.minDurationSec ?? 0, words(s.narration) / wps + 0.35).toFixed(1)} |`)
  .join('\n')}

## Revisión

- **Calidad (validador):** ${q.score}/100${q.issues.filter((i) => i.level !== 'info').length ? `\n${q.issues.filter((i) => i.level !== 'info').map((i) => `  - ${i.message}`).join('\n')}` : ' · sin avisos'}
- **Huecos de dirección:** ${gaps.length ? `\n${gaps.map((g) => `  - ${g}`).join('\n')}` : 'ninguno'}

## Siguiente paso

1. \`npm run qa:frames -- ${id}\` (voz en caché o gratuita, nunca de pago) y revisar \`qa/index.html\`.
2. Si hace falta, recorrer en \`npm run qa:studio -- ${id}\`.
3. Aprobado → render final (\`npm run director -- --resume ${id}\`).
`;
fs.writeFileSync(path.join(p.dir, 'treatment.md'), md);
console.log(`Tratamiento: ${path.join(p.dir, 'treatment.md')}`);
console.log(gaps.length ? `Huecos:\n${gaps.map((g) => `  - ${g}`).join('\n')}` : 'Sin huecos de dirección.');

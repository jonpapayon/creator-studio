/**
 * Banco de pruebas de la IA creativa del Director: genera brief → guion → storyboard con Claude para un conjunto
 * de prompts (sin voz ni render) y mide diversidad de composiciones, repetición, calidad (checkQuality),
 * tiempo, tokens y coste estimado. Sirve para decidir mejoras con datos y para comparar versiones.
 *
 *   npx tsx scripts/director-bench.ts [--only 1,3] [--out exports/bench/<fecha>]
 *
 * Usa la API de Anthropic (coste real, del orden de céntimos por prompt).
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { LLMCreativeDirector } from '../src/modules/director/creative/director';
import { LLMScriptGenerator } from '../src/modules/director/creative/script';
import { LLMStoryboardGenerator } from '../src/modules/director/creative/storyboard';
import { LLMConceptDirector } from '../src/modules/director/creative/concept';
import { ClaudeLLM } from '../src/modules/director/llm';
import { checkQuality } from '../src/shared/quality';
import { COMPOSITIONS, VideoRequestSchema, type CompositionType, type Storyboard, type VideoRequestInput } from '../src/shared/storyboard';

const PROMPTS: Array<{ name: string; req: VideoRequestInput }> = [
  {
    name: 'ww-clientes',
    req: {
      prompt:
        'Video educativo para Web Wizards: muchos negocios pierden clientes sin darse cuenta porque no tienen procesos automatizados de atención y seguimiento (respuestas tardías, citas olvidadas, clientes que terminan con la competencia). Mostrar cómo un sistema que conecta WhatsApp, calendario y base de clientes lo resuelve. Editorial brutalista, sin estética corporativa de IA, sin estadísticas inventadas.',
      durationSec: 60,
      style: 'brutalist-signal',
    },
  },
  {
    name: 'ww-memoria',
    req: {
      prompt:
        'Reel para Web Wizards: tu negocio tiene una memoria. Los negocios generan información cada día (ventas, clientes, citas, cancelaciones) pero queda dispersa entre conversaciones, libretas y Excel; convertirla en conocimiento permite tomar mejores decisiones (memoria operativa empresarial). Que deje algo aplicable. Datos solo ilustrativos.',
      durationSec: 63,
      style: 'brutalist-signal',
    },
  },
  { name: 'ciencia-cielo', req: { prompt: 'Explica por qué el cielo es azul de día y rojo al atardecer, para curiosos sin formación científica.', durationSec: 45, style: 'explainer-motion' } },
  { name: 'finanzas-interes', req: { prompt: 'Cómo funciona el interés compuesto y por qué empezar a ahorrar joven cambia el resultado.', durationSec: 45, style: 'digital-systems' } },
  { name: 'salud-sueno', req: { prompt: 'Qué le pasa a tu cuerpo y a tu cerebro si duermes poco durante una semana.', durationSec: 45, style: 'documentary' } },
];

const { values } = parseArgs({ options: { only: { type: 'string' }, out: { type: 'string' }, 'no-concept': { type: 'boolean', default: false } } });
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
const out = path.resolve(values.out ?? path.join('exports', 'bench', stamp));
fs.mkdirSync(out, { recursive: true });
const pick = values.only ? values.only.split(',').map((n) => Number(n) - 1) : PROMPTS.map((_, i) => i);

const BASELINE: CompositionType[] = ['kinetic-title', 'counter', 'process', 'progress', 'photo-focus', 'checklist'];

function metrics(sb: Storyboard, req: ReturnType<typeof VideoRequestSchema.parse>) {
  const comps = sb.scenes.map((s) => s.composition);
  let run = 1;
  let maxRun = 1;
  for (let i = 1; i < comps.length; i++) {
    run = comps[i] === comps[i - 1] ? run + 1 : 1;
    maxRun = Math.max(maxRun, run);
  }
  const q = checkQuality(sb, { format: req.format, language: req.language });
  return {
    scenes: sb.scenes.length,
    compositions: comps,
    distinct: new Set(comps).size,
    titleShare: Math.round((comps.filter((c) => c === 'kinetic-title').length / comps.length) * 100),
    newComponents: [...new Set(comps.filter((c) => !BASELINE.includes(c)))],
    maxRun,
    inverted: sb.scenes.filter((s) => s.inverted).length,
    words: sb.scenes.reduce((a, s) => a + s.narration.split(/\s+/).length, 0),
    quality: { score: q.score, status: q.status, errors: q.issues.filter((i) => i.level === 'error').length, warns: q.issues.filter((i) => i.level === 'warn').length, issues: q.issues.map((i) => `${i.level}: ${i.message}`) },
  };
}

const results: Array<Record<string, unknown>> = [];
for (const i of pick) {
  const p = PROMPTS[i]!;
  const req = VideoRequestSchema.parse({ language: 'es', format: '9:16', ...p.req });
  const llm = new ClaudeLLM();
  const t0 = Date.now();
  process.stdout.write(`[${i + 1}/${PROMPTS.length}] ${p.name}… `);
  try {
    // Etapa de concepto (como en el pipeline): se usa el recomendado
    const proposal = values['no-concept'] ? null : await new LLMConceptDirector(llm).propose(req);
    const concept = proposal ? (proposal.concepts[proposal.recommended] ?? null) : null;
    const creq = { ...req, concept };
    const brief = await new LLMCreativeDirector(llm).brief(creq);
    const script = await new LLMScriptGenerator(llm).script(creq, brief);
    const gen = new LLMStoryboardGenerator(llm);
    const sb = await gen.storyboard(creq, brief, script);
    const m = metrics(sb, creq);
    const r = {
      name: p.name,
      style: req.style,
      durationSec: req.durationSec,
      seconds: Math.round((Date.now() - t0) / 1000),
      usage: { ...llm.usage, costUsd: Math.round(llm.usage.costUsd * 10000) / 10000 },
      concept: concept ? { title: concept.title, metaphor: concept.metaphor, motif: concept.visualMotif, signature: concept.signatureComponents } : null,
      qualityLoop: gen.lastQuality,
      brief,
      ...m,
    };
    results.push(r);
    fs.writeFileSync(path.join(out, `${p.name}.storyboard.json`), JSON.stringify({ proposal, brief, script, storyboard: sb }, null, 2));
    const loop = gen.lastQuality && gen.lastQuality.rounds ? `${gen.lastQuality.before}→` : '';
    console.log(`${m.scenes} escenas · ${m.distinct} componentes · calidad ${loop}${m.quality.score} · «${concept?.title ?? '—'}» · ${r.seconds}s · US$${r.usage.costUsd}`);
  } catch (e) {
    results.push({ name: p.name, error: (e as Error).message, usage: llm.usage });
    console.log(`ERROR: ${(e as Error).message}`);
  }
}

// Agregado
const ok = results.filter((r) => !r.error) as Array<ReturnType<typeof metrics> & { name: string; usage: ClaudeLLM['usage']; seconds: number }>;
const freq = new Map<string, number>();
for (const r of ok) for (const c of r.compositions) freq.set(c, (freq.get(c) ?? 0) + 1);
const totalScenes = ok.reduce((a, r) => a + r.scenes, 0);
const summary = {
  prompts: results.length,
  succeeded: ok.length,
  avgDistinctPerVideo: ok.length ? Math.round((ok.reduce((a, r) => a + r.distinct, 0) / ok.length) * 10) / 10 : 0,
  avgTitleShare: ok.length ? Math.round(ok.reduce((a, r) => a + r.titleShare, 0) / ok.length) : 0,
  avgQuality: ok.length ? Math.round(ok.reduce((a, r) => a + r.quality.score, 0) / ok.length) : 0,
  componentsUsed: [...freq.entries()].sort((a, b) => b[1] - a[1]).map(([c, n]) => ({ component: c, scenes: n, share: Math.round((n / Math.max(1, totalScenes)) * 100) })),
  neverUsed: COMPOSITIONS.filter((c) => !freq.has(c)),
  totalCostUsd: Math.round(results.reduce((a, r) => a + ((r.usage as ClaudeLLM['usage'])?.costUsd ?? 0), 0) * 10000) / 10000,
  totalSeconds: ok.reduce((a, r) => a + r.seconds, 0),
};
fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({ summary, results }, null, 2));
console.log('\nResumen:', JSON.stringify(summary, null, 2));
console.log(`\nResultados: ${out}`);

import type { Credit } from '../../shared/schemas';
import type { EditorialAnalysis } from './analyze';
import { stripAccents } from './text';

const CATEGORY_TAGS: Record<string, string[]> = {
  economia: ['economia', 'finanzaspersonales'],
  finanzas: ['finanzas', 'educacionfinanciera'],
  negocios: ['negocios', 'emprendimiento'],
  tecnologia: ['tecnologia', 'innovacion'],
  trabajo: ['trabajo'],
  comida: ['vidacotidiana'],
  energia: ['energia'],
  politica: ['actualidad'],
};

function clean(s: string): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Genera una descripción sugerida para Reels/Shorts a partir del análisis editorial. */
export function buildDescription(a: EditorialAnalysis, credits: Credit[], brandName: string, tagline: string): string {
  const ms = a.moments;
  if (ms.length === 0) return `${tagline}\n\n#${brandName.replace(/\s+/g, '')}`;
  const hookMoment = ms.find((m) => m.tags.includes('question')) ?? ms[0]!;
  let hook = clean(hookMoment.sentence.text);
  if (hookMoment.tags.includes('question') && !/[?]$/.test(hook)) hook = `¿${hook.replace(/[.,;:]+$/, '').replace(/^¿/, '')}?`;
  if (hook.length > 110) hook = hook.slice(0, 107).replace(/\s+\S*$/, '') + '…';
  const body = ms
    .filter((m) => m !== hookMoment && m.sentence.words.length >= 6)
    .sort((x, y) => y.score - x.score)
    .slice(0, 2)
    .sort((x, y) => x.index - y.index)
    .map((m) => clean(m.sentence.text));
  const tags = new Set<string>();
  for (const t of a.topics.slice(0, 4)) tags.add(stripAccents(t.concept).replace(/[^a-z0-9]/gi, ''));
  const cats = new Map<string, number>();
  for (const m of ms) for (const c of m.concepts) cats.set(c.concept.category, (cats.get(c.concept.category) ?? 0) + 1);
  for (const [cat] of [...cats.entries()].sort((x, y) => y[1] - x[1]).slice(0, 2)) for (const t of CATEGORY_TAGS[cat] ?? []) tags.add(t);
  tags.add('aprende');
  tags.add('reels');
  tags.add('shorts');
  const stock = credits.filter((c) => c.kind !== 'music');
  const music = credits.filter((c) => c.kind === 'music');
  const lines = [
    hook,
    '',
    ...body,
    '',
    '¿Qué opinas? Te leo en los comentarios.',
    '',
    `${brandName} · ${tagline}`,
    '',
    [...tags].slice(0, 9).map((t) => `#${t}`).join(' '),
  ];
  if (stock.length || music.length) {
    lines.push('');
    if (stock.length) {
      const label: Record<string, string> = { pixabay: 'Pixabay', pexels: 'Pexels' };
      for (const prov of [...new Set(stock.map((c) => c.provider))]) {
        const authors = [...new Set(stock.filter((c) => c.provider === prov).map((c) => c.author))];
        lines.push(`Recursos visuales: ${authors.join(', ')} vía ${label[prov] ?? prov}.`);
      }
    }
    for (const m of music) lines.push(`Música: ${m.author} — ${m.license}.`);
  }
  return lines.join('\n');
}

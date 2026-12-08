import { findMention } from './cues';
import { builtinStyle, displayCharEm, fontFit, invertStyle, STYLES, timelineStyle, type StyleSystem } from './director-styles';
import type { CompositionType, DirectorTimeline, Scene, Storyboard } from './storyboard';

/**
 * Validador de calidad del Director (puro: lo usan el pipeline antes de renderizar y el editor en vivo).
 * Revisa legibilidad en móvil, contraste, ortografía básica, sincronía voz-animación, ritmo y variedad.
 * No bloquea el render: puntúa y explica qué mejorar.
 */
export type QualityLevel = 'error' | 'warn' | 'info';
export interface QualityIssue {
  level: QualityLevel;
  check: 'legibility' | 'contrast' | 'spelling' | 'sync' | 'pacing' | 'variety' | 'duration' | 'data' | 'media';
  sceneId: string | null;
  message: string;
}
export interface QualityReport {
  score: number;
  status: 'ok' | 'warn' | 'error';
  issues: QualityIssue[];
  checked: string[];
}

/* ------------------------------ contraste ------------------------------ */

function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const v = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0]! + 0.7152 * v[1]! + 0.0722 * v[2]!;
}

export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x! + 0.05) / (y! + 0.05);
}

function paletteIssues(style: StyleSystem, label: string): QualityIssue[] {
  const p = style.palette;
  const out: QualityIssue[] = [];
  const check = (fg: string, bg: string, min: number, what: string, level: QualityLevel) => {
    const r = contrastRatio(fg, bg);
    if (r < min) out.push({ level, check: 'contrast', sceneId: null, message: `${label}: contraste ${what} ${r.toFixed(1)}:1 (mínimo ${min}:1)` });
  };
  check(p.ink, p.background, 4.5, 'texto/fondo', 'error');
  check(p.ink, p.surface, 4.5, 'texto/tarjetas', 'error');
  check(p.onPrimary, p.primary, 3, 'texto sobre color principal', 'error');
  check(p.muted, p.background, 3, 'etiquetas/fondo', 'warn');
  return out;
}

/* ------------------------------ ortografía ------------------------------ */

/** Palabras frecuentes en guiones de negocio que casi siempre llevan tilde. */
const ACCENTS: Record<string, string> = {
  tambien: 'también', rapido: 'rápido', rapida: 'rápida', facil: 'fácil', dificil: 'difícil', automatico: 'automático', automatica: 'automática',
  automaticos: 'automáticos', automaticas: 'automáticas', dia: 'día', dias: 'días', telefono: 'teléfono', numero: 'número', numeros: 'números',
  tecnologia: 'tecnología', informacion: 'información', atencion: 'atención', solucion: 'solución', comunicacion: 'comunicación',
  automatizacion: 'automatización', despues: 'después', ademas: 'además', aqui: 'aquí', asi: 'así', ultimo: 'último', ultima: 'última',
  practico: 'práctico', economico: 'económico', metodo: 'método', analisis: 'análisis', pagina: 'página', publico: 'público', unico: 'único',
  facilmente: 'fácilmente', rapidamente: 'rápidamente', resenas: 'reseñas', resena: 'reseña', manana: 'mañana', ano: 'año', anos: 'años',
  segun: 'según', algun: 'algún', ningun: 'ningún', proposito: 'propósito', credito: 'crédito',
};

function spellingIssues(text: string, where: string, sceneId: string, lang: 'es' | 'en'): QualityIssue[] {
  const out: QualityIssue[] = [];
  const add = (m: string) => out.push({ level: 'warn', check: 'spelling', sceneId, message: `${where}: ${m}` });
  if (/ {2,}/.test(text)) add('espacios dobles');
  const dup = /\b(\p{L}{2,})\s+\1\b/iu.exec(text);
  if (dup) add(`palabra repetida «${dup[1]} ${dup[1]}»`);
  if (lang === 'es') {
    if ((text.match(/¿/g) ?? []).length !== (text.match(/\?/g) ?? []).length) add('signos de interrogación sin pareja (¿ … ?)');
    if ((text.match(/¡/g) ?? []).length !== (text.match(/!/g) ?? []).length) add('signos de exclamación sin pareja (¡ … !)');
    for (const w of text.split(/[^\p{L}]+/u)) {
      const fix = ACCENTS[w.toLowerCase()];
      if (fix && fix !== w.toLowerCase()) add(`«${w}» → «${fix}»`);
    }
  }
  if (/\s[,.;:]/.test(text)) add('espacio antes de un signo de puntuación');
  return out;
}

/* --------------------------- legibilidad (móvil) --------------------------- */

/** Ancho útil del titular a 1080 px de lado menor (ver makeLayout). */
const CONTENT_W: Record<string, number> = { '9:16': 840, '1:1': 920, '16:9': 1640 };

/** Cuerpo aproximado del titular por componente (px a 1080), igual que headlineSize/headlineBand. */
function headlinePx(s: Scene, vertical: boolean): number {
  const chars = s.onScreenText.length;
  const size = (max: number, min: number) => Math.max(min, Math.min(max, max - (chars - 14) * 1.9));
  if (s.composition === 'kinetic-title') return size(vertical ? 138 : 120, 70);
  if (s.composition === 'collage') return size(vertical ? 112 : 96, 64);
  if (s.composition === 'end-card') return vertical ? 62 : 54;
  if (['counter', 'progress', 'photo-focus', 'process', 'checklist'].includes(s.composition)) return 70;
  return size(vertical ? 84 : 72, vertical ? 56 : 50);
}

/** Duración mínima para que la animación del componente se vea completa (s). */
export function minSceneSec(s: Scene): number {
  const n = s.visual.items.length;
  const v = s.visual;
  const table: Partial<Record<CompositionType, number>> = {
    notifications: 1.4 + n * 0.45,
    chat: 1.2 + n * 0.9 + (v.value !== null ? 1.8 : 0) + (v.label ? 1.4 : 0),
    calendar: 2.6 + n * 0.5 + (v.label ? 1.6 : 0),
    flow: 2.2 + n * 0.5,
    'split-screen': 1.8 + n * 0.7,
    funnel: 3.4,
    'bar-chart': 2.4,
    'line-chart': 3.4,
    map: 3,
    timeline: 1.6 + n * 0.6,
    process: 1.4 + n * 0.6,
    checklist: 1.4 + n * 0.55,
    counter: 2.2,
    progress: 2.2,
    'end-card': 2.8,
    collage: 2.2,
    'network-title': 2.4,
    'data-scatter': 2 + n * 0.45,
    'data-converge': 3.4,
    query: 2.6,
    'statement-close': 3,
    canvas: 1.6 + Math.min(4, (s.layers?.length ?? 0) * 0.35),
  };
  return table[s.composition] ?? 1.8;
}

const SYNC_COMPONENTS: CompositionType[] = ['process', 'checklist', 'timeline', 'split-screen', 'flow', 'funnel'];

/** Evalúa un storyboard (y su línea de tiempo real, si existe). */
export function checkQuality(sb: Storyboard, opts: { format: '9:16' | '1:1' | '16:9'; language: 'es' | 'en'; requestedSec?: number; timeline?: DirectorTimeline | null; style?: StyleSystem }): QualityReport {
  const issues: QualityIssue[] = [];
  const vertical = opts.format === '9:16';
  const cw = CONTENT_W[opts.format]!;
  const style = opts.style ?? (opts.timeline ? timelineStyle(opts.timeline) : builtinStyle(sb.style));
  const upper = style.type.transform === 'uppercase';
  const durOf = (s: Scene, i: number) => {
    const ts = opts.timeline?.scenes[i];
    return ts && ts.scene.id === s.id ? ts.durationInFrames / opts.timeline!.fps : Math.max(s.durationSec, s.minDurationSec ?? 0);
  };

  // Contraste de las paletas en uso
  issues.push(...paletteIssues(style, style.name));
  if (sb.scenes.some((s) => s.inverted)) issues.push(...paletteIssues(invertStyle(style), `${style.name} (negativo)`));

  sb.scenes.forEach((s, i) => {
    const id = s.id;
    const n = i + 1;
    const dur = durOf(s, i);
    // Coherencia con el estilo de la escena (su look, si tiene): densidad de información y ritmo de edición
    const own = (s.look && opts.timeline?.styles?.[s.look]) || style;
    const maxItems = own.layout.density === 'sparse' ? 3 : own.layout.density === 'balanced' ? 4 : 6;
    if (s.visual.items.length > maxItems) issues.push({ level: 'warn', check: 'legibility', sceneId: id, message: `Escena ${n}: ${s.visual.items.length} elementos en un estilo de densidad ${own.layout.density === 'sparse' ? 'baja' : 'media'} (${own.name}); usa como máximo ${maxItems}.` });
    if ((own.rhythm.pace === 'rapid' || own.rhythm.pace === 'brisk') && dur > own.rhythm.shotSec[1] * 2 && s.layers.length === 0) issues.push({ level: 'info', check: 'pacing', sceneId: id, message: `Escena ${n}: ${dur.toFixed(1)} s es un plano largo para el ritmo de ${own.name} (${own.rhythm.shotSec[0]}–${own.rhythm.shotSec[1]} s); considera dividirla.` });
    // Legibilidad: la palabra más larga del titular debe caber en el ancho útil
    const px = headlinePx(s, vertical);
    const longest = s.onScreenText.split(/\s+/).reduce((a, w) => (w.length > a.length ? w : a), '');
    // Mismo cálculo que el render: escala del titular del estilo × corrección por anchura de su tipografía
    const wordW = longest.length * px * own.layout.headlineScale * fontFit(own) * displayCharEm(own);
    // TypePoster (staging.type giant/stack) ajusta el cuerpo midiendo el texto real: no aplica
    const poster = s.composition === 'kinetic-title' && !!s.staging && s.staging.type !== 'style';
    if (!poster && wordW > cw) issues.push({ level: 'error', check: 'legibility', sceneId: id, message: `Escena ${n}: «${longest}» no cabe en una línea a ese tamaño en ${opts.format}; acorta la palabra o el titular.` });
    const perLine = Math.max(6, Math.floor(cw / (px * (upper ? 0.66 : 0.58))));
    const lines = Math.ceil(s.onScreenText.length / perLine);
    if (lines > 4) issues.push({ level: 'warn', check: 'legibility', sceneId: id, message: `Escena ${n}: el titular ocupa ~${lines} líneas; en móvil conviene un máximo de 3–4.` });
    // Tiempo de lectura: titular + elementos
    // Los elementos «de ambiente» (notificaciones, citas, etiquetas) se ojean, no se leen enteros
    const count = (t: string) => t.split(/\s+/).filter(Boolean).length;
    const skim = ['notifications', 'calendar', 'collage', 'funnel', 'data-scatter', 'data-converge'].includes(s.composition) ? 0.5 : s.composition === 'query' ? 0.3 : 1;
    const textWords = Math.round(count(s.onScreenText) + skim * s.visual.items.reduce((a, it) => a + count(it.replace(/[|>]/g, ' ')), 0) + (s.composition === 'end-card' ? 0 : count(s.visual.label ?? '')));
    const readSec = 0.6 + textWords / 3.2;
    if (readSec > dur + 0.2) issues.push({ level: 'warn', check: 'legibility', sceneId: id, message: `Escena ${n}: ${textWords} palabras en pantalla para ${dur.toFixed(1)} s; no da tiempo a leerlas (≈${readSec.toFixed(1)} s).` });
    // Ortografía básica
    issues.push(...spellingIssues(s.onScreenText, `Escena ${n} (texto)`, id, opts.language));
    issues.push(...spellingIssues(s.narration, `Escena ${n} (narración)`, id, opts.language));
    s.visual.items.forEach((it, k) => issues.push(...spellingIssues(it.replace(/^(>|✕|x|\?)\s+/i, ''), `Escena ${n} (elemento ${k + 1})`, id, opts.language)));
    if (s.visual.label) issues.push(...spellingIssues(s.visual.label, `Escena ${n} (rótulo)`, id, opts.language));
    // Video pedido donde no hay hueco de imagen
    if (s.visual.media === 'video' && !(s.composition === 'photo-focus' || s.composition === 'collage' || (s.layers ?? []).some((l) => l.type === 'image')))
      issues.push({ level: 'warn', check: 'media', sceneId: id, message: `Escena ${n}: visual.media = video, pero ${s.composition} no muestra imagen (usa photo-focus, collage o una capa image).` });
    else if (s.visual.media === 'video' && !s.visual.assetQuery) issues.push({ level: 'warn', check: 'media', sceneId: id, message: `Escena ${n}: visual.media = video sin assetQuery.` });
    // Cifras sin fuente fuera de contadores/gráficos: deben ser ejemplos rotulados como tales o llevar fuente
    const DATA_EXEMPT: CompositionType[] = ['counter', 'progress', 'bar-chart', 'line-chart', 'map', 'query', 'calendar', 'timeline', 'chat'];
    const textWithNumbers = [s.onScreenText, ...s.visual.items, s.visual.label ?? ''].find((t) => /\d+\s?%|\$\s?\d|\d[\d.,]*\s?(millones|mil|veces|x\b)|\b\d{2,}\b/i.test(t));
    if (textWithNumbers && !s.visual.source && !s.visual.data && !DATA_EXEMPT.includes(s.composition) && !/ejemplo|ilustrativ|example|illustrative/i.test([s.visual.label, s.onScreenText, ...s.visual.items].join(' ')))
      issues.push({ level: 'warn', check: 'data', sceneId: id, message: `Escena ${n}: cifra sin fuente («${textWithNumbers}»); añade la fuente o rotúlala como ejemplo.` });
    // Sincronía: los elementos que la voz no nombra aparecen por reparto uniforme
    if (SYNC_COMPONENTS.includes(s.composition) && s.visual.items.length) {
      const words = s.narration.split(/\s+/).map((t, k) => ({ text: t, start: k, end: k }));
      const parts = s.visual.items.map((it) => (s.composition === 'timeline' || s.composition === 'split-screen' ? (it.split('|')[1] ?? it) : it));
      const missing = parts.filter((it) => findMention(it, words) < 0);
      if (missing.length === parts.length) issues.push({ level: 'warn', check: 'sync', sceneId: id, message: `Escena ${n}: la narración no nombra ningún elemento (${missing.join(', ')}); aparecerán a ritmo fijo, no cuando la voz los diga.` });
      else if (missing.length) issues.push({ level: 'info', check: 'sync', sceneId: id, message: `Escena ${n}: la voz no nombra «${missing.join('», «')}»; ese elemento entra a ritmo fijo.` });
    }
    // Composición de capas: textos que se solapan o no caben en su caja (geometría declarada)
    const textLayers = s.layers.map((l, k) => ({ l, k })).filter(({ l }) => ['text', 'badge', 'card', 'counter'].includes(l.type));
    for (let a = 0; a < textLayers.length; a++)
      for (let b = a + 1; b < textLayers.length; b++) {
        const A = textLayers[a]!.l;
        const B = textLayers[b]!.l;
        const ox = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x);
        const oy = Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y);
        if (ox > 0.01 && oy > 0.01) issues.push({ level: 'warn', check: 'legibility', sceneId: id, message: `Escena ${n}: las capas de texto ${textLayers[a]!.k + 1} y ${textLayers[b]!.k + 1} se solapan.` });
      }
    const LAYER_PX = { s: 34, m: 48, l: 72, xl: 108 } as const;
    for (const { l, k } of textLayers.filter(({ l }) => l.type === 'text')) {
      const areaW = cw * l.w;
      const px = LAYER_PX[l.size];
      const perLine = Math.max(4, Math.floor(areaW / (px * (upper ? 0.66 : 0.58))));
      const needH = Math.ceil(l.text.length / perLine) * px * 1.05;
      const areaH = (vertical ? 760 : 520) * l.h;
      if (needH > areaH * 1.15) issues.push({ level: 'warn', check: 'legibility', sceneId: id, message: `Escena ${n}: el texto de la capa ${k + 1} no cabe en su caja (usa un tamaño menor o una caja mayor).` });
    }
    // Duración suficiente para la animación del componente
    const need = minSceneSec(s);
    if (dur + 0.05 < need) issues.push({ level: 'warn', check: 'pacing', sceneId: id, message: `Escena ${n}: ${s.composition} necesita ~${need.toFixed(1)} s para completar su animación y dura ${dur.toFixed(1)} s (sube la duración mínima o quita elementos).` });
    if (s.composition === 'kinetic-title' && dur > 7) issues.push({ level: 'warn', check: 'pacing', sceneId: id, message: `Escena ${n}: ${dur.toFixed(1)} s con solo un titular resulta estática; usa un componente con más movimiento o divide la narración.` });
  });

  // Variedad y ritmo global
  const comps = sb.scenes.map((s) => s.composition);
  const titles = comps.filter((c) => c === 'kinetic-title').length;
  if (sb.scenes.length >= 5 && titles / sb.scenes.length > 0.5) issues.push({ level: 'warn', check: 'variety', sceneId: null, message: `${titles} de ${sb.scenes.length} escenas son solo titulares: el video se parecerá a una presentación de diapositivas.` });
  const distinct = new Set(comps).size;
  const wanted = Math.min(6, Math.ceil(sb.scenes.length * 0.6));
  if (sb.scenes.length >= 5 && distinct < wanted) issues.push({ level: 'warn', check: 'variety', sceneId: null, message: `Solo ${distinct} componentes distintos en ${sb.scenes.length} escenas (se esperan al menos ${wanted}); alterna interfaces, diagramas y tipografía.` });
  for (let i = 2; i < sb.scenes.length; i++) {
    const t = [sb.scenes[i - 2]!, sb.scenes[i - 1]!, sb.scenes[i]!].map((s) => s.transition);
    if (t[0] !== 'cut' && t[0] === t[1] && t[1] === t[2]) issues.push({ level: 'info', check: 'variety', sceneId: sb.scenes[i]!.id, message: `Escenas ${i - 1}–${i + 1}: la misma transición (${t[0]}) tres veces seguidas.` });
  }
  const total = sb.scenes.reduce((a, s, i) => a + durOf(s, i), 0);
  if (total / sb.scenes.length > 6.5) issues.push({ level: 'warn', check: 'pacing', sceneId: null, message: `Escenas de ${(total / sb.scenes.length).toFixed(1)} s de media: para redes conviene un cambio visual cada 3–5 s.` });
  if (opts.requestedSec && opts.timeline) {
    const real = opts.timeline.durationInFrames / opts.timeline.fps;
    if (Math.abs(real - opts.requestedSec) / opts.requestedSec > 0.15) issues.push({ level: 'warn', check: 'duration', sceneId: null, message: `Duración ${real.toFixed(1)} s frente a ${opts.requestedSec} s pedidos.` });
  }

  const errors = issues.filter((x) => x.level === 'error').length;
  const warns = issues.filter((x) => x.level === 'warn').length;
  const infos = issues.filter((x) => x.level === 'info').length;
  return {
    score: Math.max(0, Math.min(100, 100 - errors * 15 - warns * 4 - infos)),
    status: errors ? 'error' : warns ? 'warn' : 'ok',
    issues,
    checked: ['legibilidad en móvil', 'contraste', 'ortografía', 'cifras con fuente', 'sincronía voz-animación', 'ritmo', 'variedad', 'duración'],
  };
}

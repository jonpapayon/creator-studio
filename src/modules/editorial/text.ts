/** Utilidades de texto en español (sin dependencias). */

export function stripAccents(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Normaliza una palabra para comparar: minúsculas, sin acentos ni puntuación. */
export function norm(word: string): string {
  return stripAccents(word.toLowerCase()).replace(/[^a-z0-9ñ%$]/g, '');
}

export function tokenize(text: string): string[] {
  return text
    .replace(/[#*_>`]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length]!;
}

/** Similitud 0-1 entre dos palabras normalizadas. */
export function similarity(a: string, b: string): number {
  const na = norm(a);
  const nb = norm(b);
  if (!na && !nb) return 1;
  return 1 - levenshtein(na, nb) / Math.max(na.length, nb.length);
}

export const STOPWORDS = new Set(
  (
    'a al algo algunas algunos ante antes aquel aquella aquello aqui asi aun aunque bajo bien cada casi como con contra cual cuales cuando de del desde donde dos el ella ellas ello ellos en entre era eran eres es esa esas ese eso esos esta estaba estado estan estar estas este esto estos estoy fue fueron ha habia han hasta hay he la las le les lo los mas me mi mis mucho muy nada ni no nos nosotros o os otra otro para pero poco por porque que quien se sea segun ser si sido sin sobre solo son su sus tambien tan tanto te tener tengo ti tiene tienen todo todos tu tus un una uno unos unas usted vamos voy y ya yo ok bueno pues entonces osea o sea digamos tipo verdad vale va van ir hacer hace hacen puede pueden quiero quieres quiere imagina imaginate decir dice digo cosa cosas forma manera vez veces aqui alla ahi este esta mismo misma'
  ).split(/\s+/),
);

export function isStopword(w: string): boolean {
  return STOPWORDS.has(norm(w));
}

const UNITS: Record<string, number> = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
  veinte: 20, veintiuno: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, treinta: 30, cuarenta: 40,
  cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, doscientos: 200,
  trescientos: 300, cuatrocientos: 400, quinientos: 500, seiscientos: 600, setecientos: 700, ochocientos: 800, novecientos: 900,
};
const SCALES: Record<string, number> = { mil: 1e3, millon: 1e6, millones: 1e6, billon: 1e12, billones: 1e12 };

export interface ParsedNumber {
  value: number;
  /** Índices [inicio, fin) de las palabras que componen la cifra. */
  from: number;
  to: number;
  unit: 'percent' | 'currency' | 'year' | 'plain';
  display: string;
}

function formatEs(n: number): string {
  if (n >= 1e9 && n % 1e9 === 0) return `${n / 1e9} mil millones`;
  if (n >= 1e6 && n % 1e5 === 0) return `${(n / 1e6).toLocaleString('es-MX')} millones`;
  return n.toLocaleString('es-MX');
}

/**
 * Detecta cifras en una secuencia de palabras: "25%", "1,500", "$300",
 * "veinticinco por ciento", "tres millones de pesos", "2024".
 */
export function findNumbers(words: string[]): ParsedNumber[] {
  const out: ParsedNumber[] = [];
  let i = 0;
  while (i < words.length) {
    const raw = words[i]!;
    const w = norm(raw);
    // Cifras con dígitos
    const dm = raw.replace(/[¿¡"'(),.;:!?]+$/g, '').match(/^(\$|US\$)?(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)(%|k|mil)?$/i);
    if (dm) {
      const numStr = dm[2]!;
      let value = /^\d{1,3}([.,]\d{3})+$/.test(numStr) ? Number(numStr.replace(/[.,]/g, '')) : Number(numStr.replace(',', '.'));
      let to = i + 1;
      let unit: ParsedNumber['unit'] = dm[1] ? 'currency' : dm[3] === '%' ? 'percent' : 'plain';
      const next = norm(words[to] ?? '');
      if (SCALES[next]) {
        value *= SCALES[next]!;
        to++;
      }
      if (norm(words[to] ?? '') === 'por' && norm(words[to + 1] ?? '') === 'ciento') {
        unit = 'percent';
        to += 2;
      }
      if (/^(pesos|dolares|euros|usd|mxn)$/.test(norm(words[to] ?? '')) || (norm(words[to] ?? '') === 'de' && /^(pesos|dolares|euros)$/.test(norm(words[to + 1] ?? '')))) {
        unit = 'currency';
        to += norm(words[to] ?? '') === 'de' ? 2 : 1;
      }
      if (unit === 'plain' && value >= 1900 && value <= 2100 && Number.isInteger(value) && !/[.,]/.test(numStr)) unit = 'year';
      const display = unit === 'percent' ? `${value.toLocaleString('es-MX')}%` : unit === 'currency' ? `$${formatEs(value)}` : unit === 'year' ? String(value) : formatEs(value);
      out.push({ value, from: i, to, unit, display });
      i = to;
      continue;
    }
    // Cifras en palabras
    if (UNITS[w] !== undefined && !(w === 'un' || w === 'una' || w === 'uno') || (SCALES[w] && i > 0)) {
      let total = 0;
      let current = 0;
      let to = i;
      while (to < words.length) {
        const t = norm(words[to]!);
        if (UNITS[t] !== undefined) current += UNITS[t]!;
        else if (t === 'y' && UNITS[norm(words[to + 1] ?? '')] !== undefined && current > 0) {
          /* "treinta y cinco" */
        } else if (SCALES[t]) {
          current = (current || 1) * SCALES[t]!;
          if (SCALES[t]! >= 1e6) {
            total += current;
            current = 0;
          }
        } else break;
        to++;
      }
      total += current;
      let unit: ParsedNumber['unit'] = 'plain';
      if (norm(words[to] ?? '') === 'por' && norm(words[to + 1] ?? '') === 'ciento') {
        unit = 'percent';
        to += 2;
      } else if (/^(pesos|dolares|euros)$/.test(norm(words[to] ?? '')) || (norm(words[to] ?? '') === 'de' && /^(pesos|dolares|euros)$/.test(norm(words[to + 1] ?? '')))) {
        unit = 'currency';
        to += norm(words[to] ?? '') === 'de' ? 2 : 1;
      }
      // Solo cifras con peso informativo (evita "dos cosas", "tres veces" sin unidad salvo >= 10)
      if (total > 0 && (unit !== 'plain' || total >= 10)) {
        const display = unit === 'percent' ? `${total}%` : unit === 'currency' ? `$${formatEs(total)}` : formatEs(total);
        out.push({ value: total, from: i, to, unit, display });
      }
      i = Math.max(to, i + 1);
      continue;
    }
    i++;
  }
  return out;
}

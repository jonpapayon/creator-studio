import React from 'react';
import { normWord } from '../../../shared/cues';
import type { StyleSystem } from '../../../shared/director-styles';
import { Icon, type IconName } from '../icons';
import { highlightColor, rand, uiBorder, uiRadius, uiShadow } from '../kit';

/**
 * Tarjetas de información empresarial ficticias (con apariencia de software real) para los componentes
 * data-scatter y data-converge. El tipo se deduce del texto del elemento; las cifras son decorativas.
 */
export type CardKind = 'chat' | 'receipt' | 'appointment' | 'client' | 'sheet' | 'cancel' | 'notebook' | 'memory' | 'generic';

const KINDS: Array<[CardKind, string[]]> = [
  ['chat', ['conversacion', 'conversaciones', 'chat', 'mensaje', 'mensajes', 'whatsapp']],
  ['receipt', ['venta', 'ventas', 'comprobante', 'comprobantes', 'ticket', 'tickets', 'compra', 'compras', 'pago', 'pagos']],
  ['appointment', ['cita', 'citas', 'agenda', 'reserva', 'reservas']],
  ['client', ['cliente', 'clientes', 'contacto', 'contactos']],
  ['sheet', ['excel', 'hoja', 'hojas', 'calculo', 'spreadsheet']],
  ['cancel', ['cancelacion', 'cancelaciones', 'cancelan', 'cancelada']],
  ['notebook', ['libreta', 'libretas', 'notas', 'cuaderno']],
  ['memory', ['memoria', 'dueno', 'cabeza']],
];

export function cardKind(text: string): CardKind {
  const w = text.split(/\s+/).map(normWord);
  for (const [k, keys] of KINDS) if (w.some((x) => keys.includes(x))) return k;
  return 'generic';
}

const ICON: Record<CardKind, IconName> = { chat: 'chat', receipt: 'money', appointment: 'calendar', client: 'users', sheet: 'chart', cancel: 'cross', notebook: 'mail', memory: 'bolt', generic: 'dot' };

/** Posiciones dispersas deterministas (fracciones del área), sin solaparse demasiado. */
export function scatterSpots(n: number, seed = 1): Array<{ x: number; y: number; r: number }> {
  const base = [
    { x: 0.04, y: 0.02 },
    { x: 0.5, y: 0.1 },
    { x: 0.12, y: 0.36 },
    { x: 0.56, y: 0.44 },
    { x: 0.02, y: 0.68 },
    { x: 0.5, y: 0.76 },
  ];
  return base.slice(0, n).map((b, i) => ({ x: b.x + (rand(i * 9.1 + seed) - 0.5) * 0.06, y: b.y + (rand(i * 4.7 + seed) - 0.5) * 0.05, r: (rand(i * 2.3 + seed) - 0.5) * 12 }));
}

export const InfoCard: React.FC<{ label: string; style: StyleSystem; u: number; w: number; seed: number }> = ({ label, style, u, w, seed }) => {
  const p = style.palette;
  const kind = cardKind(label);
  const outline = style.surface.kind === 'outline';
  const line = (width: string, k = 0) => <div key={k} style={{ height: 10 * u, width, backgroundColor: p.ink, opacity: 0.14, marginTop: 10 * u }} />;
  const mono: React.CSSProperties = { fontFamily: style.fonts.label, fontSize: 22 * u, color: p.muted, textTransform: 'uppercase', letterSpacing: 0.5 * u };
  const amount = (k: number) => `$${(120 + Math.round(rand(seed * 3 + k) * 880)).toLocaleString('es-MX')}`;
  let body: React.ReactNode;
  switch (kind) {
    case 'chat':
      body = (
        <>
          <div style={{ alignSelf: 'flex-start', backgroundColor: p.background, padding: `${8 * u}px ${12 * u}px`, fontSize: 22 * u, fontFamily: style.fonts.text, border: outline ? `${3 * u}px solid ${p.ink}` : 'none', width: '62%', height: 30 * u, boxSizing: 'border-box' }} />
          {/* Burbujas sin texto: la tarjeta sugiere una conversación sin inventar frases que contradigan la narración */}
          <div style={{ alignSelf: 'flex-end', marginTop: 8 * u, backgroundColor: p.primary, width: '44%', height: 30 * u }} />
        </>
      );
      break;
    case 'receipt':
      body = (
        <>
          {[0, 1, 2].map((k) => (
            <div key={k} style={{ display: 'flex', justifyContent: 'space-between', ...mono, color: p.ink, marginTop: 6 * u }}>
              <span>ITEM {k + 1}</span>
              <span>{amount(k)}</span>
            </div>
          ))}
          <div style={{ borderTop: `${3 * u}px dashed ${p.ink}`, marginTop: 8 * u, paddingTop: 6 * u, display: 'flex', justifyContent: 'space-between', ...mono, color: p.ink, fontWeight: 700 }}>
            <span>TOTAL</span>
            <span>{amount(9)}</span>
          </div>
        </>
      );
      break;
    case 'appointment':
      body = (
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 * u }}>
          <div style={{ width: 70 * u, textAlign: 'center', backgroundColor: p.primary, color: p.onPrimary, fontFamily: style.fonts.display, fontWeight: 700, lineHeight: 1, padding: `${6 * u}px 0` }}>
            <div style={{ fontSize: 18 * u }}>MAR</div>
            <div style={{ fontSize: 40 * u }}>{12 + Math.floor(rand(seed) * 15)}</div>
          </div>
          <div style={{ ...mono, color: p.ink }}>
            <div>10:30</div>
            <div style={{ color: p.muted }}>CONFIRMADA</div>
          </div>
        </div>
      );
      break;
    case 'client':
      body = (
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 * u }}>
          <div style={{ width: 62 * u, height: 62 * u, borderRadius: style.radius ? '50%' : 0, backgroundColor: highlightColor(style), border: outline ? `${3 * u}px solid ${p.ink}` : 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: style.fonts.display, fontWeight: 700, fontSize: 26 * u, color: p.ink }}>
            {['MR', 'JL', 'AC', 'SG'][Math.floor(rand(seed) * 4)]}
          </div>
          <div style={{ flex: 1 }}>
            {line('80%')}
            {line('50%', 1)}
          </div>
        </div>
      );
      break;
    case 'sheet':
      body = (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 3 * u }}>
          {Array.from({ length: 12 }, (_, k) => (
            <div key={k} style={{ height: 22 * u, backgroundColor: k < 4 ? p.ink : rand(seed + k) > 0.8 ? highlightColor(style) : p.background, opacity: k < 4 ? 0.85 : 1, border: `${1.5 * u}px solid ${p.ink}33` }} />
          ))}
        </div>
      );
      break;
    case 'cancel':
      body = (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 * u }}>
          <div style={{ width: 52 * u, height: 52 * u, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: p.ink }}>
            <Icon name="cross" size={32 * u} color={p.primary} stroke={3.2} />
          </div>
          <div style={{ ...mono, color: p.ink }}>
            <div style={{ textDecoration: 'line-through' }}>CITA 16:00</div>
            <div style={{ color: p.primary }}>CANCELADA</div>
          </div>
        </div>
      );
      break;
    case 'notebook':
      body = (
        <div style={{ backgroundImage: `repeating-linear-gradient(${p.surface} 0 ${20 * u}px, ${p.ink}22 ${20 * u}px ${22 * u}px)`, height: 80 * u, borderLeft: `${4 * u}px solid ${p.primary}`, paddingLeft: 10 * u, fontFamily: 'cursive', fontSize: 20 * u, color: p.ink, lineHeight: `${22 * u}px` }}>
          Llamar a Luis… ¿martes?
        </div>
      );
      break;
    case 'memory':
      body = <div style={{ fontFamily: style.fonts.display, fontWeight: 700, fontSize: 64 * u, color: p.primary, lineHeight: 1 }}>¿…?</div>;
      break;
    default:
      body = (
        <>
          {line('90%')}
          {line('60%', 1)}
        </>
      );
  }
  return (
    <div style={{ width: w, padding: 18 * u, boxSizing: 'border-box', backgroundColor: p.surface, color: p.ink, border: uiBorder(style, u, true), borderRadius: uiRadius(style, u, 0.6), boxShadow: uiShadow(style, u, 0.7), display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 * u, marginBottom: 12 * u }}>
        <Icon name={ICON[kind]} size={30 * u} color={p.ink} stroke={2.4} />
        <span style={{ fontFamily: style.fonts.label, fontWeight: 700, fontSize: 22 * u, textTransform: 'uppercase', letterSpacing: 0.5 * u, color: p.ink }}>{label}</span>
      </div>
      {body}
    </div>
  );
};

import React from 'react';
import LUCIDE_NODES from 'lucide-static/icon-nodes.json';
import { normWord } from '../../shared/cues';

/**
 * Iconos vectoriales propios (rejilla de 24, trazo). Genéricos a propósito: sin logotipos de marcas.
 * `iconFor` elige el icono por palabras clave del texto del elemento (es/en).
 */
export type IconName = 'chat' | 'calendar' | 'users' | 'bell' | 'star' | 'refresh' | 'mail' | 'clock' | 'money' | 'bolt' | 'check' | 'phone' | 'chart' | 'store' | 'cross' | 'database' | 'send' | 'dot';

const PATHS: Record<IconName, string> = {
  chat: 'M4 5h16v11H9l-5 4z',
  calendar: 'M4 6h16v14H4z M4 10h16 M8 3v5 M16 3v5',
  users: 'M9 11a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7z M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5 M16 4.3a3.3 3.3 0 0 1 0 6.4 M18 14.8c2 .7 3.2 2.4 3.5 5.2',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4z M10 20.5a2 2 0 0 0 4 0',
  star: 'M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8 6.6 19.7l1.1-6.1L3.2 9.4l6.1-.8z',
  refresh: 'M20 11a8 8 0 0 0-14.3-4.6L4 8 M4 4v4h4 M4 13a8 8 0 0 0 14.3 4.6L20 16 M20 20v-4h-4',
  mail: 'M3 6h18v12H3z M3 7l9 6 9-6',
  clock: 'M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18z M12 7v5l3.5 2',
  money: 'M3 7h18v10H3z M12 14.5a2.5 2.5 0 1 0 0-5a2.5 2.5 0 0 0 0 5z M6 10v4 M18 10v4',
  bolt: 'M13 2L5 13h6l-1 9 8-11h-6z',
  check: 'M4 12.5l5 5L20 6.5',
  phone: 'M7 2h10v20H7z M11 18.5h2',
  chart: 'M4 20V10 M10 20V4 M16 20v-7 M21 20H3',
  store: 'M3 9l1.5-5h15L21 9 M3 9h18v2a3 3 0 0 1-6 0a3 3 0 0 1-6 0a3 3 0 0 1-6 0z M5 13v7h14v-7',
  cross: 'M5 5l14 14 M19 5L5 19',
  database: 'M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3z M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5 M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  send: 'M3 11l18-8-8 18-2-8z',
  dot: 'M12 15a3 3 0 1 0 0-6a3 3 0 0 0 0 6z',
};

/** Nombres de los iconos propios. */
export const OWN_ICONS: ReadonlySet<string> = new Set(Object.keys(PATHS));

const KEYWORDS: Array<[IconName, string[]]> = [
  ['chat', ['whatsapp', 'mensaje', 'mensajes', 'chat', 'message', 'messages', 'conversacion', 'dm', 'inbox', 'atencion', 'responde', 'respuesta']],
  ['calendar', ['calendario', 'agenda', 'agendar', 'cita', 'citas', 'calendar', 'appointment', 'booking', 'reserva', 'reservas']],
  ['database', ['base', 'crm', 'datos', 'database', 'data', 'registro']],
  ['users', ['cliente', 'clientes', 'customer', 'customers', 'contacto', 'contactos', 'leads', 'usuarios', 'equipo', 'team']],
  ['bell', ['recordatorio', 'recordatorios', 'reminder', 'alerta', 'aviso', 'notificacion', 'notificaciones']],
  ['star', ['resena', 'resenas', 'review', 'reviews', 'opinion', 'valoracion', 'estrella']],
  ['refresh', ['seguimiento', 'follow', 'followup', 'recontacto', 'repetir', 'automatico', 'automatica']],
  ['mail', ['correo', 'email', 'mail', 'newsletter']],
  ['clock', ['tiempo', 'reloj', 'hora', 'horas', 'minutos', 'espera', 'time', 'wait', 'tarde', 'inmediata', 'inmediato']],
  ['money', ['venta', 'ventas', 'pago', 'pagos', 'dinero', 'ingresos', 'sales', 'revenue', 'precio']],
  ['bolt', ['sistema', 'automatizacion', 'automatizar', 'ia', 'ai', 'flujo', 'system', 'automation']],
  ['store', ['negocio', 'tienda', 'local', 'business', 'shop']],
  ['chart', ['grafico', 'resultados', 'metricas', 'crecimiento', 'growth', 'chart']],
  ['phone', ['telefono', 'llamada', 'movil', 'phone', 'call']],
  ['send', ['enviar', 'enviado', 'enviada', 'send', 'sent']],
];

export function iconFor(text: string): IconName {
  const words = text.split(/[\s|/.,:]+/).map(normWord);
  for (const [icon, keys] of KEYWORDS) if (words.some((w) => keys.includes(w))) return icon;
  return 'dot';
}

export const Icon: React.FC<{ name: IconName; size: number; color: string; stroke?: number; draw?: number; fill?: string }> = ({ name, size, color, stroke = 2, draw = 1, fill = 'none' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" style={{ flex: 'none', overflow: 'visible' }}>
    <path d={PATHS[name]} fill={fill} stroke={color} strokeWidth={stroke} strokeLinecap="square" strokeLinejoin="miter" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - draw} />
  </svg>
);


/**
 * Lucide (ISC, ~2.000 iconos de trazo en rejilla de 24): para capas icon cuyo texto es un nombre de Lucide
 * en kebab-case (receipt, hand-coins, trending-down…). Mismo dibujado por trazo que los iconos propios.
 */
type LucideNode = [string, Record<string, string>];
const LUCIDE = LUCIDE_NODES as unknown as Record<string, LucideNode[]>;
const camel = (k: string) => k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

export function isLucideIcon(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(LUCIDE, name);
}

export const LucideIcon: React.FC<{ name: string; size: number; color: string; stroke?: number; draw?: number }> = ({ name, size, color, stroke = 2, draw = 1 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" style={{ overflow: 'visible' }}>
    {(LUCIDE[name] ?? []).map(([tag, attrs], i) =>
      React.createElement(tag, {
        key: i,
        ...Object.fromEntries(Object.entries(attrs).map(([k, v]) => [camel(k), v])),
        fill: 'none',
        stroke: color,
        strokeWidth: stroke,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        pathLength: 1,
        strokeDasharray: 1,
        strokeDashoffset: 1 - draw,
      }),
    )}
  </svg>
);

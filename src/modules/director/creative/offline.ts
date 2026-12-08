import { resolveTransition } from '../../../shared/director-styles';
import { resolveMainStyle } from '../style-registry';
import { StoryboardSchema, type Storyboard, type VideoRequest } from '../../../shared/storyboard';
import type { CreativeBrief, CreativeDirector } from './director';
import type { Script, ScriptGenerator } from './script';
import type { StoryboardGenerator } from './storyboard';
import { toStoryboard } from './storyboard';

/**
 * Respaldo local sin IA (sin coste, sin conexión). Estructura narrativa fija:
 * gancho → desarrollo por frases del prompt → cierre. Útil para pruebas y para trabajar sin red;
 * la calidad editorial es claramente inferior a la del proveedor LLM.
 */
function sentences(prompt: string): string[] {
  return prompt
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?¿¡])\s+|;\s+/)
    .map((s) => s.trim().replace(/^[-•]\s*/, ''))
    .filter((s) => s.length > 3);
}

function headline(s: string): string {
  const w = s.replace(/[.!?¿¡,;:]/g, '').split(/\s+/).filter(Boolean);
  return w.slice(0, Math.min(6, w.length)).join(' ');
}

export class OfflineCreative implements CreativeDirector, ScriptGenerator, StoryboardGenerator {
  async brief(req: VideoRequest): Promise<CreativeBrief> {
    const first = sentences(req.prompt)[0] ?? req.prompt;
    const es = req.language === 'es';
    return {
      objective: first,
      audience: es ? 'Público general curioso' : 'Curious general audience',
      keyMessage: first,
      tone: es ? 'claro, directo' : 'clear, direct',
      hook: first,
      title: headline(first),
    };
  }

  async script(req: VideoRequest, brief: CreativeBrief): Promise<Script> {
    const parts = sentences(req.prompt);
    const es = req.language === 'es';
    const beats: Script['beats'] = [{ narration: brief.hook, purpose: 'hook' }];
    for (const p of parts.slice(1, 5)) beats.push({ narration: p, purpose: 'explanation' });
    beats.push({ narration: es ? 'Ahora ya sabes lo esencial.' : 'Now you know the essentials.', purpose: 'payoff' });
    while (beats.length < 3) beats.splice(1, 0, { narration: brief.keyMessage, purpose: 'context' });
    return { beats };
  }

  async storyboard(req: VideoRequest, brief: CreativeBrief, script: Script): Promise<Storyboard> {
    const cycle = ['kinetic-title', 'checklist', 'kinetic-title', 'process'] as const;
    const allowed = resolveMainStyle(req).transitions.filter((t) => t !== 'zoom' && t !== 'fade');
    const transitions = allowed.length ? allowed : (['cut'] as const);
    const scenes = script.beats.map((b, i) => {
      const isLast = i === script.beats.length - 1;
      const composition = i === 0 || isLast ? 'kinetic-title' : cycle[i % cycle.length]!;
      const words = headline(b.narration).split(' ');
      const items = composition === 'kinetic-title' ? [] : [words.slice(0, 2).join(' '), words.slice(2, 4).join(' ') || words[0]!].filter(Boolean);
      return {
        narration: b.narration,
        onScreenText: headline(b.narration),
        composition,
        emphasis: words[words.length - 1] ?? null,
        items,
        series: [],
        inverted: isLast,
        layers: [],
        look: null,
        purpose: null,
        staging: null,
        value: null,
        prefix: null,
        suffix: null,
        label: null,
        source: null,
        assetQuery: null,
        camera: 'push-in' as const,
        transition: isLast ? resolveTransition(resolveMainStyle(req), 'fade') : transitions[i % transitions.length]!,
        sfx: i === 0 ? ('none' as const) : ('whoosh' as const),
      };
    });
    return StoryboardSchema.parse(toStoryboard(req, brief, scenes));
  }
}

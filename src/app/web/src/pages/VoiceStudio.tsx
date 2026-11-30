import React, { useEffect, useMemo, useState } from 'react';
import { director, type VoiceEntry, type VoiceSample, type VoiceStyle } from '../api';
import { ROLE_LABELS } from '../../../../shared/narration';

const QUALITY: Record<VoiceEntry['quality'], string> = { basic: 'Básica', good: 'Buena', high: 'Alta', premium: 'Premium' };
const PAUSES: Array<{ id: VoiceStyle['pauses']; label: string }> = [
  { id: 'tight', label: 'Ágiles' },
  { id: 'natural', label: 'Naturales' },
  { id: 'relaxed', label: 'Amplias' },
];

interface Result {
  voice: VoiceEntry;
  sample?: VoiceSample;
  error?: string;
  busy?: boolean;
}

/**
 * Voice Studio: elegir y comparar voces con la dirección de narración aplicada antes de producir.
 * Con ?project=<id> usa el guion del proyecto y permite regenerar solo su narración.
 */
export function VoiceStudio({ projectId }: { projectId: string | null }) {
  const [voices, setVoices] = useState<VoiceEntry[]>([]);
  const [language, setLanguage] = useState<'es' | 'en'>('es');
  const [voice, setVoice] = useState<string>('');
  const [speed, setSpeed] = useState(1);
  const [style, setStyle] = useState<VoiceStyle>({ expressiveness: 0.6, intensity: 0.5, pauses: 'natural' });
  const [text, setText] = useState('');
  const [useScript, setUseScript] = useState(Boolean(projectId));
  const [compare, setCompare] = useState<string[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [paidOk, setPaidOk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);

  useEffect(() => {
    director
      .voices()
      .then((r) => {
        setVoices(r.voices);
        setVoice(r.defaults.es);
        setText(r.sample.es);
      })
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!projectId) return;
    director.project(projectId).then((d) => {
      setLanguage(d.request.language);
      if (d.request.voice) setVoice(d.request.voice);
      setSpeed(d.request.voiceSpeed);
      if (d.request.voiceStyle) setStyle(d.request.voiceStyle);
    });
  }, [projectId]);

  const forLang = useMemo(() => voices.filter((v) => v.locale.startsWith(language) || v.provider === 'openai'), [voices, language]);
  const groups = useMemo(() => {
    const g = new Map<string, VoiceEntry[]>();
    for (const v of forLang) g.set(v.provider, [...(g.get(v.provider) ?? []), v]);
    return [...g.entries()];
  }, [forLang]);
  const current = voices.find((v) => v.id === voice);
  const anyPaid = [voice, ...compare].some((id) => voices.find((v) => v.id === id)?.paid);

  const generate = async (ids: string[]) => {
    setError(null);
    const list = ids.map((id) => voices.find((v) => v.id === id)).filter((v): v is VoiceEntry => Boolean(v));
    setResults(list.map((v) => ({ voice: v, busy: true })));
    for (const v of list) {
      try {
        const sample = await director.voiceSample({ voice: v.id, speed, language, style, text: useScript ? undefined : text, projectId: useScript && projectId ? projectId : undefined, allowPaid: paidOk });
        setResults((r) => r.map((x) => (x.voice.id === v.id ? { voice: v, sample } : x)));
      } catch (e) {
        setResults((r) => r.map((x) => (x.voice.id === v.id ? { voice: v, error: (e as Error).message } : x)));
      }
    }
  };

  const apply = async (id: string) => {
    if (!projectId) return;
    setApplying(true);
    try {
      await director.regenerateNarration(projectId, { voice: id, voiceSpeed: speed, voiceStyle: style, allowPaid: paidOk, render: true });
      location.hash = `#/director/${projectId}`;
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="voice-studio">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Voice Studio</h1>
        {projectId && <a className="btn ghost" href={`#/director/${projectId}`}>← Volver al proyecto</a>}
      </div>
      <p className="muted">Elige, ajusta y compara voces con la dirección de narración aplicada (papel de cada frase, énfasis y pausas por sentido) antes de producir el video.</p>

      <div className="vs-grid">
        <section>
          <div className="field">
            <label>Idioma y acento</label>
            <div className="segmented">
              <button className={language === 'es' ? 'sel' : ''} onClick={() => setLanguage('es')}>Español (México)</button>
              <button className={language === 'en' ? 'sel' : ''} onClick={() => setLanguage('en')}>English</button>
            </div>
          </div>

          <div className="field">
            <label>Voz</label>
            {groups.map(([provider, list]) => (
              <div key={provider} className="vs-group">
                <div className="muted vs-group-title">{list[0]?.paid ? `${provider.toUpperCase()} · DE PAGO` : `${provider.toUpperCase()} · GRATIS`}</div>
                {list.map((v) => (
                  <label key={v.id} className={`vs-voice ${voice === v.id ? 'sel' : ''} ${v.available ? '' : 'off'}`}>
                    <input type="radio" name="voice" checked={voice === v.id} disabled={!v.available} onChange={() => setVoice(v.id)} />
                    <span className="vs-voice-main">
                      <b>{v.name}</b>
                      <span className="muted">
                        {v.gender === 'male' ? 'Hombre' : v.gender === 'female' ? 'Mujer' : 'Voz'} · calidad {QUALITY[v.quality].toLowerCase()} · {v.speed}
                      </span>
                      <span className="muted">{v.description}</span>
                      {!v.available && <span className="warn">{v.reason}</span>}
                      {v.paid && v.cost && <span className="vs-cost">💲 {v.cost}</span>}
                      <span className="vs-caps">
                        <Cap on={v.capabilities.pauses === 'native'} label="Pausas SSML" alt="Pausas insertadas" />
                        <Cap on={v.capabilities.emphasis} label="Énfasis real" />
                        <Cap on={v.capabilities.instructions} label="Instrucciones" />
                        <Cap on={v.capabilities.expressiveness} label="Expresividad" />
                        <Cap on={v.capabilities.perSegmentRate} label="Ritmo por frase" />
                      </span>
                    </span>
                    <input
                      type="checkbox"
                      title="Comparar"
                      disabled={!v.available}
                      checked={compare.includes(v.id)}
                      onChange={(e) => setCompare(e.target.checked ? [...compare, v.id] : compare.filter((x) => x !== v.id))}
                    />
                  </label>
                ))}
              </div>
            ))}
          </div>
        </section>

        <section>
          <div className="field">
            <label>Interpretación</label>
            <Slider label="Velocidad" value={speed} min={0.8} max={1.25} step={0.05} fmt={(v) => `×${v.toFixed(2)}`} onChange={setSpeed} />
            <Slider label="Expresividad" value={style.expressiveness} min={0} max={1} step={0.05} fmt={(v) => `${Math.round(v * 100)} %`} onChange={(v) => setStyle({ ...style, expressiveness: v })} />
            <Slider label="Intensidad" value={style.intensity} min={0} max={1} step={0.05} fmt={(v) => `${Math.round(v * 100)} %`} onChange={(v) => setStyle({ ...style, intensity: v })} />
            <div className="slider">
              <span className="muted">Pausas</span>
              <div className="segmented">
                {PAUSES.map((p) => (
                  <button key={p.id} className={style.pauses === p.id ? 'sel' : ''} onClick={() => setStyle({ ...style, pauses: p.id })}>{p.label}</button>
                ))}
              </div>
            </div>
            {current && <p className="muted">{capsNote(current)}</p>}
          </div>

          <div className="field">
            <label>Texto de la muestra (10–15 s)</label>
            {projectId && (
              <label className="toggle">
                <input type="checkbox" checked={useScript} onChange={(e) => setUseScript(e.target.checked)} />
                <span>Usar las primeras frases del guion del proyecto</span>
              </label>
            )}
            {!useScript && <textarea className="prompt" style={{ minHeight: 90 }} value={text} maxLength={600} onChange={(e) => setText(e.target.value)} />}
          </div>

          {anyPaid && (
            <label className="toggle">
              <input type="checkbox" checked={paidOk} onChange={(e) => setPaidOk(e.target.checked)} />
              <span><b>Acepto el coste</b> <span className="muted">de las voces de pago seleccionadas (ver precio de referencia en cada voz)</span></span>
            </label>
          )}

          <div className="row" style={{ margin: '14px 0' }}>
            <button className="btn gold" disabled={!voice} onClick={() => generate([voice])}>▶ Escuchar muestra</button>
            <button className="btn ghost" disabled={compare.length < 2} onClick={() => generate(compare)}>Comparar {compare.length || ''} voces</button>
          </div>
          {error && <div className="error">{error}</div>}

          {results.map((r) => (
            <div key={r.voice.id} className="vs-result">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <b>{r.voice.name}</b>
                {projectId && r.sample && (
                  <button className="btn" disabled={applying} onClick={() => apply(r.voice.id)}>{applying ? 'Enviando…' : 'Usar en el proyecto y regenerar narración'}</button>
                )}
              </div>
              {r.busy && <p className="muted">Generando{r.voice.provider === 'chatterbox' ? ' (Chatterbox tarda varios minutos en este Mac)' : ''}…</p>}
              {r.error && <div className="error">{r.error}</div>}
              {r.sample && (
                <>
                  <audio controls src={r.sample.audio} style={{ width: '100%' }} />
                  <div className="muted">
                    {r.sample.durationSec.toFixed(1)} s · generada en {(r.sample.generatedMs / 1000).toFixed(1)} s · {r.sample.prosody.wordsPerSec} palabras/s · variación de tono {r.sample.prosody.withinStd} st
                    {r.sample.cost !== null && ` · coste ≈US$${r.sample.cost.toFixed(4)}`}
                  </div>
                  <ol className="vs-segments">
                    {r.sample.segments.map((s) => (
                      <li key={s.index}>
                        <span className={`tag role-${s.role}`}>{ROLE_LABELS[s.role]}</span> <Highlighted text={s.text} words={s.emphasis} />
                        <span className="muted"> · ritmo ×{s.rate} · pausa {s.pauseAfterMs} ms</span>
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}

function capsNote(v: VoiceEntry): string {
  const c = v.capabilities;
  const yes = ['pausas por sentido'];
  const no: string[] = [];
  (c.perSegmentRate ? yes : no).push('ritmo por frase');
  (c.emphasis ? yes : no).push('énfasis por palabra');
  (c.instructions ? yes : no).push('instrucciones de interpretación');
  (c.expressiveness ? yes : no).push('control de expresividad');
  return `Con esta voz se aplica: ${yes.join(', ')}.${no.length ? ` Su motor no admite: ${no.join(', ')} (no se simula).` : ''}`;
}

const Cap: React.FC<{ on: boolean; label: string; alt?: string }> = ({ on, label, alt }) => <span className={`cap ${on ? 'on' : ''}`}>{on ? `✓ ${label}` : `– ${alt ?? label}`}</span>;

const Slider: React.FC<{ label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void }> = ({ label, value, min, max, step, fmt, onChange }) => (
  <div className="slider">
    <span className="muted">{label}</span>
    <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    <b>{fmt(value)}</b>
  </div>
);

const Highlighted: React.FC<{ text: string; words: string[] }> = ({ text, words }) => {
  if (!words.length) return <>{text}</>;
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gu');
  return (
    <>
      {text.split(re).map((part, i) => (words.includes(part) ? <b key={i} className="emph">{part}</b> : <React.Fragment key={i}>{part}</React.Fragment>))}
    </>
  );
};

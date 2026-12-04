import React, { useEffect, useMemo, useState } from 'react';
import { director, type LibraryVoice, type ProvidersStatus, type VoiceEntry, type VoiceSample, type VoiceStyle } from '../api';
import { ROLE_LABELS } from '../../../../shared/narration';
import { ACCENTS, EMOTIONS, FORMALITIES, NARRATION_STYLES, PERSONALITIES, VOICE_PRESETS, directionOf, type VoicePreset } from '../../../../shared/voice-direction';

const QUALITY: Record<VoiceEntry['quality'], string> = { basic: 'Básica', good: 'Buena', high: 'Alta', premium: 'Premium' };
const PAUSES: Array<{ id: VoiceStyle['pauses']; label: string }> = [
  { id: 'tight', label: 'Ágiles' },
  { id: 'natural', label: 'Naturales' },
  { id: 'relaxed', label: 'Amplias' },
];

interface Result {
  voice: VoiceEntry;
  sample?: VoiceSample;
  /** Muestra anterior de la misma voz (comparación antes/después). */
  before?: VoiceSample;
  error?: string;
  busy?: boolean;
}

const presetStyle = (p: VoicePreset): VoiceStyle => ({ preset: p.preset, accent: p.accent, personality: p.personality, emotion: p.emotion, formality: p.formality, narrationStyle: p.narrationStyle, expressiveness: p.expressiveness, intensity: p.intensity, pauses: p.pauses });

/**
 * Voice Studio: elegir proveedor y voz, dirigir la interpretación (presets o a mano) y comparar voces con
 * audio real antes de producir. Con ?project=<id> usa el guion del proyecto y aplica la voz al proyecto.
 */
export function VoiceStudio({ projectId }: { projectId: string | null }) {
  const [voices, setVoices] = useState<VoiceEntry[]>([]);
  const [providers, setProviders] = useState<ProvidersStatus | null>(null);
  const [language, setLanguage] = useState<'es' | 'en'>('es');
  const [voice, setVoice] = useState<string>('');
  const [speed, setSpeed] = useState(1);
  const [style, setStyle] = useState<VoiceStyle>(presetStyle(VOICE_PRESETS[0]!));
  const [text, setText] = useState('');
  const [useScript, setUseScript] = useState(Boolean(projectId));
  const [compare, setCompare] = useState<string[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [paidOk, setPaidOk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [showLibrary, setShowLibrary] = useState(false);

  const loadVoices = () =>
    director
      .voices()
      .then((r) => {
        setVoices(r.voices);
        setVoice((v) => v || r.defaults.es);
        setText((t) => t || r.sample.es);
      })
      .catch((e) => setError(e.message));
  useEffect(() => {
    loadVoices();
    director.providers().then(setProviders).catch(() => {});
  }, []);
  useEffect(() => {
    if (!projectId) return;
    director.project(projectId).then((d) => {
      setLanguage(d.request.language);
      if (d.request.voice) setVoice(d.request.voice);
      setSpeed(d.request.voiceSpeed);
      if (d.request.voiceStyle) setStyle(d.request.voiceStyle);
      setPaidOk(d.request.allowPaid);
    });
  }, [projectId]);

  const forLang = useMemo(() => voices.filter((v) => v.locale.startsWith(language) || v.locale === 'multi' || v.provider === 'openai' || v.provider === 'elevenlabs'), [voices, language]);
  const groups = useMemo(() => {
    const g = new Map<string, VoiceEntry[]>();
    for (const v of forLang) g.set(v.provider, [...(g.get(v.provider) ?? []), v]);
    // Premium primero, luego las gratuitas
    return [...g.entries()].sort((a, b) => Number(Boolean(b[1][0]?.paid)) - Number(Boolean(a[1][0]?.paid)));
  }, [forLang]);
  const current = voices.find((v) => v.id === voice);
  const anyPaid = [voice, ...compare].some((id) => voices.find((v) => v.id === id)?.paid);
  const d = directionOf(style, language);
  const eleven = providers?.elevenlabs;

  const generate = async (ids: string[]) => {
    setError(null);
    const list = ids.map((id) => voices.find((v) => v.id === id)).filter((v): v is VoiceEntry => Boolean(v));
    setResults((old) => list.map((v) => ({ voice: v, busy: true, before: old.find((o) => o.voice.id === v.id)?.sample ?? old.find((o) => o.voice.id === v.id)?.before })));
    for (const v of list) {
      try {
        const sample = await director.voiceSample({ voice: v.id, speed, language, style, text: useScript ? undefined : text, projectId: useScript && projectId ? projectId : undefined, allowPaid: paidOk });
        setResults((r) => r.map((x) => (x.voice.id === v.id ? { ...x, busy: false, sample, error: undefined } : x)));
      } catch (e) {
        setResults((r) => r.map((x) => (x.voice.id === v.id ? { ...x, busy: false, error: (e as Error).message } : x)));
      }
    }
    director.providers().then(setProviders).catch(() => {});
  };

  const apply = async (id: string, render: boolean) => {
    if (!projectId) return;
    setApplying(true);
    try {
      await director.regenerateNarration(projectId, { voice: id, voiceSpeed: speed, voiceStyle: style, allowPaid: paidOk, render });
      location.hash = render ? `#/director/${projectId}` : `#/director/${projectId}/narracion`;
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
        {projectId && (
          <div className="row">
            <a className="btn ghost" href={`#/director/${projectId}/narracion`}>Editor de narración</a>
            <a className="btn ghost" href={`#/director/${projectId}`}>← Proyecto</a>
          </div>
        )}
      </div>
      <p className="muted">Elige la voz, dirige la interpretación y compara con audio real antes de producir. Las voces de pago solo se usan si confirmas el coste.</p>

      <ProviderPanel status={providers} />

      <div className="vs-grid">
        <section>
          <div className="field">
            <label>Idioma</label>
            <div className="segmented">
              <button className={language === 'es' ? 'sel' : ''} onClick={() => (setLanguage('es'), setStyle({ ...style, accent: 'es-MX' }))}>Español</button>
              <button className={language === 'en' ? 'sel' : ''} onClick={() => (setLanguage('en'), setStyle({ ...style, accent: 'en-US' }))}>English</button>
            </div>
          </div>

          <div className="field">
            <label>Voz</label>
            {groups.map(([provider, list]) => (
              <div key={provider} className="vs-group">
                <div className="muted vs-group-title">{list[0]?.paid ? `${provider.toUpperCase()} · DE PAGO` : `${provider.toUpperCase()} · GRATIS (LOCAL)`}</div>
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
                      {v.paid && v.cost && voice === v.id && <span className="vs-cost">💲 {v.cost}</span>}
                      {v.previewUrl && <audio controls preload="none" src={v.previewUrl} style={{ height: 30, width: '100%' }} title="Muestra del proveedor (gratis, en inglés o el idioma de la voz)" />}
                      <span className="vs-caps">
                        <Cap on={v.capabilities.emphasis} label="Énfasis real" />
                        <Cap on={v.capabilities.instructions} label="Dirección/emoción" />
                        <Cap on={v.capabilities.expressiveness} label="Expresividad" />
                        <Cap on={v.capabilities.perSegmentRate} label="Ritmo por frase" />
                        <Cap on={Boolean(v.capabilities.verify)} label="Control con whisper" />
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
                {provider === 'elevenlabs' && eleven?.configured && (
                  <button className="btn ghost sm" onClick={() => setShowLibrary(!showLibrary)}>{showLibrary ? 'Cerrar biblioteca' : '+ Buscar voces mexicanas en la biblioteca'}</button>
                )}
                {provider === 'elevenlabs' && showLibrary && (
                  <Library
                    language={language}
                    freeTier={eleven?.subscription?.tier === 'free'}
                    onAdded={async (id) => {
                      await loadVoices();
                      setVoice(id);
                      setShowLibrary(false);
                    }}
                  />
                )}
              </div>
            ))}
          </div>
        </section>

        <section>
          <div className="field">
            <label>Dirección de voz · presets</label>
            <div className="vs-presets">
              {VOICE_PRESETS.map((p) => (
                <button key={p.preset} className={`vs-preset ${style.preset === p.preset ? 'sel' : ''}`} title={p.description} onClick={() => (setStyle(presetStyle({ ...p, accent: language === 'en' ? 'en-US' : p.accent })), setSpeed(p.speed))}>
                  <b>{p.name}</b>
                  <span>{p.description}</span>
                </button>
              ))}
            </div>
            <div className="vs-dir">
              <Select label="Acento" value={d.accent} options={Object.fromEntries(ACCENTS.filter((a) => a.language === language).map((a) => [a.id, a.label]))} onChange={(v) => setStyle({ ...style, preset: null, accent: v as VoiceStyle['accent'] })} />
              <Select label="Personalidad" value={d.personality} options={PERSONALITIES} onChange={(v) => setStyle({ ...style, preset: null, personality: v as VoiceStyle['personality'] })} />
              <Select label="Emoción" value={d.emotion} options={EMOTIONS} onChange={(v) => setStyle({ ...style, preset: null, emotion: v as VoiceStyle['emotion'] })} />
              <Select label="Formalidad" value={d.formality} options={FORMALITIES} onChange={(v) => setStyle({ ...style, preset: null, formality: v as VoiceStyle['formality'] })} />
              <Select label="Estilo de narración" value={d.narrationStyle} options={NARRATION_STYLES} onChange={(v) => setStyle({ ...style, preset: null, narrationStyle: v as VoiceStyle['narrationStyle'] })} />
              {current?.provider === 'elevenlabs' && eleven && (
                <Select label="Modelo ElevenLabs" value={style.model ?? eleven.model} options={Object.fromEntries(eleven.models.map((m) => [m.id, `${m.name}${m.creditsPerChar < 1 ? ' (½ crédito)' : ''}`]))} onChange={(v) => setStyle({ ...style, model: v })} />
              )}
            </div>
            {current?.provider === 'elevenlabs' && eleven && <p className="muted small">{eleven.models.find((m) => m.id === (style.model ?? eleven.model))?.note}</p>}
          </div>

          <div className="field">
            <label>Interpretación</label>
            <Slider label="Ritmo" value={speed} min={0.8} max={1.25} step={0.01} fmt={(v) => `×${v.toFixed(2)}`} onChange={setSpeed} />
            <Slider label="Rango emocional" value={style.expressiveness} min={0} max={1} step={0.05} fmt={(v) => `${Math.round(v * 100)} %`} onChange={(v) => setStyle({ ...style, preset: null, expressiveness: v })} />
            <Slider label="Energía vocal" value={style.intensity} min={0} max={1} step={0.05} fmt={(v) => `${Math.round(v * 100)} %`} onChange={(v) => setStyle({ ...style, preset: null, intensity: v })} />
            <div className="slider">
              <span className="muted">Pausas</span>
              <div className="segmented">
                {PAUSES.map((p) => (
                  <button key={p.id} className={style.pauses === p.id ? 'sel' : ''} onClick={() => setStyle({ ...style, preset: null, pauses: p.id })}>{p.label}</button>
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
            {!useScript && <span className="muted small">{text.length} caracteres{current?.provider === 'elevenlabs' ? ` ≈ ${Math.ceil(text.length * ((eleven?.models.find((m) => m.id === (style.model ?? eleven?.model))?.creditsPerChar) ?? 1))} créditos por muestra` : ''}</span>}
          </div>

          {anyPaid && (
            <label className="toggle">
              <input type="checkbox" checked={paidOk} onChange={(e) => setPaidOk(e.target.checked)} />
              <span><b>Acepto el coste</b> <span className="muted">de las voces de pago seleccionadas (estimación en cada voz; las muestras ya generadas no se vuelven a cobrar)</span></span>
            </label>
          )}

          <div className="row" style={{ margin: '14px 0' }}>
            <button className="btn gold" disabled={!voice || !current?.available || (current?.paid && !paidOk)} onClick={() => generate([voice])}>▶ Escuchar muestra</button>
            <button className="btn ghost" disabled={compare.length < 2 || (anyPaid && !paidOk)} onClick={() => generate(compare)}>Comparar {compare.length || ''} voces</button>
          </div>
          {error && <div className="error">{error}</div>}

          {results.map((r) => (
            <div key={r.voice.id} className="vs-result">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <b>{r.voice.name}</b>
                {projectId && r.sample && (
                  <div className="row">
                    <button className="btn sm" disabled={applying} onClick={() => apply(r.voice.id, false)} title="Guarda la voz y abre el editor por frases">Usar y editar por frases</button>
                    <button className="btn ghost sm" disabled={applying} onClick={() => apply(r.voice.id, true)}>Usar y renderizar</button>
                  </div>
                )}
              </div>
              {r.busy && <p className="muted">Generando{r.voice.provider === 'chatterbox' ? ' (Chatterbox tarda varios minutos en este Mac)' : ''}…</p>}
              {r.error && <div className="error">{r.error}</div>}
              {r.sample && (
                <>
                  {r.before && r.before.audio !== r.sample.audio ? (
                    <div className="ab">
                      <div>
                        <span className="muted small">Antes</span>
                        <audio controls src={r.before.audio} />
                      </div>
                      <div>
                        <span className="muted small">Ahora</span>
                        <audio controls src={r.sample.audio} />
                      </div>
                    </div>
                  ) : (
                    <audio controls src={r.sample.audio} style={{ width: '100%' }} />
                  )}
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

/** Estado de los proveedores: qué está configurado, qué cuesta y cuánto queda. Nunca muestra claves. */
function ProviderPanel({ status }: { status: ProvidersStatus | null }) {
  if (!status) return null;
  const e = status.elevenlabs;
  const s = e.subscription;
  return (
    <div className="vs-provider">
      <b>ElevenLabs (premium, de pago)</b>{' '}
      {!e.configured ? (
        <span className="warn">
          No configurado. Para usarlo: crea una clave en elevenlabs.io → Settings → API Keys, añade <code>ELEVENLABS_API_KEY=…</code> a <code>.env</code> y reinicia la app. La clave se queda en el servidor.
          El plan gratuito (10 000 créditos/mes) es solo para uso no comercial y exige atribución; para videos de clientes necesitas un plan de pago.
        </span>
      ) : e.error ? (
        <span className="error">{e.error}</span>
      ) : s ? (
        <span>
          · plan <b>{s.tier}</b> · {s.remaining.toLocaleString()} de {s.limit.toLocaleString()} créditos disponibles
          {s.resetAt && ` (se renuevan el ${new Date(s.resetAt).toLocaleDateString()})`} · modelo {e.model} · audio {e.outputFormat}
          {s.tier === 'free' && <span className="vs-cost"> · plan gratuito: uso no comercial con atribución</span>}
        </span>
      ) : null}
      <div className="muted small" style={{ marginTop: 4 }}>
        Gratis y locales: Piper, Chatterbox{status.chatterbox.installed ? '' : ' (no instalado)'} y macOS. De pago (opcionales): ElevenLabs{e.configured ? ' ✓' : ''}, OpenAI{status.openai.configured ? ' ✓' : ' (sin clave)'}, Azure{status.azure.configured ? ' ✓' : ' (sin clave)'}.
        {status.usage.length > 0 && ` Uso de pago en 30 días: ${status.usage.map((u) => `${u.provider} ${u.credits.toLocaleString()} ${u.provider === 'elevenlabs' ? 'créditos' : 'caracteres'}`).join(' · ')}.`}
      </div>
    </div>
  );
}

/** Biblioteca pública de ElevenLabs filtrada por acento (escuchar la muestra no cuesta nada). */
function Library({ language, freeTier, onAdded }: { language: 'es' | 'en'; freeTier: boolean; onAdded: (voiceId: string) => void }) {
  const [accents, setAccents] = useState<Array<{ accent: string; name: string }>>([]);
  const [accent, setAccent] = useState('');
  const [gender, setGender] = useState('');
  const [search, setSearch] = useState('');
  const [list, setList] = useState<LibraryVoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);

  useEffect(() => {
    director
      .elevenAccents(language)
      .then((r) => {
        setAccents(r.accents);
        const mx = r.accents.find((a) => /mexic/i.test(`${a.accent} ${a.name}`));
        setAccent(mx?.accent ?? '');
      })
      .catch(() => setAccent(language === 'es' ? 'mexican' : ''));
  }, [language]);
  useEffect(() => {
    setError(null);
    director
      .elevenLibrary({ language, accent, gender, search })
      .then((r) => setList(r.voices))
      .catch((e) => setError(e.message));
  }, [language, accent, gender, search]);

  return (
    <div className="vs-provider">
      {freeTier && <div className="warn small" style={{ marginBottom: 8 }}>Tu plan es el gratuito: puedes escuchar estas muestras, pero ElevenLabs no permite usar voces de la biblioteca por API sin un plan de pago (Starter o superior).</div>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <select value={accent} onChange={(e) => setAccent(e.target.value)}>
          <option value="">Cualquier acento</option>
          {accents.map((a) => (
            <option key={a.accent} value={a.accent}>{a.name}</option>
          ))}
          {!accents.length && <option value="mexican">Mexicano</option>}
        </select>
        <select value={gender} onChange={(e) => setGender(e.target.value)}>
          <option value="">Hombre o mujer</option>
          <option value="male">Hombre</option>
          <option value="female">Mujer</option>
        </select>
        <input placeholder="Buscar (p. ej. narrator, conversational)" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {error && <div className="error">{error}</div>}
      {list && !list.length && <p className="muted">Sin resultados con esos filtros.</p>}
      <div className="vs-library">
        {list?.map((v) => (
          <div key={v.voiceId} className="vs-lib-item">
            <div>
              <b>{v.name}</b> <span className="muted small">{[v.accent, v.gender, v.age, v.useCase].filter(Boolean).join(' · ')}</span>
              {v.description && <div className="muted small">{v.description.slice(0, 140)}</div>}
              {v.rate ? <div className="vs-cost small">Tarifa adicional del autor: ×{v.rate}</div> : null}
              {!v.freeUsersAllowed && <div className="vs-cost small">Requiere plan de pago</div>}
            </div>
            <div className="row" style={{ gap: 6 }}>
              {v.previewUrl && <audio controls preload="none" src={v.previewUrl} />}
              <button
                className="btn sm"
                disabled={adding === v.voiceId}
                title="La añade a «Mis voces» (ocupa un hueco de voz de tu plan; no gasta créditos)"
                onClick={async () => {
                  setAdding(v.voiceId);
                  try {
                    onAdded((await director.elevenAddVoice({ publicOwnerId: v.publicOwnerId, voiceId: v.voiceId, name: v.name })).voice);
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setAdding(null);
                  }
                }}
              >
                {adding === v.voiceId ? 'Añadiendo…' : 'Añadir'}
              </button>
            </div>
          </div>
        ))}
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
  (c.instructions ? yes : no).push('dirección de emoción y estilo');
  (c.expressiveness ? yes : no).push('rango emocional');
  return `Con esta voz se aplica: ${yes.join(', ')}.${no.length ? ` Su motor no admite: ${no.join(', ')} (no se simula).` : ''}${v.provider === 'elevenlabs' ? ' El acento depende sobre todo de la voz elegida: para español de México elige una voz con acento mexicano.' : ''}`;
}

const Cap: React.FC<{ on: boolean; label: string; alt?: string }> = ({ on, label, alt }) => <span className={`cap ${on ? 'on' : ''}`}>{on ? `✓ ${label}` : `– ${alt ?? label}`}</span>;

const Select: React.FC<{ label: string; value: string; options: Record<string, string>; onChange: (v: string) => void }> = ({ label, value, options, onChange }) => (
  <label>
    {label}
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {Object.entries(options).map(([k, v]) => (
        <option key={k} value={k}>{v}</option>
      ))}
    </select>
  </label>
);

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

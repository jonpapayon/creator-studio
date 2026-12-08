import React, { useEffect, useMemo, useRef, useState } from 'react';
import { type Concept, director, type DirectorOptions, type VideoRequest, type StyleLook } from '../api';
import { DirectionPicker } from './DirectionPicker';

const EXAMPLES = [
  { label: 'Por qué el cielo es azul', prompt: 'Explica por qué el cielo es azul de día y rojo al atardecer, para curiosos sin formación científica.' },
  { label: 'Interés compuesto', prompt: 'Cómo funciona el interés compuesto y por qué empezar a ahorrar joven cambia el resultado.' },
  { label: 'El cerebro al dormir', prompt: 'Qué hace el cerebro mientras dormimos y por qué no deberíamos recortar horas de sueño.' },
];

const ASPECT: Record<string, string> = { '9:16': '9 / 16', '1:1': '1 / 1', '16:9': '16 / 9' };

/** Encabezado corto derivado del prompt para la vista previa del estilo. */
function previewHeadline(prompt: string): string {
  const clean = prompt.replace(/^(explica|cuenta|muestra|describe)\s+/i, '').replace(/[.,;:].*$/, '').trim();
  const words = clean.split(/\s+/).filter(Boolean).slice(0, 6);
  if (!words.length) return 'Tu idea, en movimiento';
  const s = words.join(' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function Director() {
  const [opts, setOpts] = useState<DirectorOptions | null>(null);
  const [form, setForm] = useState<VideoRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [concepts, setConcepts] = useState<{ concepts: Concept[]; recommended: number } | null>(null);
  const [proposing, setProposing] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    director
      .options()
      .then((o) => {
        setOpts(o);
        setForm({ ...o.defaults, prompt: '', voice: o.defaultVoice[o.defaults.language], music: o.defaults.music });
      })
      .catch((e) => setError(e.message));
  }, []);

  const set = <K extends keyof VideoRequest>(k: K, v: VideoRequest[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));

  const voices = useMemo(() => (opts && form ? opts.voices.filter((v) => (v.locale.startsWith(form.language) || v.provider === 'openai') && v.available) : []), [opts, form?.language]);

  if (error && !opts) return <div className="error">{error}</div>;
  if (!opts || !form) return <p className="muted">Cargando…</p>;

  const style = opts.styles.find((s) => s.id === (form.direction?.base ?? form.style));
  const styleLabel = form.direction ? (form.direction.name ?? [form.direction.base, ...form.direction.blend.map((b) => b.style)].map((id) => opts.styles.find((s) => s.id === id)?.name ?? id).join(' × ')) : form.style === 'auto' ? 'Automática (la propone el Director)' : style?.name;
  const pal = style?.palette ?? {};
  const promptOk = form.prompt.trim().length >= 8;
  const voiceId = form.voice ?? opts.defaultVoice[form.language];
  const voiceName = opts.voices.find((v) => v.id === voiceId)?.name ?? voiceId ?? '—';

  const changeLanguage = (lang: 'es' | 'en') => setForm({ ...form, language: lang, voice: opts.defaultVoice[lang] });

  const preview = async () => {
    if (!form.voice) return;
    setPreviewing(true);
    try {
      const url = await director.previewVoice(form.voice, form.voiceSpeed, form.language, form.voiceStyle, form.allowPaid);
      audio.current?.pause();
      audio.current = new Audio(url);
      await audio.current.play();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPreviewing(false);
    }
  };

  const propose = async () => {
    setProposing(true);
    setError(null);
    try {
      const r = await director.concepts({ ...form, prompt: form.prompt.trim(), concept: null });
      setConcepts(r);
      set('concept', r.concepts[r.recommended] ?? null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setProposing(false);
    }
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const { id } = await director.create({ ...form, prompt: form.prompt.trim() });
      location.hash = `#/director/${id}`;
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h1>AI Video Director</h1>
          <p className="sub">Escribe una idea. El sistema escribe el guion, diseña cada escena, pone voz y subtítulos y renderiza el video.</p>
        </div>
        <span className={`pill ${opts.creative.provider === 'claude' ? 'done' : 'queued'}`} title={opts.creative.provider === 'claude' ? 'Guion y storyboard con Claude' : 'Sin credenciales de Anthropic: generador local por reglas'}>
          {opts.creative.provider === 'claude' ? `Claude · ${opts.creative.model}` : 'Generador local (sin IA)'}
        </span>
      </div>

      <div className="director">
        <div>
          <div className="field">
            <label htmlFor="prompt">Idea del video</label>
            <textarea
              id="prompt"
              className="prompt"
              value={form.prompt}
              maxLength={8000}
              onChange={(e) => set('prompt', e.target.value)}
              placeholder="¿Qué quieres explicar y a quién? Ej. Explica cómo funcionan las vacunas a adolescentes, sin tecnicismos."
            />
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div className="chips">
                <span className="muted">Ejemplos:</span>
                {EXAMPLES.map((ex) => (
                  <button key={ex.label} type="button" className="chip" onClick={() => set('prompt', ex.prompt)} title={ex.prompt}>
                    {ex.label}
                  </button>
                ))}
              </div>
              <span className="muted">{form.prompt.length}/2000</span>
            </div>
          </div>

          <div className="field">
            <label>Formato</label>
            <div className="options">
              {opts.formats.map((f) => (
                <button key={f.id} type="button" className={`option format ${form.format === f.id ? 'sel' : ''}`} onClick={() => set('format', f.id)}>
                  <span className="glyph" style={{ aspectRatio: ASPECT[f.id] }} />
                  <span>
                    <b>{f.name} {f.id}</b>
                    <span className="muted">{f.detail}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label>Duración</label>
            <div className="segmented">
              {opts.durations.map((d) => (
                <button key={d} type="button" className={form.durationSec === d ? 'sel' : ''} onClick={() => set('durationSec', d)}>
                  {d} s
                </button>
              ))}
              <label className="row" style={{ gap: 6, marginLeft: 10 }}>
                <span className="muted">o exacta</span>
                <input type="number" min={10} max={120} step={1} value={form.durationSec} style={{ width: 70 }} onChange={(e) => set('durationSec', Math.max(10, Math.min(120, Math.round(Number(e.target.value) || 30))))} />
                <span className="muted">s</span>
              </label>
            </div>
          </div>

          <DirectionPicker opts={opts} form={form} onChange={(patch) => setForm((f) => (f ? { ...f, ...patch } : f))} onStyles={(styles) => setOpts((o) => (o ? { ...o, styles } : o))} />

          <div className="field">
            <label>Idioma y voz</label>
            <div className="row">
              <div className="segmented">
                {opts.languages.map((l) => (
                  <button key={l.id} type="button" className={form.language === l.id ? 'sel' : ''} onClick={() => changeLanguage(l.id)}>
                    {l.name}
                  </button>
                ))}
              </div>
              <select value={form.voice ?? ''} onChange={(e) => set('voice', e.target.value || null)} aria-label="Voz">
                {voices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}{v.paid ? ' · DE PAGO' : ''}{v.quality === 'basic' ? ' · básica' : ''}
                  </option>
                ))}
              </select>
              <button type="button" className="btn ghost" disabled={!form.voice || previewing} onClick={preview}>
                {previewing ? 'Generando…' : '▶ Escuchar'}
              </button>
            </div>
            {opts.ttsError && <div className="warn">⚠ {opts.ttsError}</div>}
            <div className="slider">
              <span className="muted">Velocidad de la voz</span>
              <input type="range" min={0.8} max={1.25} step={0.05} value={form.voiceSpeed} onChange={(e) => set('voiceSpeed', Number(e.target.value))} />
              <b>×{form.voiceSpeed.toFixed(2)}</b>
            </div>
            <div className="slider">
              <span className="muted">Expresividad</span>
              <input type="range" min={0} max={1} step={0.05} value={form.voiceStyle.expressiveness} onChange={(e) => set('voiceStyle', { ...form.voiceStyle, expressiveness: Number(e.target.value) })} />
              <b>{Math.round(form.voiceStyle.expressiveness * 100)} %</b>
            </div>
            <div className="slider">
              <span className="muted">Intensidad</span>
              <input type="range" min={0} max={1} step={0.05} value={form.voiceStyle.intensity} onChange={(e) => set('voiceStyle', { ...form.voiceStyle, intensity: Number(e.target.value) })} />
              <b>{Math.round(form.voiceStyle.intensity * 100)} %</b>
            </div>
            <div className="slider">
              <span className="muted">Pausas</span>
              <select className="compact" value={form.voiceStyle.pauses} onChange={(e) => set('voiceStyle', { ...form.voiceStyle, pauses: e.target.value as VideoRequest['voiceStyle']['pauses'] })}>
                <option value="tight">Ágiles</option>
                <option value="natural">Naturales</option>
                <option value="relaxed">Amplias</option>
              </select>
            </div>
            {opts.voices.find((v) => v.id === form.voice)?.paid && (
              <label className="toggle">
                <input type="checkbox" checked={form.allowPaid} onChange={(e) => set('allowPaid', e.target.checked)} />
                <span><b>Acepto el coste de esta voz de pago</b> <span className="muted">{opts.voices.find((v) => v.id === form.voice)?.cost}</span></span>
              </label>
            )}
            <div className="muted">La narración no se ralentiza para llenar la duración: si sobra tiempo, los planos respiran más. <a href="#/voces">Comparar voces en Voice Studio →</a></div>
          </div>

          <div className="field">
            <label>Intensidad de animación</label>
            <div className="options">
              {opts.intensities.map((i) => (
                <button key={i.id} type="button" className={`option ${form.intensity === i.id ? 'sel' : ''}`} onClick={() => set('intensity', i.id)}>
                  <b>{i.name}</b>
                  <span className="muted">{i.detail}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label>Audio y subtítulos</label>
            <div className="toggles">
              <label className="toggle">
                <input type="checkbox" checked={form.music} onChange={(e) => set('music', e.target.checked)} />
                <span>
                  <b>Música de fondo</b>
                  <span className="muted">Baja sola cuando habla la voz · {opts.musicTracks > 0 ? `${opts.musicTracks} pista(s) en library/music` : 'sin pistas propias: banda sonora sintetizada del estilo'}</span>
                </span>
              </label>
              {form.music && (
                <>
                  <div className="slider">
                    <span className="muted">Origen</span>
                    <select className="compact" value={form.musicMode} onChange={(e) => set('musicMode', e.target.value as VideoRequest['musicMode'])}>
                      <option value="auto">Automático (biblioteca acorde al estilo o sintetizada)</option>
                      <option value="library" disabled={opts.musicTracks === 0}>Solo biblioteca (library/music)</option>
                      <option value="synth">Sintetizada según el estilo</option>
                    </select>
                  </div>
                  <div className="slider">
                    <span className="muted">Música bajo la voz</span>
                    <input type="range" min={-36} max={-12} step={1} value={form.musicUnderVoiceDb} onChange={(e) => set('musicUnderVoiceDb', Number(e.target.value))} />
                    <b>{form.musicUnderVoiceDb} dB</b>
                  </div>
                </>
              )}
              <label className="toggle">
                <input type="checkbox" checked={form.sfx} onChange={(e) => set('sfx', e.target.checked)} />
                <span>
                  <b>Efectos de sonido</b>
                  <span className="muted">Discretos, en transiciones y apariciones</span>
                </span>
              </label>
              {form.sfx && (
                <>
                  <div className="slider">
                    <span className="muted">Volumen de efectos</span>
                    <input type="range" min={-36} max={-6} step={1} value={form.sfxVolumeDb} onChange={(e) => set('sfxVolumeDb', Number(e.target.value))} />
                    <b>{form.sfxVolumeDb} dB</b>
                  </div>
                  <div className="slider">
                    <span className="muted">Origen</span>
                    <select className="compact" value={form.sfxMode} onChange={(e) => set('sfxMode', e.target.value as VideoRequest['sfxMode'])}>
                      <option value="auto" disabled={opts.sfxSamples === 0}>Biblioteca (library/sfx) y sintetizados para lo que falte</option>
                      <option value="library" disabled={opts.sfxSamples === 0}>Solo biblioteca</option>
                      <option value="synth">Sintetizados según el estilo</option>
                    </select>
                  </div>
                  <label className="toggle">
                    <input type="checkbox" checked={form.sfxCues} onChange={(e) => set('sfxCues', e.target.checked)} />
                    <span>
                      <b>Sonido en cada elemento</b>
                      <span className="muted">Notificaciones, mensajes, pasos y citas suenan al aparecer</span>
                    </span>
                  </label>
                </>
              )}
              <label className="toggle">
                <input type="checkbox" checked={form.verbatim} onChange={(e) => set('verbatim', e.target.checked)} />
                <span>
                  <b>Usar mi guion palabra por palabra</b>
                  <span className="muted">Para prompts con bloques «Narración: "…"» (se detecta solo a partir de 3 bloques)</span>
                </span>
              </label>
              <label className="toggle">
                <input type="checkbox" checked={form.subtitles} onChange={(e) => set('subtitles', e.target.checked)} />
                <span>
                  <b>Subtítulos integrados</b>
                  <span className="muted">Palabra a palabra; el .srt se exporta siempre</span>
                </span>
              </label>
            </div>
          </div>
        </div>

        <aside className="director-side">
          <StyleMock pal={pal} look={style?.look} aspect={ASPECT[form.format]!} headline={previewHeadline(form.prompt)} subtitles={form.subtitles} />
          <dl className="summary">
            <dt>Formato</dt><dd>{form.format} · {opts.formats.find((f) => f.id === form.format)?.detail.split('·')[0]}</dd>
            <dt>Duración</dt><dd>{form.durationSec} s</dd>
            <dt>Dirección</dt><dd>{styleLabel}</dd>
            <dt>Voz</dt><dd>{voiceName} · ×{form.voiceSpeed.toFixed(2)}</dd>
            <dt>Audio</dt><dd>{[form.music && (form.musicMode === 'synth' || opts.musicTracks === 0 ? 'música sintetizada' : 'música'), form.sfx && 'efectos', 'voz'].filter(Boolean).join(' + ')}</dd>
          </dl>
          {error && <div className="error" style={{ marginBottom: 12 }}>{error}</div>}
          <button className="btn ghost wide" style={{ marginBottom: 10 }} disabled={!promptOk || proposing || busy} onClick={propose} title="El Director propone 3 conceptos (metáfora, motivo visual, arco) y eliges uno">
            {proposing ? 'Pensando conceptos…' : concepts ? 'Proponer otros conceptos' : 'Proponer conceptos (opcional)'}
          </button>
          {concepts && (
            <div className="concepts">
              {concepts.concepts.map((c, i) => (
                <button key={i} type="button" className={`concept ${form.concept?.title === c.title ? 'sel' : ''}`} onClick={() => set('concept', c)}>
                  <b>{c.title}{i === concepts.recommended ? ' · recomendado' : ''}</b>
                  <span>{c.metaphor}</span>
                  <span className="muted">Motivo: {c.visualMotif}</span>
                  <span className="muted">Arco: {c.arc}</span>
                </button>
              ))}
            </div>
          )}
          {!concepts && <p className="muted" style={{ marginTop: 0 }}>Si no eliges, el Director propone 3 conceptos y usa el que recomienda.</p>}
          <button className="btn gold wide" disabled={!promptOk || busy} onClick={submit}>
            {busy ? 'Enviando…' : 'Generate Video'}
          </button>
          <p className="muted" style={{ marginTop: 10 }}>
            Un video de 30 s tarda unos 2–3 min en este equipo. Los trabajos se procesan de uno en uno.
          </p>
        </aside>
      </div>
    </>
  );
}

/** Maqueta del primer plano con la tipografía, el énfasis y los subtítulos del estilo elegido. */
function StyleMock({ pal, look, aspect, headline, subtitles }: { pal: Record<string, string>; look?: StyleLook; aspect: string; headline: string; subtitles: boolean }) {
  const words = headline.split(' ');
  const emph = (i: number): React.CSSProperties | undefined => {
    if (i !== words.length - 1) return undefined;
    switch (look?.emphasis) {
      case 'block':
        return { background: pal.primary, color: pal.onPrimary, padding: '0 0.08em' };
      case 'glow':
        return { color: pal.primary, textShadow: `0 0 10px ${pal.primary}88` };
      case 'italic':
        return { color: pal.primary, fontStyle: 'italic' };
      default:
        return { color: pal.primary, boxShadow: `inset 0 -0.22em 0 ${pal.accent}` };
    }
  };
  const cap: React.CSSProperties =
    look?.captions === 'block'
      ? { background: pal.ink, color: pal.background, borderRadius: 0, textTransform: 'uppercase', boxShadow: `3px 3px 0 ${pal.primary}` }
      : look?.captions === 'terminal'
        ? { background: `${pal.background}E6`, color: pal.ink, border: `1px solid ${pal.primary}66`, fontFamily: look.label, fontWeight: 700 }
        : look?.captions === 'lower'
          ? { background: 'transparent', color: pal.ink, textShadow: '0 1px 6px rgba(0,0,0,.9)', fontWeight: 600 }
          : { background: pal.ink, color: pal.surface };
  const mode = look?.emphasis ?? 'marker';
  return (
    <div className={`frame-preview look-${mode}`} style={{ aspectRatio: aspect, background: pal.background, color: pal.ink }}>
      {mode === 'marker' && (
        <>
          <i className="shape a" style={{ background: pal.primary }} />
          <i className="shape b" style={{ background: pal.accent }} />
        </>
      )}
      {mode === 'block' && <i className="rule" style={{ background: pal.ink }} />}
      {mode === 'glow' && <i className="dots" style={{ backgroundImage: `radial-gradient(circle, ${pal.muted}66 1px, transparent 1.4px)` }} />}
      {mode === 'italic' && <i className="vignette" />}
      <b style={look ? { fontFamily: look.display, fontWeight: look.displayWeight, textTransform: look.transform, letterSpacing: `${look.tracking}em`, lineHeight: look.transform === 'uppercase' ? 0.95 : 1.05 } : undefined}>
        {words.map((w, i) => (
          <span key={i}>
            <span style={emph(i)}>{w}</span>{' '}
          </span>
        ))}
      </b>
      {subtitles && <span className="cap" style={cap}>así se verán los subtítulos</span>}
    </div>
  );
}

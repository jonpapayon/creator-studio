# AI Video Director

Genera un video explicativo completo (guion, storyboard, voz, subtítulos, motion graphics, mezcla y MP4) a partir de un prompt.

**Desde la interfaz** (`npm run app` → http://127.0.0.1:4321/#/director): prompt, formato, duración, estilo, idioma y voz (con muestra «Escuchar»), velocidad, intensidad, música y volumen bajo la voz, efectos y subtítulos; botón **Generate Video**. La página del proyecto muestra el progreso real por etapas, el storyboard, el brief y el resultado (reproducir, descargar MP4 y .srt, abrir carpeta, volver a renderizar).

**Desde la terminal:**

```bash
npm run director -- "Explica por qué el cielo es azul" --duration 30 --format 9:16
npm run director -- --resume <id>        # reanuda o re-renderiza reutilizando lo ya generado
```

Los trabajos van a la **cola SQLite común**: un único worker procesa los videos grabados y los del Director, de uno en uno (sin renders simultáneos en el Mac de 8 GB). Si la app está abierta, la CLI encola el trabajo en vez de procesarlo en paralelo. Una etapa cuyo artefacto ya existe no se repite: un trabajo interrumpido se reanuda donde quedó.

API: `GET /api/director/options` · `PUT …/:id/storyboard` · `POST …/:id/scenes/:sceneId/regenerate` · `POST …/:id/preview` (prepara voz y tiempos de las escenas cambiadas y devuelve la línea de tiempo) · `GET …/:id/files/(assets/*|audio/voice.wav)` · · `POST /api/director/voice-preview` · `GET|POST /api/director/projects` · `GET /api/director/projects/:id` (estado, brief, storyboard) · `…/:id/video` · `…/:id/download` · `…/:id/srt` · `POST …/:id/run` · `POST …/:id/open-folder`. El progreso llega por SSE (`/api/events`, eventos `type: "director"`).

Opciones: `--format 9:16|1:1|16:9` · `--duration 15|30|45|60` · `--style auto|<estilo>|custom-…` (ver «Sistema de estilos») · `--blend` · `--looks` · `--lang es|en` · `--voice Paulina` · `--speed 0.8–1.25` · `--intensity low|medium|high` · `--music-mode auto|library|synth` · `--sfx-volume -18` · `--no-sfx-cues` · `--verbatim` · `--no-music` · `--no-sfx` · `--no-subtitles` · `--offline`. El prompt admite hasta 8000 caracteres (también se puede pasar un archivo con `--prompt-file guion.md`).

## Voz (Natural Voice Engine)

`src/shared/narration.ts` + `src/modules/director/narration/` + `src/modules/audio/voice-chain.ts`.

1. **Inteligencia de narración**: el guion se divide en frases y cada una recibe papel (gancho, pregunta, frase clave, explicación, cambio de contexto, enumeración, remate), palabras de énfasis (idea visual de la escena, intensificadores, cifras, acento final), pausa posterior según su sentido (más tras una pregunta, un gancho o antes de un giro; menos dentro de una escena), pausas internas en puntos suspensivos y dos puntos, ritmo relativo y una instrucción de interpretación en español.
2. **Síntesis por frase** con el proveedor de la voz elegida, que aplica **solo lo que su motor admite** (la interfaz lo indica en cada voz; nada se simula):

| Proveedor | Coste | Pausas | Ritmo por frase | Énfasis | Instrucciones | Expresividad | Velocidad en este Mac |
|---|---|---|---|---|---|---|---|
| **ElevenLabs** (proveedor premium principal; voces de tu cuenta y de la biblioteca, p. ej. acento mexicano) | **de pago** (créditos: ≈1/carácter, Flash 0,5) | insertadas (v2: `<break>`) | ✓ (speed 0,7–1,2) | ✓ (mayúsculas en v3/v4, solo el marcado por el usuario) | ✓ (etiqueta de interpretación por frase en v3/v4) | ✓ (estabilidad/estilo) | nube |
| Piper (Aldo, Claude) | gratis, local | insertadas | ✓ | – | – | ruido de generación | ≈0,2 s por s de audio |
| Chatterbox Multilingual (Aldo, voz de referencia de dominio público) | gratis, local | insertadas | – | – | – | ✓ (exaggeration) | ≈25–30 s por s de audio |
| Azure (Jorge, Dalia es-MX) | **de pago** (nivel gratuito 0,5 M caracteres/mes) | insertadas (`<break>` internas) | ✓ | ✓ (prosodia) | – | – | nube |
| OpenAI gpt-4o-mini-tts | **de pago** (≈US$0,015/min) | insertadas | ✓ | – | ✓ | por instrucción | nube |
| macOS `say` | gratis | insertadas | ✓ | ✓ (`[[emph +]]`) | – | – | instantánea |

   Las voces de pago no se usan sin autorización explícita (`allowPaid`: casilla de coste en la interfaz o `--allow-paid`); el coste estimado se muestra antes. Claves en `.env` (solo servidor; la interfaz nunca las recibe): `ELEVENLABS_API_KEY` (+ opcionales `ELEVENLABS_MODEL`, `ELEVENLABS_OUTPUT_FORMAT`, `ELEVENLABS_USD_PER_1K_CREDITS`), `AZURE_SPEECH_KEY` + `AZURE_SPEECH_REGION`, `OPENAI_API_KEY`. **Sin respaldo silencioso**: si un proveedor falla (clave, créditos, voz, límite) el error se muestra y no se cambia de voz. Con voz de pago, el pipeline no acelera la narración por su cuenta (regeneraría y cobraría todas las frases): avisa.
   **Caché por frase** (`cache/tts-seg/`): cada frase se guarda ya procesada con una clave que depende solo de lo que su motor recibe (texto hablado, voz, modelo, ajustes, toma). Editar o regenerar una frase no toca las demás; el editor, la vista previa y el render final usan exactamente los mismos archivos. ElevenLabs recibe el texto de las frases vecinas como contexto de entonación, que no entra en la clave. Uso de pago real (cabecera `character-cost`) en `cache/tts-usage.jsonl`.
3. **Postproducción por frase** (sin efectos audibles): recorte de silencios internos > 420 ms, nivelación del habla a −20 dBFS RMS (consistencia entre frases), paso alto 75 Hz, −1,5 dB en 280 Hz, +1,5 dB en 3,2 kHz, compresión 2:1 con rodilla suave y fundidos de 4 ms. La mezcla final aplica ducking de la música, −14 LUFS y limitador.
4. **Duración sin deformar la voz**: ya no se ralentiza la narración para llenar el tiempo pedido. Si sobra, se alargan los planos (máx. 1,5 s por escena, con prioridad a ganchos, frases clave y remate); si falta, el ritmo sube como mucho un 8 %. La pausa entre escenas es la del sentido de la frase y la línea de tiempo, los subtítulos (whisper) y las apariciones sincronizadas se recalculan con la voz real.

**Dirección de voz** (`src/shared/voice-direction.ts`): acento (prioridad: español de México conversacional), personalidad, emoción, formalidad, estilo de narración, rango emocional, energía, pausas y ritmo, con 8 presets (Mexicano conversacional, Comercial profesional, Narrador documental, Explicador educativo, Storytelling, Cinematográfico, Redes sociales con energía, Calma y autoridad). Se guarda en `voiceStyle`; cada proveedor la traduce a lo suyo (ElevenLabs: estabilidad/estilo y etiqueta por frase; OpenAI: instrucción completa).

**Editor de narración** (`#/director/<id>/narracion`): frases editables por separado, con estado (pendiente/generando/lista/error), audio, «Otra toma», texto, dirección por frase (énfasis tocando palabras, emoción, energía, ritmo, pausa después; se guarda en `scene.voiceSegments[pos]`), diccionario de pronunciación del proyecto (`request.pronunciations`, solo afecta a la voz), historial de tomas con comparación antes/después y «Usar esta», generación de las frases que faltan con su coste en créditos/US$ antes de confirmar, narración completa (solo con frases ya generadas) y control con whisper de cada frase nueva.

**Evaluación con audio real**: `node --import tsx scripts/voice-eval.ts --voices <id,id> [--preset mx-conversational] [--allow-paid] [--model eleven_v4]` sintetiza un guion mexicano conversacional, mide palabras perdidas (whisper) y prosodia y deja los WAV en `exports/voice-eval/`.

**Voice Studio** (`#/voces`, o «Voz y narración» en un proyecto: `#/voces?project=<id>`): voces de todos los proveedores con calidad, velocidad, coste y capacidades; velocidad, expresividad, intensidad y pausas; muestra de 10–15 s (texto propio o las primeras frases del guion) con el análisis de cada frase; comparación de varias voces con métricas de prosodia (variación de tono, palabras/s); «Usar en el proyecto y regenerar narración» cambia la voz sin tocar el storyboard ni llamar a la IA (las escenas se vuelven a renderizar porque subtítulos y animaciones siguen a cada palabra).

Instalación: `npm run setup:voice` (Piper). Chatterbox se instala aparte en `vendor/chatterbox/venv` (en Mac Intel con PyTorch 2.2.2, `chatterbox-tts==0.1.4`, `transformers==4.46.3`); el script `scripts/tts/chatterbox_runner.py` carga el modelo una vez por video. Su audio lleva la marca de agua imperceptible de Resemble (Perth). Voz de referencia: `assets/voices/aldo-es-mx.wav` (dataset Ald, Unlicense).

## Iteración rápida (Fase 0)

- **Voz en dos niveles**: si la voz final es lenta (Chatterbox), la vista previa del editor y los **borradores** (`--draft`, botón «Borrador rápido») usan una voz local rápida; la final solo se genera en el render final. El borrador se guarda como `<titulo>.borrador.mp4` y no sustituye al resultado final. Medido: borrador completo de 63 s en ~4 min (frente a ~35 min con Chatterbox).
- **Render incremental por componente** (`code-deps.ts`): la clave de cada escena incluye solo la huella de los archivos que usa (su componente y sus importaciones, leídas de los `import`) más el marco común. Medido: tras modificar un componente no usado, 14 de 14 escenas reutilizadas (16 s).
- **Duración libre**: cualquier valor entero de 10 a 120 s (la interfaz mantiene 15/30/45/60 como atajos).
- **Protección contra código viejo** (`shared/code-version.ts`): el worker guarda la huella del código al arrancar; si el código cambia con la app abierta, deja de tomar trabajos (quedan en la cola) y la interfaz pide reiniciar.
- **Banco de pruebas de la IA creativa**: `npx tsx scripts/director-bench.ts [--only 1,3]` genera brief → guion → storyboard con Claude para 5 prompts de referencia y mide diversidad, repetición, calidad, tiempo, tokens y coste (`exports/bench/<fecha>/results.json`). Coste medido: ≈US$0,15–0,28 por prompt. Las llamadas a Claude usan el respaldo del servidor ante rechazos (`fallbacks: 'default'`).

## Inteligencia creativa (Fase 1)

- **Concept Director** (`creative/concept.ts`): antes del brief propone 3 conceptos distintos (metáfora, motivo visual recurrente, arco, componentes que la encarnan, ritmo claro/oscuro y por qué funciona). En la interfaz, «Proponer conceptos» muestra las tarjetas para elegir; si no se elige, se usa el recomendado. El concepto viaja en `request.concept` y lo reciben el brief, el guion y el storyboard; se guarda en `concept.json`.
- **Presupuestos por componente**: el storyboard recibe, calculados con las mismas reglas del validador, los segundos mínimos de cada componente según sus elementos y el texto que cabe.
- **Calidad dentro del bucle**: tras la validación Zod, `checkQuality` revisa el storyboard y, si hay avisos de legibilidad, ritmo, sincronía, variedad, ortografía o cifras, la IA hace una ronda de corrección con esos avisos; solo se acepta si la puntuación no baja.
- **Reglas nuevas del validador**: diversidad mínima (≈60 % de escenas con componentes distintos, hasta 6) y cifras sin fuente fuera de contadores/gráficos (deben llevar fuente o rotularse como ejemplo).

## Motor de escenas por capas (Fase 2)

- **Capas** (`scene.layers`, `src/remotion/director/layers/LayerView.tsx`): piezas básicas animables — texto (s/m/l/xl), forma (rect, circle, ring, line, arrow), icono, contador (ilustrativo salvo fuente), conector entre capas (con datos circulando), insignia, tarjeta, partículas, barra e imagen (la foto de la escena). Caja en fracciones del área, entrada con la palabra de la voz (`enter.word`) o un segundo (`enter.sec`), animaciones fade/rise/pop/draw/wipe/type/mask, movimiento continuo (float/pulse/spin/drift), color por rol del estilo y efecto de sonido opcional.
- **`canvas`**: composición libre hecha solo de capas bajo el titular. La IA lo usa para las imágenes emblemáticas del concepto (máx. 2–3 por video); el resto, componentes especializados. En otros componentes, las capas solo añaden detalles en los márgenes.
- **Motivo persistente** (`storyboard.motif`, `MotifOverlay.tsx`): contador, reloj, etiqueta, progreso o puntos en la franja superior durante todo el video; cambia de estado por escena con un golpe corto y sigue la paleta (también en negativo). Lo genera la IA a partir del concepto.
- **Transiciones originales**: iris, empuje lateral y barras, además de las anteriores; cada estilo declara las que admite.
- **Validación de composición**: capas dentro del área, conectores válidos, textos de capas que no se solapan y que caben en su caja.

## Editor (Fase 3)

- **Línea de tiempo**: escenas proporcionales a su duración real, forma de onda de la voz preparada y marcas de palabras; clic = abrir y ver la escena en bucle.
- **Por escena**: ajuste fino de las apariciones respecto a la voz (`cueShift`, ±2 s), **otra toma de voz** (solo se vuelve a sintetizar esa escena; `voiceTake` cambia la variación de Piper, la semilla de Chatterbox o la petición de las APIs), panel de capas (añadir, ordenar, posición, entrada con palabra o segundo, color, valor) y valor del motivo en esa escena.
- **Motivo**: tipo y posición para todo el video.

## Sistema de diseño común y sonido (Fase 4)

- **Marcas derivadas de los estilos**: en el Smart Video Editor, «Identidad visual» puede ser la marca propia o `style:<estilo>` (colores, tipografías y subtítulos del estilo del Director; `brandFromStyle`). QA: `npx tsx scripts/brand-stills.ts projects/<id>`.
- **Sonido que sigue la estructura**: subida antes de cada giro a una escena en negativo y caída de batería al entrar; toque tonal cuando cambia el motivo; barrido suave automático en las transiciones iris, empuje y barras sin efecto propio.

## Guion literal

Si el prompt trae la narración en bloques `Narración: "…"` (también `Voz en off:`, `Narration:`, `VO:`), se usa **palabra por palabra**: no pasa por el Script Generator ni por la corrección final. Se activa con `--verbatim` (casilla «Usar mi guion palabra por palabra») y se detecta solo a partir de 3 bloques. Cada bloque se divide en frases (los puntos suspensivos ante minúscula no cortan; las frases de menos de 4 palabras se unen a la anterior) y cada frase es una escena; el Storyboard Generator recibe además el prompt original para respetar las indicaciones visuales y los nombres de marca.

## Editor de storyboard

En la página de cada proyecto terminado, cada escena se puede:

- **editar**: texto en pantalla, expresión destacada, narración, componente, parámetros (pasos, cifra + fuente, búsqueda de foto), transición, cámara, efecto de sonido y duración mínima;
- **previsualizar al instante** en el navegador (`@remotion/player` con la misma composición `DirectorMain` y la voz), en bucle por escena o el video completo;
- **regenerar con IA** sola (escena completa o «solo visual», que conserva la narración), con una indicación opcional;
- **reordenar** (↑/↓) o **eliminar** (mínimo 3 escenas); el estilo se cambia para todo el video.

«Renderizar cambios» guarda y encola un render **incremental**: el video se compone de un segmento por escena guardado en caché (`render/segments/<hash>.mp4`, ver `segments.ts`). El hash incluye todo lo que aparece en esos frames (la escena, la salida de la anterior si entra con transición, los subtítulos del tramo, formato, estilo, intensidad, perfil y versión del código de composición), con tiempos relativos: alargar una escena desplaza las siguientes sin volver a renderizarlas. Solo se renderizan los segmentos nuevos (reutilizando un único navegador) y se unen con `concat` sin recodificar. La voz, los tiempos por palabra y las fotos también se guardan en caché por escena. Un cambio en los componentes de Remotion invalida todos los segmentos (una vez).

## Pipeline (`src/modules/director/`)

| Etapa | Archivo | Qué hace |
|---|---|---|
| Creative Director | `creative/director.ts` | Objetivo, audiencia, mensaje clave, tono, gancho |
| Script Generator | `creative/script.ts` | Narración en beats ajustada a un presupuesto de palabras (`creative/budget.ts`) |
| Storyboard Generator | `creative/storyboard.ts` | Una escena por beat, eligiendo componentes de la biblioteca; validación Zod con hasta 2 correcciones y pasada ortográfica final |
| Asset Manager | `assets.ts` | Fotos de Pixabay/Pexels con la regla de pertinencia existente; sin foto pertinente, la escena se compone sin imagen |
| Voice Generator | `voice.ts` | TTS por escena: **Piper** (voces neuronales locales, gratis; `npm run setup:voice`) y, como respaldo, macOS `say`; caché por contenido, ajuste automático de velocidad a la duración pedida |
| Subtitle Synchronizer | `subtitles.ts` | Tiempos por palabra con whisper.cpp; el texto mostrado es siempre el de la narración |
| Motion Graphics Engine | `src/remotion/director/` | Composición `DirectorMain` y componentes parametrizables |
| Quality Validator | `src/shared/quality.ts` | Antes de renderizar: legibilidad en móvil, contraste, ortografía, sincronía voz-animación, ritmo, variedad y duración → `quality.json` |
| Video Renderer | `renderer.ts` | Render Remotion (watchdog, control de memoria), música (biblioteca o sintetizada), mezcla con ducking a −14 LUFS, mux AAC, verificación |

Los proveedores son interfaces: `CreativeLLM` (`llm.ts`, Claude o generador local `creative/offline.ts`), `VoiceProvider`, `StockProvider`.

## Contratos (`src/shared/storyboard.ts`)

`VideoRequest` → `Storyboard` (validado con Zod: ≤ 9 palabras en pantalla, cifras con fuente obligatoria, 2–4 pasos en diagramas, sin tres composiciones iguales seguidas) → `DirectorTimeline` (frames, palabras, imágenes) que consume Remotion.

## Biblioteca de componentes

Todos leen los tokens del estilo (no ramifican por nombre) y hacen aparecer sus elementos cuando la voz los nombra o con un ritmo propio (`src/shared/cues.ts`, el mismo plan que usan los efectos de sonido).

| Componente | Parámetros | Para |
|---|---|---|
| `kinetic-title` | texto + énfasis | ganchos, afirmaciones |
| `counter` · `progress` | `value`, prefijo/sufijo, rótulo, **fuente** | cifras verificables |
| `bar-chart` | `items` (etiquetas) + `series` (valores) + **fuente**, sufijo = unidad | comparar cifras |
| `process` | 2–4 pasos | mecanismos, causa → efecto |
| `flow` | 2–4 herramientas + `label` (núcleo) | automatizaciones, integraciones (iconos por palabra clave) |
| `timeline` | 2–4 «momento\|qué pasa» | secuencias, esperas |
| `checklist` | 2–4 elementos | consejos, resúmenes |
| `split-screen` | `label` «A\|B» + 2–4 filas «malo\|bueno» | antes / después |
| `notifications` | 2–5 mensajes, `label` = app (genérica), `value` = no leídos | demanda desatendida |
| `chat` | 1–4 mensajes («>» = del negocio), `value` = minutos de espera, `label` = línea final | conversaciones, abandono |
| `calendar` | 2–4 citas («Mar 10:00 Corte»), `label` = recordatorio | agenda, recordatorios |
| `funnel` | 3–4 etapas (+ `series` opcional con fuente) | fugas, conversión |
| `photo-focus` | `assetQuery` | sustantivos concretos |
| `collage` | 0–4 etiquetas + foto opcional | contexto, palabras clave |
| `end-card` | `label` = marca, texto = lema, contacto opcional | cierre de marca |
| `network-title` | texto + énfasis | gancho: palabras por golpes sobre una red de datos que se forma |
| `data-scatter` | 3–6 fuentes (chats, ventas, citas, clientes, Excel, cancelaciones…) | información dispersa y sin conectar |
| `data-converge` | las mismas fuentes + `label` (núcleo) | caos → sistema conectado |
| `query` | `items[0]` = pregunta, resto = filas; `label` = intro · bars · list · heatmap · segments | interfaz de consulta al negocio (cifras siempre ilustrativas y rotuladas) |
| `statement-close` | texto = frase final, `label` = wordmark, sitio web opcional | cierre editorial a pantalla completa |
| `line-chart` | `visual.data` (1–4 países) | evolución real de un indicador a lo largo de los años |
| `map` | `visual.data` (1–6 países; agregados como rótulo) | el mismo dato en el mapa: los países se encienden cuando la voz los nombra |

Además: fondo animado, cámara (push-in/drift), transiciones (cut, fade, slide-up, wipe, zoom), escenas **en negativo** (`inverted`: paleta oscura del estilo, también para los subtítulos) e iconos vectoriales propios (`src/remotion/director/icons.tsx`, sin logotipos de marcas). Los subtítulos van en una banda reservada que no se solapa con el contenido.

## Control de calidad

`checkQuality` (`src/shared/quality.ts`) se ejecuta antes de cada render y en vivo en el editor. Puntúa de 0 a 100 y explica cada problema por escena: palabras que no caben en una línea en móvil, tiempo de lectura insuficiente, contraste WCAG de la paleta (y de la invertida), ortografía básica (tildes frecuentes, palabras repetidas, signos ¿?/¡! sin pareja), elementos que la voz no nombra (entran a ritmo fijo), escenas demasiado cortas para su animación o titulares estáticos de más de 7 s, exceso de titulares («presentación de diapositivas»), poca variedad y desviación de duración. No bloquea el render.

## Sistema de estilos audiovisuales

Un estilo es un **lenguaje completo**, no un filtro: además de paleta y tipografía define composición (alineación y escala del titular, márgenes, desplazamiento del contenido, densidad de información, rejilla), movimiento (resorte, golpe seco, pasos, fundido, rebote elástico, deslizamiento largo, stop motion a dos fotogramas, glitch), cámara en reposo (flotación, cámara en mano, órbita) y golpe de zoom en la palabra clave, profundidad (plano, capas con paralaje, 3D con perspectiva y volumen tipográfico), transiciones propias, textura de cuadro (grano, papel, semitono, líneas, VHS, riso), tratamiento de imagen (duotono, semitono, impresión con registro desplazado, recorte con borde de papel, grano), subtítulos, fondo, ritmo de edición (tempo de pausas y duración típica de plano) y sonido (banda sonora sintetizada y carácter de los efectos). Todo vive como datos en `director-styles.ts` + `styles-extended.ts`; los componentes leen esos tokens.

| Dirección | Estilo(s) | Rasgos que lo distinguen |
|---|---|---|
| Editorial / Swiss Design | `swiss-editorial` | rejilla de 6 columnas visible, Inter en caja baja, un solo rojo, escenas rojas a sangre, push como cambio de página, subtítulo tipo pie de foto |
| Brutalismo contemporáneo | `editorial-brutalist`, `brutalist-signal` | mayúsculas masivas, bloques de color, sombras duras, cortes secos, papel |
| Documental cinematográfico | `documentary` | foto a sangre, serif sobria, grano, cámara flotante, ritmo pausado |
| Kinetic Typography | `kinetic-type` | Anton gigante centrada, énfasis hueco, escenas de 1,5–3 s, destellos, golpe de zoom |
| Comercial premium | `premium-commercial` | Fraunces ligera, énfasis en cursiva, champán, cristal esmerilado, luz que barre, disolvencias con desenfoque, banda cinematográfica |
| Minimalismo | `minimal` | Inter Light, un punto naranja, márgenes enormes, un elemento por escena, piano |
| Retro / Analógico | `retro-analog` | papel envejecido, serif setentera + máquina de escribir, franjas de sol y marco de TV, VHS, stop motion, quemado de película, cinta lo-fi |
| 3D Motion Design | `motion-3d` | escenario con suelo en perspectiva y horizonte, tipografía extruida, cámara que orbita, giro 3D entre escenas |
| Infografía educativa | `explainer-motion` | lienzo cálido, resortes, diagramas y procesos |
| Creator / Talking Head | `creator` | subtítulos grandes palabra a palabra con contorno, barra de historias, pegatinas, golpes de zoom, cortes rápidos, bounce |
| Experimental / Art Direction | `experimental` | Syne recortada, azul Klein + naranja + lima, campos de color, riso, glitch y papel rasgado |
| Collage y mixed media | `collage-mixed` | kraft, recortes con borde blanco y cinta, tipografías mezcladas, stop motion, papel rasgado |
| (tecnología y datos) | `digital-systems` | HUD, monoespaciada, líneas de barrido |

«Creator / Talking Head» es la edición de creador sin presentador en cámara (el Director no graba ni recibe vídeo de una persona); combinarlo con metraje propio queda como siguiente paso. El «3D» es CSS/SVG (perspectiva, extrusión, órbita), no un motor 3D.

**Libertad creativa** (`request.style` + `request.direction`):
- **Automática** (`style: "auto"`, por defecto): el **Art Director** (`creative/art-director.ts`, antes del concepto) analiza tema, audiencia, objetivo, tipo de información, tono, duración y material, recomienda una dirección con dos alternativas y la justifica; no repite por inercia los últimos estilos usados (si repite, lo explica). Sin IA, elige por afinidad de palabras clave, duración y variedad. Se guarda en `direction.json`.
- **Un estilo**: integrado o personalizado.
- **Combinar**: `direction = { base, blend: [{ style, dims }], looks, overrides }`. La base decide la composición; de otros estilos se toman dimensiones completas (paleta, tipografía, composición, movimiento, transiciones, textura, imagen, superficies, subtítulos, fondo, ritmo, sonido). Los **looks** son estilos secundarios que el storyboard aplica a escenas concretas (`scene.look`, p. ej. una escena de datos en infografía dentro de un documental): cada escena con look usa su composición, transición y subtítulos.
- **Direcciones personalizadas**: una mezcla con nombre se guarda en `library/styles/custom-*.json` (API `GET|POST /api/director/styles`, `DELETE /api/director/styles/:id`) y aparece como un estilo más.
- API de propuesta: `POST /api/director/direction`. CLI: `--style auto|<id>|custom-…`, `--blend creator:typography+motion,retro-analog:texture`, `--looks explainer-motion`.

La línea de tiempo lleva los sistemas de diseño ya resueltos (`timeline.styles`), así que la composición no depende del registro. El generador de storyboard recibe la guía del estilo (o de la mezcla), el ritmo de edición, la densidad y los looks disponibles; el control de calidad avisa de exceso de elementos para estilos de densidad baja y de planos largos en estilos rápidos. Fuentes nuevas (OFL, `@fontsource`): Anton, Fraunces, Syne, Space Mono, Unbounded e Inter Light; la composición carga solo las que usa el video.

**QA visual de estilos:** `npx tsx scripts/director-stills.ts <timeline.json> --styles all` (o una lista, incluidos personalizados).

## Estilos visuales (`src/shared/director-styles.ts`)

Cada estilo es un sistema de diseño completo: paleta, tipografía (familia, caja, interletrado, interlineado), tratamiento del énfasis, superficies, imagen, fondo, subtítulos, lenguaje de movimiento, transiciones admitidas, composiciones preferentes y una guía que recibe Claude al escribir el storyboard. Los componentes leen esos tokens (no ramifican por nombre de estilo), así que un estilo nuevo es una entrada más del registro.

| Estilo | Tipografía | Movimiento | Imagen | Subtítulos | Transiciones |
|---|---|---|---|---|---|
| **Explainer Motion** | Inter 800 | resorte con stagger | tarjeta redondeada, parallax | píldora oscura | slide-up, wipe, fade, cut, zoom |
| **Editorial Brutalist** | Space Grotesk 700 MAYÚSCULAS + JetBrains Mono | golpe seco, palabras desde máscara | B/N alto contraste, marco negro y sombra roja | bloque negro, sombra dura | cut, wipe, slide-up |
| **Digital Systems** | Space Grotesk + JetBrains Mono (cifras) | pasos cuantizados, titular que se decodifica | desaturada, tinte, líneas de barrido, corchetes HUD | consola monoespaciada | wipe, cut, fade |
| **Brutalist Signal** | Space Grotesk 700 MAYÚSCULAS + JetBrains Mono | golpe seco | B/N, marco duro y sombra naranja | bloque carbón (crema en escenas en negativo) | cut, wipe, slide-up |
| **Documentary** | DM Serif Display (énfasis en cursiva dorada) + Inter | fundidos largos | a sangre con degradado; si la foto no tiene resolución suficiente (más de 1,6× de ampliación), banda cinematográfica a todo el ancho | sin caja, con sombra | fade, cut |

Si una escena trae una transición que el estilo no admite (por ejemplo, tras cambiar de estilo en el editor), se usa la preferente del estilo. Todas las fuentes son OFL y se copian a `public/fonts` con `npm run setup`.

**QA visual:** `npx tsx scripts/director-stills.ts projects/director/<id>/timeline.json [--styles a,b] [--at 0.75]` renderiza un fotograma por escena y estilo, y crea una hoja de contactos `stills/index.html`. No genera audio ni video.

**Fotos:** el Asset Manager exige que coincida al menos un término *discriminante* de la búsqueda, es decir, uno que no aparezca en casi todos los resultados. Si no hay foto pertinente, la escena se compone sin imagen.

## Artefactos

`projects/director/<id>/`: `state.json` (estado y resultado), `request.json`, `brief.json`, `script.json`, `storyboard.json`, `voice.json` (velocidad ajustada), `assets.json` (foto por escena), `data.json` (datos abiertos por escena, con fuente, licencia y fecha), `timeline.json`, `render/segments/` (caché de escenas renderizadas), `audio/`, `assets/`, `output/<titulo>.mp4|.srt`, `creditos.txt`, `report.json`, `director.log`.

## Audio

**Música** (`musicMode`): `auto` usa una pista de `library/music` cuyo `mood` encaje con el estilo (o cualquiera si ninguna lo indica) y, si la biblioteca está vacía, la **banda sonora sintetizada** del estilo; `library` solo biblioteca; `synth` siempre sintetizada. La sintetizada (`music-synth.ts`) se genera en el propio proceso, determinista y sin licencias de terceros: electrónica minimalista con bombo y bajo en contratiempo (brutalistas, 118–120 BPM), secuencia digital (Digital Systems), pizzicato luminoso (Explainer) o pads lentos (Documentary). El arreglo sigue al video: intro, más energía en las escenas en negativo y resolución en la tónica con golpe final en la última escena. Va con ducking bajo la voz (`musicUnderVoiceDb`).

**Efectos** (`sfx`, `sfxVolumeDb`, `sfxCues`): uno opcional de entrada por escena (whoosh, impact, rise, pop, tick, click, notify) y, con `sfxCues`, los de cada elemento de los componentes (notificación por tarjeta, pop por mensaje, clic por paso o nodo, tick por elemento marcado, notificación del recordatorio), en los mismos frames que la animación. Todos sintetizados (`sfx.ts`).

## Storyboard primero, puesta en escena y revisión visual

Flujo completo para agentes en la skill `.claude/skills/video-director/`; criterio creativo en `docs/creative/`.

- **Tratamiento** (`storyboard.treatment`, opcional): idea, gancho, concepto visual/metáfora, razón de la dirección y referencias. **Propósito por escena** (`scene.purpose`). `npm run director:treatment -- <id>` genera `treatment.md` con la tabla de escenas, la puntuación del validador y los huecos de dirección (sin tratamiento, escenas sin propósito, poca variedad, ninguna puesta en escena propia, exceso de transiciones).
- **Puesta en escena** (`scene.staging`, opcional; `null` = valores por defecto, los proyectos anteriores no cambian salvo el fondo, ver abajo):
  - `backdrop`: `auto` (por defecto: los fondos de formas grandes —experimental, swiss, creator, retro, shapes— se atenúan al 35 % para no competir con el texto; los de textura o ambiente quedan igual), `full` (enteros, comportamiento anterior), `quiet` (15 %), `off` (fondo liso).
  - `anchor`: `top` · `center` · `bottom`: baja el bloque en el cuadro vertical.
  - `headline: 'none'`: la escena se dibuja sin titular (el texto sigue en el storyboard para el validador).
  - `hold: true`: quietud (sin cámara del storyboard ni del estilo, sin golpes de zoom).
  - `type` (solo `kinetic-title`): `giant` = palabra destacada a sangre revelada con la voz, resto como antetítulo; `stack` = una palabra por línea (componente `TypePoster`).
- **Revisión visual**: `npm run qa:frames -- <id> [--scenes s1,s4] [--no-checks] [--free-voice]` prepara la línea de tiempo (voz en caché si la narración no cambió; si cambió y la voz es de pago, voz local gratuita con tiempos aproximados; **nunca genera voz de pago**), renderiza 3 fotogramas por escena y mide por píxeles **choques fondo/contenido** (render del fondo y del contenido por separado, `qaLayer` en `DirectorMain`) y **desbordes** del área segura. Salida en `projects/director/<id>/qa/` (`index.html`, `qa.json`, `timeline.json`). `npm run qa:studio -- <id>` abre Remotion Studio con esa línea de tiempo (`--props`) y sirve la carpeta del proyecto.
- **Componentes sin texto inventado**: las tarjetas de chat de `data-scatter`/`data-converge` muestran burbujas sin frases y el contador «FUENTES/CONECTADAS» pasó a puntos; las notificaciones largas pasan a dos líneas en vez de cortarse.


## Selección de recursos de stock

`src/modules/director/assets.ts` (orquesta), `visual-brief.ts` (dirección visual), `src/modules/stock/ranking.ts` (puntuación y asignación), `visual-signals.ts` (miniaturas, dHash, color).

1. **Dirección visual** (`visual-brief.json`, una llamada a Claude por video y solo para escenas nuevas o cambiadas): qué debe ver el público, foto fija / movimiento / nada, enfoque (literal, contexto, emoción, metáfora), 1–3 búsquedas por familia y etiquetas a evitar.
2. **Búsqueda**: la `assetQuery` del storyboard + las de la dirección (máx. 6 por escena). Caché de 24 h en SQLite, 60 peticiones/min como máximo, peticiones repetidas compartidas y reintento ante un 429 con renovación corta. La clave nunca sale del servidor ni entra en la caché.
3. **Lista corta** (8 por escena) por cobertura de la búsqueda en las etiquetas; miniaturas en `cache/stock/thumbs` → dHash y color medio (ffmpeg de Remotion).
4. **Revisión visual** (Claude, esfuerzo bajo, ≤36 miniaturas por llamada): relevancia frente al brief, composición y descartes (logotipos, texto, ilustraciones, una persona reconocible para un juicio negativo). `DIRECTOR_ASSET_VISION=off` la desactiva.
5. **Puntuación** 0–10 (pertinencia, calidad, composición, encaje con el hueco) y **asignación** empezando por las escenas con menos candidatos buenos, con penalización por fotos casi iguales, mismo autor, mismo color y uso en otros proyectos. Por debajo de 4,5 la escena se compone sin foto.

`assets.json` guarda por escena la puntuación, el motivo, el brief y las 6 mejores alternativas; `locked: true` (o `--pick`) fija una elección. Sin IA (o sin crédito en Anthropic) se avisa y se elige solo por etiquetas: funciona, pero no detecta logotipos ni fotos que no cuentan lo que dice la escena; revisa `qa/assets.html`.

**Fuentes abiertas** (`src/modules/stock/openverse.ts`, `nasa.ts`), consultadas además de Pixabay, nunca en su lugar (`DIRECTOR_STOCK_EXTRA=openverse,nasa` por defecto; `none` las desactiva):
- **Openverse** (sin clave; 100 peticiones/min y 1000/día anónimas): solo fotos CC BY, CC0 y dominio público. **No está curado** (fotos editoriales, políticos, contenido inapropiado aunque se pida `mature=false`): solo compite con la revisión visual de Claude activa; sin ella se omite y, si la revisión falla, sus candidatos se descartan con aviso. Además se filtran términos sensibles y la búsqueda se reduce a 3 sustantivos (Openverse exige que coincidan todos). Se excluyen BY-SA, NC y ND. Flickr llega en 1024 px: sirve para tarjetas y marcos, no para sangre completa en 9:16. La búsqueda da 504 intermitentes: un reintento y, si sigue fallando, se avisa y se sigue sin Openverse en esa ejecución.
- **NASA** (sin clave, dominio público): solo cuando el tema es suyo (espacio, Tierra desde arriba, clima, aviación…). Se usa el archivo «large» (1920 px), se descartan registros con copyright de terceros y no se insinúa respaldo de la NASA.
- Solo las dos primeras búsquedas de cada escena van a estas fuentes. Compiten en la misma puntuación con un máximo de 3 candidatos por escena. Los originales grandes se reducen a 2560 px con `sips`. Si un archivo ya no existe, se prueba el siguiente candidato válido.
- **Atribución CC BY**: en pantalla «autor · CC BY 2.0 / openverse»; en `creditos.txt`, la atribución completa de Openverse (título, autor, licencia) con el enlace a la fuente.

**Video de stock** (`visual.media = 'video'`, en `photo-focus`, `collage` o una capa `image` de `canvas`; `null` = foto, como siempre):
- Se busca en Pixabay Videos (≥ 1080 p, clips de 3 s o más) con la misma dirección visual, revisión de miniaturas, puntuación y variedad que las fotos. Openverse y NASA solo aportan fotos.
- El clip se prepara con el ffmpeg de Remotion: arranca 0,4 s después del inicio (los fundidos de entrada de stock), dura hasta 14 s, va sin audio, a 30 fps, en H.264 con GOP corto y con el lado mayor ≤ 1920. Pesa unos 4–5 MB por clip y el original se borra. Se guarda en `assets/<proveedor>-video-<id>.mp4` y `assets.json` registra `kind`, tamaño y duración.
- En el render, `StyledImage` aplica el mismo tratamiento del estilo (duotono, grano…) con `OffthreadVideo`. Si el clip es más corto que la escena se ralentiza hasta 0,6× y, si aun así no llega, se congela en el último fotograma. El crédito dice «Video: autor / proveedor».
- Si una escena cambia entre foto y video, se vuelve a buscar. El control de calidad avisa si se pide video donde no hay hueco de imagen. Úsalo en 1–3 escenas: cada clip añade decodificación al render (Mac Intel, 8 GB).

## Datos abiertos, tipografía e iconos

**Datos reales** (`src/modules/data/`): `visual.data = { provider: 'owid' | 'worldbank', indicator, entities, from, to }`.
- `owid`: `indicator` = slug del gráfico de Our World in Data (`life-expectancy`); `worldbank`: código WDI (`NY.GDP.PCAP.CD`). `entities` = ISO alfa-3 (`MEX`), mundo = `OWID_WRL` / `WLD`. Ambas fuentes son CC BY 4.0 y no piden clave.
- Se descarga una vez por referencia (caché HTTP 24 h + `data.json` del proyecto) y viaja en la línea de tiempo (`TimedScene.data`); el render no usa la red. Los nombres de país salen en el idioma del video.
- `line-chart` y `map` exigen `data` y fallan con un error claro si la fuente no responde o no hay valores: no hay respaldo con cifras inventadas. En `bar-chart`, `counter` y `progress`, `data` sustituye las cifras escritas por el último valor de cada serie (con fuente y año); si falla, avisa y se usan las del storyboard.
- Rótulo de fuente siempre visible: proveedor, cita, año y licencia. Mapa: Natural Earth 1:110m (dominio público) en `src/remotion/director/geo/`.

**Tipografía**: además de las 7 familias base, 14 de Google Fonts (paquetes `@fontsource`, OFL) en `EXTRA_FONTS` (`styles-extended.ts`), copiadas a `public/fonts` por `npm run setup`. Se eligen con `direction.overrides.displayFont/textFont` (clave de `FONT_STACKS`); el Director de arte automático también puede proponerlas. El peso se ajusta al más cercano disponible y `charEm` (medido) alimenta el ajuste de líneas y el control de calidad.

**Iconos**: las capas `icon` aceptan cualquier nombre de Lucide en kebab-case (`hand-coins`, `trending-down`; 2 181 iconos, ISC), dibujados trazo a trazo; los propios del kit tienen prioridad y una palabra clave libre sigue resolviéndose con `iconFor`.

## Biblioteca de efectos de sonido (`src/modules/director/sfx-library.ts`)

Por defecto los efectos siguen siendo sintetizados (`sfxMode: 'synth'`): los proyectos existentes suenan igual. Con muestras importadas, `sfxMode: 'auto'` usa la biblioteca y sintetiza los tipos que falten (con aviso informativo), y `'library'` usa solo la biblioteca: un tipo sin muestra no suena y se avisa. La app propone `auto` en los proyectos nuevos cuando hay muestras.

- **Origen previsto**: el paquete gratuito *Sonniss GDC Game Audio Bundle* (sonniss.com/gameaudiogdc): libre de regalías, sin atribución, pero **no se puede redistribuir tal cual ni usar para entrenar IA**. Por eso `library/sfx/` está fuera de Git. Vale cualquier carpeta con licencia adecuada, incluida una propia con subcarpetas `whoosh/`, `click/`, `impact/`…
- **Importar** (`npm run sfx:import -- <carpeta>`): clasifica por nombre de archivo y carpeta (convenciones de Sonniss/UCS: `WHOOSH_…`, `UI_Click…`, `IMPACT_…`, `Riser…`) en los 8 tipos del Director y excluye ambientes, loops, música, voces y pasos. Primero lee solo nombres; mide la duración (ffprobe) solo de los candidatos y descarta tomas demasiado largas. Toma una muestra por serie (`_01/_02…`) y como máximo 12 por tipo. Recorta el silencio, limita la duración con fundido e **iguala la energía (RMS) a la del efecto sintetizado del mismo tipo**, así el equilibrio con la voz no cambia. Guarda WAV mono 48 kHz e `index.json`. `--dry` muestra qué tomaría sin escribir.
- **Mezcla**: cada aparición (entrada de escena, transición, elemento, capa) elige una muestra con una semilla (proyecto + escena + posición): varía entre apariciones y es igual en cada render. Se aplica el carácter del estilo (analógico, glitch, suave…) igual que a los sintetizados. Sin coste de voz: solo cambia la pista de efectos.

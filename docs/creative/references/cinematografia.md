# Cinematografía

Cómo pensar el cuadro vertical como un plano, no como una diapositiva. Cada técnica dice **cómo se hace en el motor** (✔), **a medias** (◐) o **todavía no** (✘).

## Encuadre y composición

| Técnica | Para qué | En el motor |
|---|---|---|
| **Aire arriba / peso abajo**: el bloque se asienta en el tercio inferior | Calma, gravedad, cierre de idea | ✔ `staging.anchor: 'bottom'` (o `'center'`); en kinetic-title, `staging.type: 'giant'` ya ancla abajo |
| **Regla de tercios** con el sujeto descentrado | Tensión, mirada que recorre el cuadro | ◐ capas en `canvas` con `x` ≈ 0,05 o ≈ 0,55; los componentes alinean a la izquierda por estilo |
| **Espacio negativo** amplio, una sola pieza | Énfasis, pausa | ✔ `staging.backdrop: 'off'` + `staging.headline: 'none'` + una capa grande |
| **Plano detalle**: una cifra o palabra ocupa el cuadro | Golpe, dato clave | ✔ `counter`; `staging.type: 'giant'`; capa `text` tamaño `xl` |
| **Plano general → detalle** (de contexto a dato) | Explicar escala | ◐ dos escenas seguidas: `photo-focus` amplia y después `counter` o `giant` |
| **Contraplano** (cliente / negocio) | Diálogo, conflicto | ✔ `split-screen`; `chat` |

## Cámara

| Técnica | En el motor |
|---|---|
| Acercamiento lento (push-in) para subir tensión | ✔ `camera: 'push-in'` |
| Deriva lateral (documental, contemplativo) | ✔ `camera: 'drift'` |
| **Plano fijo** tras una ráfaga | ✔ `staging.hold: true` (anula push-in, flotación y golpes de zoom) |
| Cámara en mano / flotación | ✔ dimensión `motion`/`camera` del estilo (`documentary`, `premium-commercial`) |
| Golpe de zoom en la palabra clave | ✔ estilos con `camera.punch` (creator, kinetic-type) |
| Travelling continuo entre escenas | ✘ cada escena es un segmento; usar transición `push` como sustituto puntual |

## Luz y color

| Técnica | En el motor |
|---|---|
| **Negativo** para giros de sección | ✔ `inverted: true` (máximo 1 de cada 4–5 escenas; si todo es negativo, nada lo es) |
| Clave baja cálida (premium, documental) | ✔ estilos `premium-commercial`, `documentary` o `overrides.palette` |
| Un solo color de acento con significado (p. ej. naranja = fricción) | ✔ `tone: 'accent'` en capas; `overrides.palette.accent`. **Decide el significado y mantenlo en todo el video** |
| Grano, viñeta, textura | ✔ dimensión `texture` (mezclable con `blend`) |

## Fotografía real

- Úsala cuando aporta **realidad** (personas, lugares, objetos del caso), no como relleno. Con `photo-focus` o una capa `image`.
- Búsquedas en inglés, concretas y físicas («hands holding phone waiting», no «customer experience»).
- Sin foto pertinente, la escena se compone sin imagen (regla del Asset Manager): mejor una tipografía fuerte que una foto genérica.

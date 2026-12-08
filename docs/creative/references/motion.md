# Motion design

Movimiento con intención: entra con la voz, se asienta y deja leer. No todo se anima.

## Ritmo

- **Ráfaga y pausa**: 3–4 escenas cortas (2–3 s) seguidas de una escena quieta (`staging.hold: true`, sin cámara) que deja respirar la idea.
- **Corte seco por defecto.** Transiciones con efecto solo en los giros del relato (cambio de sección, revelación): 3–5 por video. El tratamiento avisa si superan el 40 %.
- **Sincronía con la voz**: los elementos entran cuando la narración los nombra (los componentes buscan la palabra; en capas, `enter.word`). Si la voz no nombra un elemento, entra a ritmo fijo: mejor reescribir el elemento con una palabra de la narración.
- **Duración mínima por componente**: el validador calcula lo que necesita cada animación; si la escena es más corta, se corta la animación (`minDurationSec`).

## Entradas (capas)

| Animación | Uso |
|---|---|
| `draw` | Líneas, caminos, conectores: el trazo construye la idea |
| `wipe` | Barras y bloques que se rellenan |
| `mask` | Imágenes y titulares que se revelan |
| `type` | Citas y textos que se escriben |
| `pop` | Elementos discretos que «caen» (obstáculos, insignias); con moderación |
| `rise` / `fade` | Tarjetas y textos secundarios |

Movimiento continuo (`loop`): `pulse` para un único elemento vivo, `float`/`drift` para ambiente; nunca en más de una o dos piezas por cuadro.

## Metáforas que el motor puede construir

| Metáfora | Construcción |
|---|---|
| **Camino con obstáculos** (fricción) | `canvas`: `shape line` (`draw`) + `shape rect` en `accent` (`pop`) sobre la línea + rótulos `s` |
| **Estaciones conectadas** (etapas) | `canvas`: insignias numeradas + `connector` entre índices (con datos circulando) |
| **Fugas** (pérdidas) | `funnel` (las partículas se salen en cada etapa) |
| **Dispersión → orden** | `data-scatter` → `data-converge` en escenas seguidas |
| **Antes / después** | `split-screen`; o la misma composición en `canvas` con y sin obstáculos |
| **Acumulación** | motivo `counter`/`tag` que cambia por escena (`storyboard.motif`) |

## Lo que se evita

- Rebotes en todo: el resorte elástico es del estilo (creator, kinetic); en editorial o premium, `glide`.
- Entradas simultáneas de muchos elementos (el ojo no sabe dónde mirar): escalona 6–10 fotogramas.
- Fondos que se mueven más que el contenido.
- Glitch, flash o tear como recurso fijo: son golpes, no transiciones de relleno.

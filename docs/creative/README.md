# Dirección creativa

Documento creativo: qué buscamos y cómo se decide. El *cómo se implementa* está en `CLAUDE.md` y `docs/DIRECTOR.md`; el flujo paso a paso en la skill `video-director`.

## Principios

1. Cada video tiene **identidad visual propia**. Nada de motion corporativo genérico.
2. Las ideas abstractas se cuentan con **metáforas visuales**, no con tarjetas de texto.
3. La **tipografía es imagen**, no subtítulo.
4. **Ritmo, espacio negativo y contraste** se deciden, no salen solos.
5. **Cada escena tiene un propósito** en el relato. Si no lo tiene, se corta o se fusiona.
6. **No todo se anima.** La quietud es una decisión: un plano fijo después de una ráfaga pesa más.
7. **Editorial antes que plantilla de redes**: revista, Swiss, documental, brutalismo, visualización de datos.
8. **La legibilidad en móvil manda** sobre cualquier efecto.
9. Sin layouts, transiciones ni patrones de animación repetidos dentro de un video ni entre videos seguidos.

La vara: *un video dirigido con intención*, no *una colección de diapositivas generadas*.

## Marca Web Wizards

- Paleta **Cultural Signal** cuando se usan colores de marca (crema `#F3EEE3`-ish, carbón, naranja señal `#FF5A1F`, lima `#DFFF3B`; pendiente de confirmar valores exactos con el cliente).
- La marca se reconoce por el **cierre** (wordmark + webwizards.click) y el **tono** (directo, didáctico, con datos), no por repetir la misma estética.
- Cada video nuevo debe diferenciarse visiblemente de los 2–3 anteriores (paleta, tipografía, composición). El historial vive en la memoria del agente y en `projects/director/*/request.json` (`direction`).

## Direcciones posibles (y su base técnica)

| Dirección | Cuándo | Base en el motor |
|---|---|---|
| Brutalismo editorial | Denuncia, contraste, datos duros | `brutalist-signal`, `editorial-brutalist` |
| Documental / cinematográfica | Casos reales, personas, lugares | `documentary` + fotos (`photo-focus`, capas `image`) |
| Tipografía suiza | Conceptos, sistemas, comparaciones | `swiss-editorial` |
| Motion minimalista | Una idea fuerte, pocas piezas | `minimal` (evita la pobreza: escenas cortas y una pieza fuerte cada una) |
| Tipografía experimental | Ensayo, giro conceptual | `experimental`, `kinetic-type` |
| Visualización de datos | Cifras con fuente | `digital-systems`, `bar-chart`, `line-chart`, `map`, `counter`, `data-*` (datos abiertos: `visual.data`) |
| Revista contemporánea | Tendencias, cultura, negocio | `premium-commercial`, `collage-mixed`, `retro-analog` |

Las bases se mezclan por dimensión (`direction.blend`: palette, typography, layout, motion, transitions, texture, image, surfaces, backdrop, rhythm, sound) y se ajustan con `overrides`. Una dirección es una **decisión de concepto**, no un preset de color.

## Referencias

`docs/creative/references/`: cinematografía, tipografía, motion y editorial. Cada técnica dice cómo se consigue en el motor o si todavía no se puede.

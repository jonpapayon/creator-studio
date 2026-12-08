# Estética editorial

Pensar como una revista o un periódico de calidad: una retícula, una voz, pocas decisiones bien tomadas.

## Lenguajes y cómo se consiguen

| Lenguaje | Rasgos | En el motor |
|---|---|---|
| **Suizo / internacional** | Retícula modular, sans precisa, un color, asimetría, mucho blanco | `swiss-editorial`; anclajes variados (`staging.anchor`) para que la retícula respire |
| **Brutalismo editorial** | Bloques duros, contraste máximo, tipografía pesada, bordes visibles | `brutalist-signal`, `editorial-brutalist`; negativos en los giros |
| **Revista contemporánea** | Serif de display con cursiva, fotografía cuidada, márgenes generosos | `premium-commercial` + fotos; `typography` de Fraunces |
| **Documental** | Foto real, rótulos sobrios, cámara en mano, fuentes visibles | `documentary`; `photo-focus`; fuente en `visual.source` |
| **Visualización de datos** | Una cifra por cuadro, ejes mínimos, fuente siempre | `bar-chart`, `counter`, `timeline` (cifras con `source` o rotuladas como ejemplo) |
| **Experimental / ensayo** | Escala extrema, campos de color, tipografía recortada | `experimental`, `kinetic-type`; `staging.type: 'giant'` |
| **Collage / recorte** | Papel, cinta, tipografías mezcladas | `collage-mixed`, `retro-analog` |

## Principios de maquetación

1. **Una retícula por video.** El estilo la define (márgenes, alineación, densidad); las escenas la varían con el anclaje, no con posiciones arbitrarias.
2. **Variar la estructura del cuadro**: en un video de 20 escenas, al menos 4 cuadros que no sean «titular arriba + pieza» (cartel, sin titular, anclado abajo, foto a sangre).
3. **El fondo acompaña, no compite.** Los fondos de formas (experimental, swiss, creator, retro, shapes) se atenúan por defecto (`staging.backdrop: 'auto'`); `full` solo en escenas sin texto denso; `off` para la quietud.
4. **El cierre es la firma**: wordmark y dominio de la marca, con la frase final como titular (`statement-close`).
5. **Fuentes y cifras**: rótulo pequeño y sobrio (`muted`, tamaño `s`), nunca escondido.

## Antipatrones (lo que hace que parezca «hecho por IA»)

- Todas las escenas con la misma estructura de titular arriba y tarjeta debajo.
- Interfaces falsas con texto de relleno (lo prohíbe `CLAUDE.md`: ningún componente inventa texto visible).
- Un fondo decorativo idéntico detrás de todo.
- Iconos genéricos para ilustrar conceptos que pedían una metáfora.
- Transición distinta en cada corte.
- Mitad inferior vacía en 9:16 sin intención (usa el anclaje o una pieza que ocupe el cuadro).

# Tipografía

La tipografía es imagen: tamaño, peso, corte y posición cuentan antes de leerse.

## Tratamientos

| Tratamiento | Cuándo | En el motor |
|---|---|---|
| **Cartel: palabra a sangre** (una palabra llena el ancho, el resto como antetítulo pequeño) | El concepto cabe en una palabra: «fricción», «tuya», «cero» | ✔ `kinetic-title` + `staging.type: 'giant'` (la palabra = `visual.emphasis`; se revela cuando la voz la dice) |
| **Pila**: una palabra por línea, cuerpo máximo | Frase corta con ritmo: «Crecer / no / siempre / es / más» | ✔ `staging.type: 'stack'` (la destacada en primario) |
| **Cinética del estilo** (marcador, bloque, decodificación, cursiva) | Frases de 3–7 palabras | ✔ `kinetic-title` con `staging.type: 'style'` (por defecto) |
| **Titular + pieza** (franja superior y componente debajo) | Explicar con interfaz o diagrama | ✔ todos los componentes con titular; varía con `staging.anchor` |
| **Sin titular**: la imagen habla | Escenas muy visuales (embudo, camino, contador) | ✔ `staging.headline: 'none'` |
| **Contorno hueco / relleno** | Contraste dentro de una frase | ◐ estilos `kinetic-type`, `brutalist-signal` (énfasis en bloque) |
| **Cifra gigante** | Dato con fuente | ✔ `counter`; capa `counter` |
| **Cita tipográfica** con atribución pequeña | Voz de un tercero, fallo, frase textual | ✔ `canvas`: capa `text` `l` + capa `text` `s` en `muted` |

## Reglas

1. **Jerarquía por tamaño, no por adorno.** Como mucho dos tamaños por cuadro, más un rótulo pequeño.
2. **≤ 9 palabras en pantalla** (lo impone el esquema); en 9:16, lo ideal son 2–6.
3. **Mayúsculas condensadas** para impacto, **serif cursiva** para el matiz (la expresión destacada en muchos estilos).
4. **Una palabra destacada por cuadro.** Si todo está destacado, nada lo está.
5. **Legibilidad en móvil**: contraste ≥ 4,5:1 con el fondo real (`qa:frames` mide los choques con el fondo; el validador revisa el contraste de la paleta).
6. Las palabras largas («transacción») no caben a cuerpo de cartel en una línea en 9:16 con fuentes anchas (Syne, Unbounded): usa `giant` (se ajusta al ancho) o reformula.

## Pares tipográficos disponibles (@fontsource local)

Anton (condensada de impacto) · Fraunces (serif editorial, cursiva) · Syne (experimental ancha) · Space Mono (rótulos, datos) · Unbounded (geométrica de volumen) · Inter (neutra, 300–800). La dimensión `typography` se mezcla con `direction.blend`.

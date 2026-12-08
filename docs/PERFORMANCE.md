# Rendimiento (Mac Intel · 8 núcleos · 8 GB)

Guía para producir sin ahogar la máquina. Fuente: https://www.remotion.dev/docs/performance más las mediciones de este proyecto.

## Lo que ya hace el sistema

- **Un worker** para toda la cola (videos grabados y Director): nunca dos renders pesados a la vez.
- **Concurrencia adaptativa** (`src/modules/rendering/resources.ts`): según la memoria libre; con < 2,5 GB libres baja a 1 pestaña. Medido: 2,8 GB libres → concurrencia 1, caché 512 MB.
- **Bundle único** por proceso y **un navegador reutilizado** para todos los segmentos.
- **Segmentos por escena con caché** (`render/segments/<hash>.mp4`): solo se renderiza lo que cambió y se une con `concat` sin recodificar. Medido: 24 segmentos ≈ 350 s desde cero; un cambio en una escena ≈ 15–30 s.
- **Voz, tiempos por palabra y fotos en caché** por escena: cambiar lo visual no vuelve a sintetizar ni a pagar.

## Reglas al escribir componentes

1. **Efectos de GPU con moderación**: `filter: blur()`, `drop-shadow`, `box-shadow`/`text-shadow` grandes, gradientes radiales a pantalla completa y `mix-blend-mode` se pintan en cada fotograma y este Mac no tiene GPU dedicada. Úsalos en piezas pequeñas o durante pocos fotogramas (transiciones), nunca permanentes a pantalla completa. Si un efecto es fijo, mejor una imagen precalculada.
2. **Nada de trabajo pesado por fotograma**: cálculos de layout, partículas y textos medidos van en `useMemo` con dependencias estables; el fotograma solo interpola.
3. **Determinismo**: `rand(seed)` de `kit.tsx`, nunca `Math.random()`; sin `Date.now()`.
4. **Fuentes**: solo las familias que usa el estilo del video (`useFonts` en `DirectorMain` ya lo filtra). No añadas familias sin `@fontsource` local.
5. **Imágenes**: tamaño de salida, no originales de 4–6K (las fotos se descargan ya reducidas; para recortar usa `sips`).
6. **Partículas y listas**: tope explícito (≤ 60 nodos animados por escena).

## Revisión visual sin quemar la máquina

- `npm run qa:frames -- <id>` renderiza 3 fotogramas por escena a escala 0,5 con un solo navegador (≈1–2 s por fotograma). Úsalo en lugar de renders completos para iterar.
- **Remotion Studio** (`npm run qa:studio -- <id>`) consume ~1 GB: ciérralo antes de un render final.
- Para comparar coste de un componente nuevo: `npx remotion benchmark src/remotion/index.ts DirectorMain --props=<props.json>` con un timeline corto de prueba (repite el render y mide).

## Antes de un render largo

- App y CLI no deben competir: si la app está abierta, la CLI encola.
- Cierra Studio, el navegador con el Player del editor y procesos de Python (Chatterbox) que no se usen.
- Si el sistema entra en swap el render va ~2× más lento: el watchdog lo reintenta con menos concurrencia.

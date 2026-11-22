import { z } from 'zod';

/** Identidad visual: separada del motor para poder cambiarla sin reconstruir nada. */
export const BrandSchema = z.object({
  id: z.string(),
  name: z.string(),
  tagline: z.string(),
  colors: z.object({
    black: z.string(),
    ivory: z.string(),
    gold: z.string(),
    gray: z.string(),
    white: z.string().default('#FFFFFF'),
  }),
  fonts: z.object({
    display: z.object({ family: z.string(), files: z.array(z.object({ file: z.string(), weight: z.number(), style: z.string() })) }),
    text: z.object({ family: z.string(), files: z.array(z.object({ file: z.string(), weight: z.number(), style: z.string() })) }),
  }),
  subtitles: z.object({
    weight: z.number().default(700),
    size: z.number().default(70),
    activeColor: z.string(),
    baseColor: z.string(),
    emphasisColor: z.string(),
  }),
  stockBlocklist: z.array(z.string()).default([]),
});
export type Brand = z.infer<typeof BrandSchema>;

/** Hoja de contactos para inspección visual: node --import tsx scripts/contact-sheet.ts salida.png img1.png img2.png ... */
import sharp from 'sharp';
const [out, ...imgs] = process.argv.slice(2);
const w = 360;
const metas = await Promise.all(imgs.map((f) => sharp(f).resize({ width: w }).toBuffer({ resolveWithObject: true })));
const h = Math.max(...metas.map((m) => m.info.height));
await sharp({ create: { width: w * imgs.length + 8 * (imgs.length - 1), height: h, channels: 3, background: '#222' } })
  .composite(metas.map((m, i) => ({ input: m.data, left: i * (w + 8), top: 0 })))
  .png()
  .toFile(out!);
console.log(out);

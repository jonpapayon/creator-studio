import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './paths';

/**
 * Huella del código del servidor/pipeline (src/ sin la interfaz web, scripts/tts y public/fonts).
 * Node con tsx no recarga módulos: si el código cambia con la app abierta, el proceso sigue ejecutando
 * la versión anterior. La cola compara la huella antes de cada trabajo y se detiene si cambió.
 */
const WATCH = ['src', 'scripts/tts'];
const SKIP = [path.join('src', 'app', 'web')];

export function codeFingerprint(root = ROOT): string {
  let count = 0;
  let size = 0;
  let newest = 0;
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      const rel = path.relative(root, full);
      if (SKIP.some((s) => rel.startsWith(s))) continue;
      if (e.isDirectory()) walk(full);
      else if (/\.(ts|tsx|py)$/.test(e.name)) {
        const st = fs.statSync(full);
        count++;
        size += st.size;
        newest = Math.max(newest, Math.floor(st.mtimeMs));
      }
    }
  };
  for (const w of WATCH) if (fs.existsSync(path.join(root, w))) walk(path.join(root, w));
  return `${count}-${size}-${newest}`;
}

let bootFingerprint: string | null = null;

/** Registra la huella con la que arrancó este proceso. */
export function markCodeLoaded(): void {
  bootFingerprint ??= codeFingerprint();
}

/** true si el código en disco ya no es el que este proceso cargó. */
export function codeIsStale(): boolean {
  if (!bootFingerprint) return false;
  return codeFingerprint() !== bootFingerprint;
}

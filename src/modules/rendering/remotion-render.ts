import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { bundle } from '@remotion/bundler';
import { ensureBrowser, makeCancelSignal, openBrowser, renderMedia, selectComposition, type HeadlessBrowser } from '@remotion/renderer';
import type { Brand } from '../../shared/brand';
import type { StageContext } from '../../shared/events';
import { PATHS } from '../../shared/paths';
import type { Edl, RenderProfile } from '../../shared/schemas';
import type { Logger } from '../../shared/logger';
import { startFileServer } from './file-server';
import { availableMemoryBytes, MIN_MEMORY_TO_RENDER, planRender, type RenderPlan } from './resources';

const COMPOSITION_ID = 'CreatorStudioMain';
/** Tiempo máximo sin avanzar ningún frame antes de considerar el render bloqueado. */
const STALL_MS = Number(process.env.RENDER_STALL_MS || 90_000);

/**
 * Navegador de render.
 * En macOS 15 Intel, chrome-headless-shell (modo headless antiguo, versiones 157 y 158 probadas)
 * no dispara requestAnimationFrame y Remotion queda bloqueado en "Waiting for root component".
 * Chrome completo en modo headless nuevo funciona. Orden de preferencia:
 *   1. BROWSER_EXECUTABLE (variable de entorno)
 *   2. Google Chrome instalado en /Applications (solo se ejecuta; no se modifica)
 *   3. Chrome for Testing descargado por Remotion dentro de node_modules
 */
export interface RenderBrowser {
  path: string;
  chromeMode: 'headless-shell' | 'chrome-for-testing';
}
const SYSTEM_CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export async function resolveBrowser(): Promise<RenderBrowser> {
  const fromEnv = process.env.BROWSER_EXECUTABLE;
  if (fromEnv && fs.existsSync(fromEnv)) {
    return { path: fromEnv, chromeMode: /headless-shell/.test(fromEnv) ? 'headless-shell' : 'chrome-for-testing' };
  }
  if (process.platform === 'darwin' && fs.existsSync(SYSTEM_CHROME)) return { path: SYSTEM_CHROME, chromeMode: 'chrome-for-testing' };
  const b = await ensureBrowser({ logLevel: 'error', chromeMode: 'chrome-for-testing' });
  if (b.type === 'local-puppeteer-browser') return { path: b.path, chromeMode: 'chrome-for-testing' };
  throw new Error('No se pudo preparar el navegador de render');
}
let bundlePromise: { hash: string; promise: Promise<string> } | null = null;

function hashDir(dirs: string[]): string {
  const h = crypto.createHash('sha1');
  const walk = (d: string) => {
    for (const f of fs.readdirSync(d).sort()) {
      const p = path.join(d, f);
      const st = fs.statSync(p);
      if (st.isDirectory()) walk(p);
      else h.update(p).update(String(st.mtimeMs)).update(String(st.size));
    }
  };
  dirs.forEach(walk);
  return h.digest('hex').slice(0, 12);
}

/** Empaqueta la composición una vez y reutiliza el bundle mientras el código no cambie. */
/** Abre un navegador de render reutilizable (ciérralo con browser.close({ silent: true })). */
export async function openRenderBrowser(): Promise<HeadlessBrowser> {
  const b = await resolveBrowser();
  return openBrowser('chrome', { browserExecutable: b.path, chromeMode: b.chromeMode, logLevel: 'error' });
}

export async function getBundle(log?: Logger): Promise<string> {
  const hash = hashDir([path.join(PATHS.root, 'src', 'remotion'), path.join(PATHS.root, 'src', 'shared'), PATHS.publicDir]);
  const outDir = path.join(PATHS.cache, 'remotion-bundle', hash);
  if (bundlePromise?.hash === hash) return bundlePromise.promise;
  if (fs.existsSync(path.join(outDir, 'index.html'))) {
    bundlePromise = { hash, promise: Promise.resolve(outDir) };
    return outDir;
  }
  log?.info('Empaquetando composición Remotion (solo la primera vez o tras cambios)');
  const promise = bundle({
    entryPoint: PATHS.remotionEntry,
    outDir,
    publicDir: PATHS.publicDir,
    enableCaching: true,
  });
  bundlePromise = { hash, promise };
  // Limpieza de bundles antiguos
  const parent = path.dirname(outDir);
  promise
    .then(() => {
      for (const d of fs.readdirSync(parent)) if (d !== hash) fs.rmSync(path.join(parent, d), { recursive: true, force: true });
    })
    .catch(() => (bundlePromise = null));
  return promise;
}

export interface RenderResult {
  file: string;
  plan: RenderPlan;
  attempts: number;
  seconds: number;
}

/**
 * Renderiza el video (sin audio; el audio procesado se mezcla aparte).
 * Detecta memoria antes de empezar y, si falla por recursos, reintenta de forma
 * controlada con menor carga intermedia, sin degradar la calidad final.
 */
export async function renderVideo(params: {
  edl?: Edl;
  brand?: Brand;
  /** Composición alternativa (p. ej. DirectorMain) y sus props; por defecto CreatorStudioMain con edl + brand. */
  compositionId?: string;
  inputProps?: Record<string, unknown>;
  /** Rango de frames (inclusivo) para renderizar solo un tramo de la composición. */
  frameRange?: [number, number];
  /** Navegador ya abierto (openRenderBrowser) para encadenar varios renders sin reabrirlo. */
  puppeteerInstance?: HeadlessBrowser;
  /** Servidor de archivos ya iniciado (se reutiliza entre tramos). */
  fileServerUrl?: string;
  projectDir: string;
  outFile: string;
  profile: RenderProfile;
  ctx: StageContext;
  log: Logger;
  maxAttempts?: number;
}): Promise<RenderResult> {
  const { ctx, log } = params;
  const avail = availableMemoryBytes();
  if (avail < MIN_MEMORY_TO_RENDER) {
    ctx.warn(`Memoria disponible baja (${(avail / 1024 ** 3).toFixed(1)} GB). Se renderiza con concurrencia mínima.`);
  }
  ctx.progress(0.01, 'Preparando navegador de render');
  const browser = await resolveBrowser();
  let browserExecutable = browser.path;
  let chromeMode = browser.chromeMode;
  ctx.progress(0.02, 'Empaquetando composición');
  const serveUrl = await getBundle(log);
  const server = params.fileServerUrl ? { url: params.fileServerUrl, close: async () => {} } : await startFileServer(params.projectDir);
  const inputProps = { ...(params.inputProps ?? { edl: params.edl, brand: params.brand }), baseUrl: server.url };
  const puppeteerInstance = params.puppeteerInstance;
  const t0 = Date.now();
  const maxAttempts = params.maxAttempts ?? 3;
  try {
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const plan = planRender(params.profile, attempt);
      log.info(`Render ${params.profile}: ${plan.note}`);
      ctx.info(`Render (${params.profile}): ${plan.note}`);
      try {
        const composition = await selectComposition({ serveUrl, id: params.compositionId ?? COMPOSITION_ID, inputProps, logLevel: 'error', browserExecutable, chromeMode, puppeteerInstance });
        const total = params.frameRange ? params.frameRange[1] - params.frameRange[0] + 1 : composition.durationInFrames;
        // Watchdog: si no avanza ningún frame en STALL_MS, se cancela y se reintenta con menos carga
        const { cancelSignal, cancel } = makeCancelSignal();
        // Reloj monotónico (en macOS no avanza mientras el equipo duerme) + detección de saltos al despertar
        let lastAdvance = performance.now();
        let lastTick = performance.now();
        let lastCount = -1;
        let stalled = false;
        const watchdog = setInterval(() => {
          const now = performance.now();
          if (now - lastTick > 20_000) lastAdvance = now; // el proceso estuvo suspendido: no cuenta como bloqueo
          lastTick = now;
          if (now - lastAdvance > STALL_MS) {
            stalled = true;
            log.warn(`Render sin progreso durante ${STALL_MS / 1000}s (frames ${lastCount}/${total}); se cancela`);
            cancel();
          }
        }, 5000);
        try {
        await renderMedia({
          cancelSignal,
          serveUrl,
          composition,
          frameRange: params.frameRange ?? null,
          puppeteerInstance,
          inputProps,
          browserExecutable,
          chromeMode,
          codec: 'h264',
          outputLocation: params.outFile,
          overwrite: true,
          muted: true,
          crf: plan.crf,
          x264Preset: plan.x264Preset,
          pixelFormat: 'yuv420p',
          colorSpace: 'bt709',
          imageFormat: 'jpeg',
          jpegQuality: plan.jpegQuality,
          scale: plan.scale,
          concurrency: plan.concurrency,
          offthreadVideoCacheSizeInBytes: plan.offthreadVideoCacheSizeInBytes,
          offthreadVideoThreads: plan.offthreadVideoThreads,
          timeoutInMilliseconds: 120_000,
          logLevel: 'error',
          onProgress: ({ renderedFrames, encodedFrames, stitchStage }) => {
            const count = renderedFrames + encodedFrames;
            if (count !== lastCount) {
              lastCount = count;
              lastAdvance = performance.now();
            }
            const frac = stitchStage === 'muxing' ? 0.99 : (renderedFrames + encodedFrames) / (2 * total);
            ctx.progress(0.03 + 0.96 * frac, `Frames renderizados ${renderedFrames}/${total} · codificados ${encodedFrames}/${total}`);
          },
        });
        } catch (e) {
          if (stalled) throw new Error(`Render bloqueado (sin progreso ${STALL_MS / 1000}s)`);
          throw e;
        } finally {
          clearInterval(watchdog);
        }
        return { file: params.outFile, plan, attempts: attempt + 1, seconds: Math.round((Date.now() - t0) / 1000) };
      } catch (e) {
        lastErr = e;
        const msg = (e as Error).message ?? String(e);
        log.error(`Render falló (intento ${attempt + 1}/${maxAttempts})`, msg.slice(0, 2000));
        ctx.warn(`Render falló (intento ${attempt + 1}): ${msg.slice(0, 200)}`);
        // Chrome del sistema no arranca (p. ej. se actualizó con una instancia vieja abierta):
        // se cambia a Chrome for Testing, aislado dentro del proyecto.
        if (/connect to the browser|Failed to launch|browser process/i.test(msg) && browserExecutable === browser.path && !process.env.BROWSER_EXECUTABLE) {
          ctx.info('Chrome del sistema no arrancó; se usa Chrome for Testing del proyecto (primera vez: descarga)');
          const b = await ensureBrowser({ logLevel: 'error', chromeMode: 'chrome-for-testing' });
          if (b.type === 'local-puppeteer-browser') {
            browserExecutable = b.path;
            chromeMode = 'chrome-for-testing';
          }
        }
        if (attempt + 1 < maxAttempts) ctx.info('Reintentando con menor concurrencia y caché (misma calidad final)');
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  } finally {
    await server.close();
  }
}

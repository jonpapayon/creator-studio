import { EventEmitter } from 'node:events';
import type { StageName } from './schemas';

/**
 * Eventos reales del pipeline. `progress` solo se emite cuando existe una medida
 * real (segundos procesados por FFmpeg, frames renderizados, segmentos transcritos...).
 */
export type PipelineEvent =
  | { type: 'stage-start'; projectId: string; stage: StageName; at: string }
  | {
      type: 'progress';
      projectId: string;
      stage: StageName;
      /** 0-1, derivado de una medida concreta. */
      progress: number;
      detail: string;
    }
  | { type: 'log'; projectId: string; stage: StageName; level: 'info' | 'warn'; message: string }
  | { type: 'stage-done'; projectId: string; stage: StageName; at: string; skipped?: boolean }
  | { type: 'stage-error'; projectId: string; stage: StageName; error: string }
  | { type: 'project-done'; projectId: string; file: string }
  | { type: 'project-failed'; projectId: string; error: string }
  | { type: 'queue'; queued: number; running: string | null }
  | DirectorEvent;

/** Eventos del AI Video Director (un único tipo; `kind` distingue progreso, avisos y fin). */
export interface DirectorEvent {
  type: 'director';
  projectId: string;
  kind: 'progress' | 'log' | 'done' | 'failed';
  progress?: number;
  detail?: string;
  message?: string;
  level?: 'info' | 'warn';
}

class Bus extends EventEmitter {
  emitEvent(e: PipelineEvent) {
    this.emit('event', e);
  }
  onEvent(fn: (e: PipelineEvent) => void) {
    this.on('event', fn);
    return () => this.off('event', fn);
  }
}

export const bus = new Bus();
bus.setMaxListeners(100);

/** Contexto que recibe cada etapa. */
export interface StageContext {
  projectId: string;
  stage: StageName;
  progress(fraction: number, detail: string): void;
  info(message: string): void;
  warn(message: string): void;
  signal?: AbortSignal;
}

export function createStageContext(projectId: string, stage: StageName, onWarn?: (m: string) => void): StageContext {
  let last = -1;
  let lastAt = 0;
  return {
    projectId,
    stage,
    progress(fraction, detail) {
      const f = Math.max(0, Math.min(1, fraction));
      const now = Date.now();
      // Limita la frecuencia de eventos (máx ~4/s) salvo al completar.
      if (f !== 1 && Math.abs(f - last) < 0.005 && now - lastAt < 250) return;
      if (f !== 1 && now - lastAt < 250) return;
      last = f;
      lastAt = now;
      bus.emitEvent({ type: 'progress', projectId, stage, progress: f, detail });
    },
    info(message) {
      bus.emitEvent({ type: 'log', projectId, stage, level: 'info', message });
    },
    warn(message) {
      onWarn?.(message);
      bus.emitEvent({ type: 'log', projectId, stage, level: 'warn', message });
    },
  };
}

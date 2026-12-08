import { ENV } from '../../shared/env';
import { PexelsProvider } from './pexels';
import { NasaProvider } from './nasa';
import { OpenverseProvider } from './openverse';
import { PixabayProvider } from './pixabay';
import type { StockProvider } from './provider';

/** Proveedor de stock según STOCK_PROVIDER (pixabay por defecto). */
export function createStockProvider(name = ENV.stockProvider): StockProvider {
  if (name === 'pexels') return new PexelsProvider(ENV.pexelsApiKey);
  return new PixabayProvider(ENV.pixabayApiKey);
}

export const PROVIDER_LABEL: Record<string, string> = { pixabay: 'Pixabay', pexels: 'Pexels', library: 'Biblioteca', openverse: 'Openverse', nasa: 'NASA' };
export const PROVIDER_HOME: Record<string, string> = { pixabay: 'https://pixabay.com', pexels: 'https://www.pexels.com', openverse: 'https://openverse.org', nasa: 'https://images.nasa.gov' };

export const EXTRA_PROVIDERS = ['openverse', 'nasa'] as const;
export type ExtraProvider = (typeof EXTRA_PROVIDERS)[number];

/**
 * Fuentes abiertas que el Director consulta además del proveedor principal (no lo sustituyen):
 * DIRECTOR_STOCK_EXTRA=openverse,nasa (por defecto) · none para desactivarlas.
 */
export function extraStockProviders(value = process.env.DIRECTOR_STOCK_EXTRA, fetchImpl?: typeof fetch): StockProvider[] {
  const names = (value ?? 'openverse,nasa').split(',').map((x) => x.trim().toLowerCase());
  return EXTRA_PROVIDERS.filter((n) => names.includes(n)).map((n) => (n === 'openverse' ? new OpenverseProvider(fetchImpl) : new NasaProvider(fetchImpl)));
}

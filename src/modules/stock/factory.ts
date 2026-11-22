import { ENV } from '../../shared/env';
import { PexelsProvider } from './pexels';
import { PixabayProvider } from './pixabay';
import type { StockProvider } from './provider';

/** Proveedor de stock según STOCK_PROVIDER (pixabay por defecto). */
export function createStockProvider(name = ENV.stockProvider): StockProvider {
  if (name === 'pexels') return new PexelsProvider(ENV.pexelsApiKey);
  return new PixabayProvider(ENV.pixabayApiKey);
}

export const PROVIDER_LABEL: Record<string, string> = { pixabay: 'Pixabay', pexels: 'Pexels', library: 'Biblioteca' };
export const PROVIDER_HOME: Record<string, string> = { pixabay: 'https://pixabay.com', pexels: 'https://www.pexels.com' };

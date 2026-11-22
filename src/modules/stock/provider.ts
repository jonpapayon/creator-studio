/** Contrato común para proveedores de stock (Pixabay por defecto, Pexels opcional). */

export interface StockFile {
  url: string;
  width: number;
  height: number;
  quality?: string;
  fps?: number;
  /** Tamaño aproximado en bytes, si el proveedor lo informa. */
  size?: number;
}

export interface StockAsset {
  provider: string;
  id: string;
  kind: 'video' | 'photo';
  width: number;
  height: number;
  duration?: number;
  /** Texto descriptivo del recurso (slug de URL / alt). Base para validar pertinencia. */
  description: string;
  author: string;
  authorUrl?: string;
  /** Página del recurso en el proveedor. */
  pageUrl: string;
  files: StockFile[];
  license: string;
}

export interface SearchOptions {
  orientation: 'portrait' | 'landscape' | 'square';
  perPage: number;
  locale?: string;
}

export interface StockProvider {
  readonly name: string;
  readonly available: boolean;
  searchVideos(query: string, opts: SearchOptions): Promise<StockAsset[]>;
  searchPhotos(query: string, opts: SearchOptions): Promise<StockAsset[]>;
}

export class StockUnavailableError extends Error {}

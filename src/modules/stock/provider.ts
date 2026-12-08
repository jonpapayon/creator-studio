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
  /** Atribución completa exigida por la licencia (CC BY): título, autor, fuente y licencia. */
  attribution?: string;
  /** Colección de origen dentro de un agregador (Openverse: flickr, wikimedia…). */
  origin?: string;
  /** Miniatura pequeña del proveedor (solo para evaluar y mostrar resultados, nunca para el render). */
  preview?: string;
  /** Etiquetas del proveedor, en orden (la primera suele ser el tema principal). */
  tags?: string[];
  /** Señales de calidad que publica el proveedor. */
  popularity?: { views: number; downloads: number; likes: number };
}

export interface SearchOptions {
  orientation: 'portrait' | 'landscape' | 'square';
  perPage: number;
  locale?: string;
  /** Filtros opcionales del proveedor (Pixabay: category, editors_choice, order, min_width/min_height). */
  category?: StockCategory | null;
  editorsChoice?: boolean;
  order?: 'popular' | 'latest';
  minWidth?: number;
  minHeight?: number;
  /** Orientación de fotos en Pixabay. Por defecto horizontal (sin acceso completo las fotos llegan a 1280 px). */
  photoOrientation?: 'horizontal' | 'vertical' | 'all';
}

export const STOCK_CATEGORIES = ['backgrounds', 'fashion', 'nature', 'science', 'education', 'feelings', 'health', 'people', 'religion', 'places', 'animals', 'industry', 'computer', 'food', 'sports', 'transportation', 'travel', 'buildings', 'business', 'music'] as const;
export type StockCategory = (typeof STOCK_CATEGORIES)[number];

export interface StockProvider {
  readonly name: string;
  readonly available: boolean;
  searchVideos(query: string, opts: SearchOptions): Promise<StockAsset[]>;
  searchPhotos(query: string, opts: SearchOptions): Promise<StockAsset[]>;
}

export class StockUnavailableError extends Error {}

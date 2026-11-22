import fs from 'node:fs';
import path from 'node:path';
import { BrandSchema, type Brand } from './brand';
import { PATHS } from './paths';

export function loadBrand(id: string): Brand {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`Identificador de marca inválido: ${id}`);
  const file = path.join(PATHS.brands, `${id}.json`);
  if (!fs.existsSync(file)) throw new Error(`No existe la marca ${id} (${file})`);
  return BrandSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
}

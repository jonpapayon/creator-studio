import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: path.resolve(__dirname, 'src/app/web'),
  publicDir: false,
  plugins: [react()],
  build: { outDir: path.resolve(__dirname, 'dist/web'), emptyOutDir: true },
  server: { proxy: { '/api': 'http://127.0.0.1:4321', '/fonts': 'http://127.0.0.1:4321' } },
});

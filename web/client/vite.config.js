import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// In development the API runs separately on :3001 and Vite proxies /api to it,
// so the browser sees one origin - the same as production, where the API
// server also serves the built client.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': { target: 'http://localhost:3001', changeOrigin: false } }
  },
  build: { outDir: 'dist', sourcemap: false }
});

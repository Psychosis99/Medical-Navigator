import fs from 'node:fs';
import path from 'node:path';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * `vite build --mode pages` makes the email-only site for GitHub Pages: static
 * files under BASE_PATH (a project site lives at /<repository>), no server.
 *
 * Pages has no catch-all route, so /guide gets a real file, and 404.html loads
 * the app for anything else, which then goes to the home page.
 */
const pagesFiles = {
  name: 'pages-files',
  writeBundle({ dir }) {
    const index = path.join(dir, 'index.html');
    fs.mkdirSync(path.join(dir, 'guide'), { recursive: true });
    for (const f of ['404.html', 'guide/index.html']) fs.copyFileSync(index, path.join(dir, f));
  }
};

// In development the API runs separately on :3001 and Vite proxies /api to it,
// so the browser sees one origin - the same as production, where the API
// server also serves the built client.
export default defineConfig(({ mode }) => {
  const pages = mode === 'pages';
  if (pages) process.env.VITE_EMAIL_ONLY = 'true';
  return {
    base: pages ? `${(process.env.BASE_PATH ?? '/Medical-Navigator').replace(/\/$/, '')}/` : '/',
    plugins: [react(), pages && pagesFiles],
    server: {
      port: 5173,
      proxy: { '/api': { target: 'http://localhost:3001', changeOrigin: false } }
    },
    build: { outDir: pages ? 'dist-pages' : 'dist', sourcemap: false }
  };
});

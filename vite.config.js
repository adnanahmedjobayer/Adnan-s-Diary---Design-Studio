import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

function offlinePwaPlugin() {
  let outDir = 'dist';

  return {
    name: 'offline-pwa-builder',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir || 'dist');
    },
    transformIndexHtml(html) {
      let out = html;
      if (!out.includes('manifest.webmanifest')) {
        out = out.replace('</head>', '  <link rel="manifest" href="/manifest.webmanifest" />\n  </head>');
      }
      if (!out.includes('name="theme-color"')) {
        out = out.replace('</head>', '  <meta name="theme-color" content="#141e30" />\n  </head>');
      }
      return out;
    },
    closeBundle() {
      if (!fs.existsSync(outDir)) return;

      const manifest = {
        name: "Adnan's Diary",
        short_name: "Adnan's Diary",
        description: 'Offline creative quote and graphic editor',
        theme_color: '#141e30',
        background_color: '#0b0e14',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
        ]
      };
      fs.writeFileSync(path.join(outDir, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2));

      const walk = (dir) => {
        let list = [];
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, ent.name);
          if (ent.isDirectory()) list = list.concat(walk(full));
          else if (ent.isFile()) {
            const rel = '/' + path.relative(outDir, full).split(path.sep).join('/');
            if (rel !== '/sw.js') list.push(rel);
          }
        }
        return list;
      };

      const allFiles = Array.from(new Set(['/', ...walk(outDir)]));
      const hash = crypto.createHash('md5').update(allFiles.join('|')).digest('hex').slice(0, 10);

      const swCode = [
        "const CACHE_NAME = 'adnans-offline-" + hash + "';",
        "const SHELL_URLS = ['/', '/index.html', '/manifest.webmanifest'];",
        '',
        "self.addEventListener('install', (event) => {",
        '  event.waitUntil(',
        '    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_URLS).catch(() => {})).then(() => self.skipWaiting())',
        '  );',
        '});',
        '',
        "self.addEventListener('activate', (event) => {",
        '  event.waitUntil(',
        '    caches.keys().then((keys) =>',
        '      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))',
        '    ).then(() => self.clients.claim())',
        '  );',
        '});',
        '',
        "self.addEventListener('fetch', (event) => {",
        '  const req = event.request;',
        "  if (req.method !== 'GET' || !req.url.startsWith('http')) return;",
        "  if (req.url.includes('googleapis.com') || req.url.includes('firebaseio.com') || req.url.includes('script.google.com') || req.url.includes('script.googleusercontent.com') || req.url.includes('/__/auth')) return;",
        '',
        "  if (req.mode === 'navigate') {",
        '    event.respondWith(',
        '      caches.open(CACHE_NAME).then(async (cache) => {',
        "        const cached = (await cache.match('/index.html')) || (await cache.match('/'));",
        '        const netPromise = fetch(req)',
        '          .then((res) => {',
        "            if (res && res.ok) cache.put('/index.html', res.clone());",
        '            return res;',
        '          })',
        '          .catch(() => null);',
        '        if (cached) {',
        '          event.waitUntil(netPromise);',
        '          return cached;',
        '        }',
        '        return (await netPromise) || Response.error();',
        '      })',
        '    );',
        '    return;',
        '  }',
        '',
        '  event.respondWith(',
        '    caches.match(req, { ignoreSearch: true }).then((cached) => {',
        '      if (cached) return cached;',
        '      return fetch(req)',
        '        .then((res) => {',
        "          if (res && (res.status === 200 || res.type === 'opaque')) {",
        '            const copy = res.clone();',
        '            caches.open(CACHE_NAME).then((c) => c.put(req, copy));',
        '          }',
        '          return res;',
        '        })',
        '        .catch(() => Response.error());',
        '    })',
        '  );',
        '});'
      ].join('\n');

      fs.writeFileSync(path.join(outDir, 'sw.js'), swCode);
      console.log(`Lightweight Offline PWA ready (${allFiles.length} total assets on-demand)`);
    }
  };
}

export default defineConfig({
  plugins: [react(), offlinePwaPlugin()],
  build: {
    target: 'es2020',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('firebase')) return 'vendor-firebase';
          if (id.includes('jszip')) return 'vendor-zip';
          if (id.includes('path-bool')) return 'vendor-pathbool';
          if (id.includes('lucide-react')) return 'vendor-lucide';
          if (id.includes('/react/') || (id.includes('/react-dom/') && !id.includes('server'))) {
            return 'vendor-react';
          }
        }
      }
    }
  }
});

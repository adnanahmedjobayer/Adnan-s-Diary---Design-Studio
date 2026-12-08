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
      fs.writeFileSync(
        path.join(outDir, 'manifest.webmanifest'),
        JSON.stringify(manifest, null, 2)
      );

      const walk = (dir) => {
        let list = [];
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, ent.name);
          if (ent.isDirectory()) {
            list = list.concat(walk(full));
          } else if (ent.isFile()) {
            const rel = '/' + path.relative(outDir, full).split(path.sep).join('/');
            if (rel !== '/sw.js') list.push(rel);
          }
        }
        return list;
      };

      const allFiles = Array.from(new Set(['/', ...walk(outDir)]));
      const isAiChunk = (u) => /vendor-ai|vendor-firebase/i.test(u);
      const coreUrls = allFiles.filter(
        (u) => (!isAiChunk(u) && /\.(html|js|css|webmanifest)$/i.test(u)) || u === '/'
      );
      const assetUrls = allFiles.filter((u) => !coreUrls.includes(u) && !isAiChunk(u));

      const hash = crypto
        .createHash('md5')
        .update(allFiles.join('|'))
        .digest('hex')
        .slice(0, 10);

      const swCode = [
        "const CACHE_NAME = 'adnans-offline-" + hash + "';",
        "const DONE_FLAG_URL = '/__offline_download_done__';",
        'const CORE_URLS = ' + JSON.stringify(coreUrls) + ';',
        'const ASSET_URLS = ' + JSON.stringify(assetUrls) + ';',
        'let isDownloading = false;',
        '',
        'async function cacheUrl(cache, u) {',
        '  try {',
        '    const encoded = encodeURI(u);',
        '    const existing = await cache.match(encoded);',
        '    if (existing) return true;',
        "    const res = await fetch(encoded, { cache: 'no-cache' });",
        '    if (res && res.ok) {',
        '      await cache.put(encoded, res.clone());',
        "      if (u === '/index.html') await cache.put('/', res.clone());",
        '      return true;',
        '    }',
        '    return false;',
        '  } catch {',
        '    return false;',
        '  }',
        '}',
        '',
        'async function broadcast(payload) {',
        '  const clients = await self.clients.matchAll({ type: "window" });',
        '  for (const client of clients) {',
        '    client.postMessage(payload);',
        '  }',
        '}',
        '',
        'async function runOneTimeDownload() {',
        '  if (isDownloading) return;',
        '  isDownloading = true;',
        '  try {',
        '    const cache = await caches.open(CACHE_NAME);',
        '    const alreadyDone = await cache.match(DONE_FLAG_URL);',
        '    if (alreadyDone) {',
        "      await broadcast({ type: 'OFFLINE_DOWNLOAD_DONE' });",
        '      return;',
        '    }',
        '    const queue = Array.from(new Set([...CORE_URLS, ...ASSET_URLS]));',
        '    const total = queue.length || 1;',
        '    let done = 0;',
        '    let allOk = true;',
        "    await broadcast({ type: 'OFFLINE_DOWNLOAD_PROGRESS', done: 0, total, percent: 0 });",
        '    for (let i = 0; i < queue.length; i += 2) {',
        '      const chunk = queue.slice(i, i + 2);',
        '      const res = await Promise.all(chunk.map((u) => cacheUrl(cache, u)));',
        '      if (res.some((ok) => !ok)) allOk = false;',
        '      done = Math.min(total, done + chunk.length);',
        '      const percent = Math.round((done / total) * 100);',
        "      await broadcast({ type: 'OFFLINE_DOWNLOAD_PROGRESS', done, total, percent });",
        '    }',
        '    if (allOk) {',
        "      await cache.put(DONE_FLAG_URL, new Response('1'));",
        "      await broadcast({ type: 'OFFLINE_DOWNLOAD_DONE' });",
        '    }',
        '  } finally {',
        '    isDownloading = false;',
        '  }',
        '}',
        '',
        "self.addEventListener('install', (event) => {",
        '  event.waitUntil(',
        '    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_URLS.slice(0, 8).map((u) => encodeURI(u))).catch(() => {})).then(() => self.skipWaiting())',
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
        "self.addEventListener('message', (event) => {",
        "  if (event.data && event.data.type === 'START_OFFLINE_DOWNLOAD') {",
        '    event.waitUntil(runOneTimeDownload());',
        '  }',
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
        '            if (res && res.ok) {',
        "              cache.put('/index.html', res.clone());",
        '            }',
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
      console.log(`Offline PWA ready (${coreUrls.length} core + ${assetUrls.length} assets)`);
    }
  };
}

export default defineConfig({
  plugins: [react(), offlinePwaPlugin()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('@tensorflow')) return 'vendor-ai';
          if (id.includes('firebase')) return 'vendor-firebase';
          if (id.includes('jszip')) return 'vendor-zip';
        }
      }
    }
  }
});

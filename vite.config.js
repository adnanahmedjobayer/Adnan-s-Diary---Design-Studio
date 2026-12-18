import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const SITE_URL = 'https://adnans-diary-design-studio.vercel.app';

function offlinePwaPlugin() {
  let outDir = 'dist';

  return {
    name: 'offline-pwa-builder',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir || 'dist');
    },
    closeBundle() {
      if (!fs.existsSync(outDir)) return;

      const manifest = {
        id: '/',
        name: "Adnan's Diary — Design Studio",
        short_name: "Adnan's Diary",
        description: 'Offline Bengali & English quote maker, vector shape builder and graphic studio',
        theme_color: '#141e30',
        background_color: '#0b0e14',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        categories: ['graphics', 'design', 'productivity'],
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
        ],
        shortcuts: [
          { name: 'New Text Quote', short_name: 'Quote', url: '/?tab=text' },
          { name: 'Shape Studio', short_name: 'Shapes', url: '/?tab=shapes' }
        ],
        file_handlers: [
          {
            action: '/',
            accept: {
              'application/octet-stream': ['.adp'],
              'application/zip': ['.adp']
            }
          }
        ],
        share_target: {
          action: '/?share-target=1',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            title: 'title',
            text: 'text',
            files: [
              {
                name: 'media',
                accept: ['image/*']
              }
            ]
          }
        }
      };
      fs.writeFileSync(path.join(outDir, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2));

      fs.writeFileSync(
        path.join(outDir, 'robots.txt'),
        `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml\n`
      );

      const today = new Date().toISOString().slice(0, 10);
      fs.writeFileSync(
        path.join(outDir, 'sitemap.xml'),
        [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
          '  <url>',
          `    <loc>${SITE_URL}/</loc>`,
          `    <lastmod>${today}</lastmod>`,
          '    <changefreq>weekly</changefreq>',
          '    <priority>1.0</priority>',
          '  </url>',
          '</urlset>'
        ].join('\n')
      );

      const walk = (dir) => {
        let list = [];
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, ent.name);
          if (ent.isDirectory()) list = list.concat(walk(full));
          else if (ent.isFile()) {
            const rel = '/' + path.relative(outDir, full).split(path.sep).join('/');
            if (rel !== '/sw.js' && rel !== '/version.json' && rel !== '/robots.txt' && rel !== '/sitemap.xml') {
              list.push(rel);
            }
          }
        }
        return list;
      };

      const allFiles = Array.from(new Set(['/', ...walk(outDir)]));
      const isOnlineOnly = (u) =>
        /vendor-firebase|CommunityModal|QuotesModal|NotificationsModal|firebaseClient|driveStorage|OnlineStudio/i.test(u);

      const codeFirst = allFiles.filter(
        (u) => !isOnlineOnly(u) && (/\.(html|js|css|webmanifest)$/i.test(u) || u === '/')
      );
      const mediaAssets = allFiles.filter((u) => !codeFirst.includes(u) && !isOnlineOnly(u));
      const queueUrls = Array.from(new Set([...codeFirst, ...mediaAssets]));

      const hash = crypto.createHash('md5').update(allFiles.join('|')).digest('hex').slice(0, 10);
      fs.writeFileSync(path.join(outDir, 'version.json'), JSON.stringify({ version: hash, builtAt: Date.now() }));

      const swCode = [
        "const CACHE_VERSION = '" + hash + "';",
        "const CACHE_NAME = 'adnans-offline-' + CACHE_VERSION;",
        "const SHARED_INBOX = 'adnans-shared-inbox';",
        "const DONE_FLAG_URL = '/__offline_done_' + CACHE_VERSION + '__';",
        "const SHELL_URLS = ['/', '/index.html', '/manifest.webmanifest'];",
        'const QUEUE_URLS = ' + JSON.stringify(queueUrls) + ';',
        'let isDownloading = false;',
        '',
        'function getLabel(u) {',
        "  if (/ShapeStudio|InlineShapeStudio/i.test(u)) return 'Shape Studio';",
        "  if (/TextPanel|TextBasic|TextEffect|TextStyle/i.test(u)) return 'Text Tools';",
        "  if (/ShapePanel|ShapeTools|ShapeStyle/i.test(u)) return 'Shape Tools';",
        "  if (/BackgroundPanel|BgCrop|ImageEraser/i.test(u)) return 'Bg & Crop';",
        "  if (/ColorPicker|GradientEditor/i.test(u)) return 'Color Studio';",
        "  if (/vendor-pathbool/i.test(u)) return 'Vector Engine';",
        "  if (/vendor-zip/i.test(u)) return 'Theme Engine';",
        "  if (/vendor-react|vendor-lucide/i.test(u)) return 'Core UI';",
        "  if (/\\.(ttf|otf|woff2?)$/i.test(u)) return 'Fonts';",
        "  if (/\\.adp$/i.test(u)) return 'Themes';",
        "  if (/\\.(png|jpg|jpeg|webp|svg)$/i.test(u)) return 'Stickers & Assets';",
        "  if (/\\.css$/i.test(u)) return 'Styles';",
        "  return 'App Modules';",
        '}',
        '',
        'async function cacheUrl(cache, u, forceFresh = false) {',
        '  const encoded = encodeURI(u);',
        '  let existing = null;',
        '  try {',
        '    existing = await cache.match(encoded);',
        '    if (existing && !forceFresh) return true;',
        "    const res = await fetch(encoded, { cache: 'no-cache' });",
        '    if (res && res.ok) {',
        '      await cache.put(encoded, res.clone());',
        "      if (u === '/index.html') await cache.put('/', res.clone());",
        '      return true;',
        '    }',
        '    return Boolean(existing);',
        '  } catch {',
        '    return Boolean(existing);',
        '  }',
        '}',
        '',
        'async function broadcast(payload) {',
        "  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });",
        '  for (const client of clients) {',
        '    client.postMessage(payload);',
        '  }',
        '}',
        '',
        'async function runOfflineDownload(forceFresh = false) {',
        '  if (isDownloading) return;',
        '  isDownloading = true;',
        '  try {',
        '    const cache = await caches.open(CACHE_NAME);',
        '    if (!forceFresh) {',
        '      const alreadyDone = await cache.match(DONE_FLAG_URL);',
        '      if (alreadyDone) {',
        "        await broadcast({ type: 'OFFLINE_DOWNLOAD_DONE', version: CACHE_VERSION });",
        '        return;',
        '      }',
        '    }',
        '    const total = QUEUE_URLS.length || 1;',
        '    let done = 0;',
        '    let allOk = true;',
        "    await broadcast({ type: 'OFFLINE_DOWNLOAD_PROGRESS', done: 0, total, percent: 0, label: 'Checking files...' });",
        '    for (let i = 0; i < QUEUE_URLS.length; i += 2) {',
        '      const chunk = QUEUE_URLS.slice(i, i + 2);',
        '      const label = getLabel(chunk[0]);',
        '      const res = await Promise.all(chunk.map((u) => cacheUrl(cache, u, forceFresh)));',
        '      if (res.some((ok) => !ok)) allOk = false;',
        '      done = Math.min(total, done + chunk.length);',
        '      const percent = Math.round((done / total) * 100);',
        "      await broadcast({ type: 'OFFLINE_DOWNLOAD_PROGRESS', done, total, percent, label });",
        '    }',
        '    if (allOk) {',
        "      await cache.put(DONE_FLAG_URL, new Response('1'));",
        "      await broadcast({ type: 'OFFLINE_DOWNLOAD_DONE', version: CACHE_VERSION });",
        '    }',
        '  } finally {',
        '    isDownloading = false;',
        '  }',
        '}',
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
        '      Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== SHARED_INBOX).map((k) => caches.delete(k)))',
        "    ).then(() => self.clients.claim()).then(() => broadcast({ type: 'SW_ACTIVATED', version: CACHE_VERSION }))",
        '  );',
        '});',
        '',
        "self.addEventListener('message', (event) => {",
        "  if (event.data && event.data.type === 'START_OFFLINE_DOWNLOAD') {",
        '    event.waitUntil(runOfflineDownload(Boolean(event.data.force)));',
        '  }',
        "  if (event.data && event.data.type === 'PURGE_ALL_CACHES') {",
        '    event.waitUntil(',
        '      caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHARED_INBOX).map((k) => caches.delete(k))))',
        '        .then(() => runOfflineDownload(true))',
        '    );',
        '  }',
        '});',
        '',
        "self.addEventListener('fetch', (event) => {",
        '  const req = event.request;',
        "  if (req.method === 'POST' && req.url.includes('share-target=1')) {",
        '    event.respondWith((async () => {',
        '      try {',
        '        const fd = await req.formData();',
        "        const mediaFile = fd.get('media');",
        "        const sharedText = fd.get('text') || fd.get('title') || '';",
        '        const inbox = await caches.open(SHARED_INBOX);',
        "        if (mediaFile && typeof mediaFile.arrayBuffer === 'function') {",
        '          const buf = await mediaFile.arrayBuffer();',
        "          await inbox.put('/__shared_image__', new Response(buf, { headers: { 'Content-Type': mediaFile.type || 'image/png' } }));",
        '        }',
        '        if (sharedText && String(sharedText).trim()) {',
        "          await inbox.put('/__shared_text__', new Response(String(sharedText).trim(), { headers: { 'Content-Type': 'text/plain;charset=utf-8' } }));",
        '        }',
        '      } catch {}',
        "      return Response.redirect('/?shared=1', 303);",
        '    })());',
        '    return;',
        '  }',
        "  if (req.method !== 'GET' || !req.url.startsWith('http')) return;",
        "  if (req.url.includes('/_vercel/') || req.url.endsWith('/version.json') || req.url.includes('googleapis.com') || req.url.includes('firebaseio.com') || req.url.includes('script.google.com') || req.url.includes('script.googleusercontent.com') || req.url.includes('/__/auth')) return;",
        '',
        "  if (req.mode === 'navigate') {",
        '    event.respondWith(',
        '      caches.open(CACHE_NAME).then(async (cache) => {',
        "        const cached = (await cache.match('/index.html')) || (await cache.match('/'));",
        '        const netPromise = fetch(req)',
        '          .then((res) => {',
        "            if (res && res.ok) {",
        "              cache.put('/index.html', res.clone());",
        "              cache.put('/', res.clone());",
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
        '            const urlPath = new URL(req.url).pathname;',
        '            if (!/vendor-firebase|CommunityModal|QuotesModal|NotificationsModal|firebaseClient|driveStorage|OnlineStudio/i.test(urlPath)) {',
        '              const copy = res.clone();',
        '              caches.open(CACHE_NAME).then((c) => c.put(req, copy));',
        '            }',
        '          }',
        '          return res;',
        '        })',
        '        .catch(() => Response.error());',
        '    })',
        '  );',
        '});'
      ].join('\n');

      fs.writeFileSync(path.join(outDir, 'sw.js'), swCode);
      console.log(`SEO + Share/File PWA ready (${queueUrls.length} files, hash ${hash})`);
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

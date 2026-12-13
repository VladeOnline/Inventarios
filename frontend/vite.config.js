import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { createHash } from 'node:crypto'

function offlineShell() {
  return {
    name: 'rag-offline-shell',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter(name => name !== 'sw.js')
      const hash = createHash('sha256')
      for (const name of files.sort()) { hash.update(name); const item = bundle[name]; hash.update(item.type === 'chunk' ? item.code : item.source) }
      const cache = `rag-shell-${hash.digest('hex').slice(0, 16)}`
      const assets = ['./', './index.html', './favicon.svg', './rag-byagro-logo.jpeg', './login-follaje.png', './sidebar-campo.svg', ...files.map(name => `./${name}`)]
      const source = `const CACHE = ${JSON.stringify(cache)};\nconst ASSETS = ${JSON.stringify([...new Set(assets)])};\nself.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS))));\nself.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('rag-shell-') && key !== CACHE).map(key => caches.delete(key))))));\nself.addEventListener('fetch', event => { const request = event.request; const url = new URL(request.url); if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return; if (request.mode === 'navigate') { event.respondWith(fetch(request).catch(() => caches.match('./index.html'))); return; } event.respondWith(caches.match(request).then(cached => cached || fetch(request))); });\n`
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), offlineShell()],
  server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
  preview: { proxy: { '/api': 'http://127.0.0.1:3000' } },
})

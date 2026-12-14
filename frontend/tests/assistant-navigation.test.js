import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { JSDOM } from 'jsdom'
import { indexedDB } from 'fake-indexeddb'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { build } from 'vite'
import react from '@vitejs/plugin-react'
import { openLocalInventory } from '../src/local-inventory.js'

test('abrir el asistente desde el inventario local no deja la pantalla en blanco', async () => {
  await build({ configFile: false, logLevel: 'silent', plugins: [react()], build: { ssr: 'src/App.jsx', outDir: '.cache/assistant-navigation-test', emptyOutDir: true } })
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://localhost' })
  const globals = { window: dom.window, document: dom.window.document, sessionStorage: dom.window.sessionStorage, navigator: dom.window.navigator, indexedDB, IS_REACT_ACT_ENVIRONMENT: true }
  const previous = Object.fromEntries(Object.keys(globals).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]))
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  let root
  try {
    sessionStorage.setItem('rag_token', 'local:test')
    sessionStorage.setItem('rag_offline_user', JSON.stringify({ id: 1, email: 'prueba@example.com' }))
    const local = await openLocalInventory()
    try { await local.initializeEmpty('https://localhost|1|prueba@example.com'); await local.finishSetup('https://localhost|1|prueba@example.com') } finally { local.close() }
    const { default: App } = await import(pathToFileURL(resolve('.cache/assistant-navigation-test/App.js')).href)
    root = createRoot(document.getElementById('root'))
    await act(async () => { root.render(React.createElement(App)) })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 100)) })
    const assistant = document.querySelector('button[aria-label="Asistente"]')
    assert.ok(assistant)
    await act(async () => { assistant.click(); await new Promise(resolve => setTimeout(resolve, 50)) })
    assert.match(document.body.textContent, /Consulta y prepara operaciones para revisar/)
    assert.match(document.body.textContent, /Falta configurar la clave/)
    assert.ok(document.querySelector('[aria-label="Navegación principal"]'))
  } finally {
    if (root) await act(async () => root.unmount())
    dom.window.close()
    for (const [name, descriptor] of Object.entries(previous)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else delete globalThis[name]
    }
  }
})

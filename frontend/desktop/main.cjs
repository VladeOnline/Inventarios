const { app, BrowserWindow, dialog, ipcMain, net, protocol, safeStorage, session } = require('electron')
const fs = require('node:fs/promises')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

protocol.registerSchemesAsPrivileged([{ scheme: 'rag', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, allowServiceWorkers: true } }])
const smokeTest = process.argv.includes('--smoke-test')

app.whenReady().then(async () => {
  const secretFile = path.join(app.getPath('userData'), 'gemini-key.dat')
  const allowed = event => event.senderFrame?.url === 'rag://localhost/'
  ipcMain.handle('gemini-key', async (event, operation, value) => {
    if (!allowed(event)) throw new Error('Acceso no permitido')
    if (!await safeStorage.isAsyncEncryptionAvailable()) throw new Error('El almacenamiento protegido no está disponible.')
    if (operation === 'read') {
      try { return (await safeStorage.decryptStringAsync(await fs.readFile(secretFile))).result }
      catch (error) { if (error.code === 'ENOENT') return ''; throw error }
    }
    if (operation === 'remove') { await fs.rm(secretFile, { force: true }); return }
    if (operation !== 'write' || typeof value !== 'string' || value.length < 10 || value.length > 500 || /\s/.test(value)) throw new Error('Clave inválida')
    const encrypted = await safeStorage.encryptStringAsync(value)
    const temporary = `${secretFile}.tmp`
    await fs.writeFile(temporary, encrypted)
    await fs.rename(temporary, secretFile)
  })
  const root = path.resolve(__dirname, '../dist')
  protocol.handle('rag', async request => {
    const url = new URL(request.url)
    if (url.hostname !== 'localhost' || !['GET', 'HEAD'].includes(request.method)) return new Response('No permitido', { status: 403 })
    let pathname
    try { pathname = decodeURIComponent(url.pathname) } catch { return new Response('Ruta inválida', { status: 400 }) }
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname))
    if (!file.startsWith(root + path.sep)) return new Response('No permitido', { status: 403 })
    try {
      const response = await net.fetch(pathToFileURL(file).toString())
      const headers = new Headers(response.headers)
      headers.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://generativelanguage.googleapis.com; object-src 'none'; base-uri 'none'; frame-src 'none'")
      headers.set('X-Content-Type-Options', 'nosniff')
      return new Response(response.body, { status: response.status, headers })
    } catch { return new Response('Archivo no encontrado', { status: 404 }) }
  })
  const window = new BrowserWindow({ show: !smokeTest, width: 1280, height: 850, minWidth: 800, minHeight: 600, title: 'Rancho Grande', backgroundColor: '#f1f5f2', webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true } })
  window.setMenuBarVisibility(false)
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event, url) => { if (!url.startsWith('rag://localhost/')) event.preventDefault() })
  session.defaultSession.on('will-download', (_event, item) => { item.setSaveDialogOptions({ title: 'Guardar archivo de Rancho Grande', defaultPath: item.getFilename() }) })
  await window.loadURL('rag://localhost/')
  if (smokeTest) { process.stdout.write('Aplicación cargada.\n'); app.quit() }
}).catch(error => { dialog.showErrorBox('No se pudo abrir Rancho Grande', error.message); app.quit() })
app.on('window-all-closed', () => app.quit())

import { Capacitor } from '@capacitor/core'

// En Android se ofrece el archivo mediante el selector nativo; en web se descarga.
export async function deliverFile(blob, filename) {
  if (!/^[a-zA-Z0-9_.-]+$/.test(filename)) throw new Error('Nombre de archivo inválido.')
  if (Capacitor.isNativePlatform()) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')])
    const bytes = new Uint8Array(await blob.arrayBuffer()); let binary = ''
    for (let index = 0; index < bytes.length; index += 16384) binary += String.fromCharCode(...bytes.subarray(index, index + 16384))
    const result = await Filesystem.writeFile({ path: `exports/${filename}`, data: btoa(binary), directory: Directory.Cache, recursive: true })
    await Share.share({ title: filename, files: [result.uri], dialogTitle: 'Guardar o compartir archivo' })
    return
  }
  const url = URL.createObjectURL(blob), link = document.createElement('a')
  link.href = url; link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}

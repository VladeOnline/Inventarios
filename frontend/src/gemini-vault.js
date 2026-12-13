import { Capacitor, registerPlugin } from '@capacitor/core'

const androidVault = registerPlugin('GeminiVault')
export function geminiVault() {
  if (Capacitor.getPlatform() === 'android') return {
    read: async () => (await androidVault.read()).value,
    write: value => androidVault.write({ value }),
    remove: () => androidVault.remove(),
  }
  return window.ragGeminiVault || null
}

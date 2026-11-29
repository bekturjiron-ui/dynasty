// Браузерное окружение, которого нет в Node: база, localStorage и FileReader для бэкапа.
import 'fake-indexeddb/auto'

const store = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  },
})

class NodeFileReader {
  result: string | null = null
  onload: (() => void) | null = null
  onerror: ((e: unknown) => void) | null = null
  readAsDataURL(blob: Blob) {
    blob.arrayBuffer().then((buf) => {
      this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(buf).toString('base64')}`
      this.onload?.()
    }, (e) => this.onerror?.(e))
  }
}
Object.defineProperty(globalThis, 'FileReader', { configurable: true, value: NodeFileReader })

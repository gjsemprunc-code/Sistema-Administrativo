// IndexedDB mínimo: la base del navegador donde se guardan las ventas sin conexión y la copia del catálogo.
// Cada escritura se da por hecha solo cuando la transacción termina (queda en disco), no antes.
const NAME = 'cajaclara', VERSION = 1
let opening: Promise<IDBDatabase> | null = null

export function idb(): Promise<IDBDatabase> {
  if (!opening) {
    opening = new Promise<IDBDatabase>((res, rej) => {
      if (!('indexedDB' in globalThis)) return rej(new Error('Este navegador no tiene IndexedDB'))
      const r = indexedDB.open(NAME, VERSION)
      r.onupgradeneeded = () => {
        const d = r.result
        if (!d.objectStoreNames.contains('ventas')) d.createObjectStore('ventas', { keyPath: 'client_ref' }).createIndex('uid', 'uid')
        if (!d.objectStoreNames.contains('cache')) d.createObjectStore('cache')
      }
      r.onsuccess = () => { const d = r.result; d.onversionchange = () => { d.close(); opening = null }; res(d) }
      r.onerror = () => rej(r.error || new Error('No se pudo abrir IndexedDB'))
      r.onblocked = () => rej(new Error('IndexedDB bloqueado por otra pestaña'))
    })
    opening.catch(() => { opening = null })
  }
  return opening
}

function run<T>(store: 'ventas' | 'cache', mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | void): Promise<T> {
  return idb().then((d) => new Promise<T>((res, rej) => {
    const t = d.transaction(store, mode, { durability: 'strict' } as IDBTransactionOptions)
    const rq = fn(t.objectStore(store)); let out: T
    if (rq) rq.onsuccess = () => { out = rq.result as T }
    t.oncomplete = () => res(out)
    t.onerror = () => rej(t.error || new Error('Error de IndexedDB'))
    t.onabort = () => rej(t.error || new Error('Escritura cancelada (¿almacenamiento lleno?)'))
  }))
}

export const idbPut = (store: 'ventas' | 'cache', value: unknown, key?: string) => run<void>(store, 'readwrite', (s) => s.put(value, key))
export const idbGet = <T>(store: 'ventas' | 'cache', key: string) => run<T | undefined>(store, 'readonly', (s) => s.get(key))
export const idbDel = (store: 'ventas' | 'cache', key: string) => run<void>(store, 'readwrite', (s) => s.delete(key))
export const idbSalesOf = <T>(uid: string) => run<T[]>('ventas', 'readonly', (s) => s.index('uid').getAll(uid))
export const idbCacheKeys = () => run<string[]>('cache', 'readonly', (s) => s.getAllKeys() as IDBRequest)

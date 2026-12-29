export const STORES = {
  pilots: 'id',
  // 가져온 저장이 다른 조종사의 같은 ID를 덮지 않도록 조종사 ID를 키에 포함한다.
  contracts: ['pilotId', 'id'],
  hangars: ['pilotId', 'id'],
  airframes: ['pilotId', 'id'],
  receipts: 'key',
  trades: ['pilotId', 'requestId'],
  sessions: 'pilotId',
  /** 조종사별 비행 재개 지점('flight')과 시제품 원문('legacy') */
  snapshots: ['pilotId', 'kind'],
} as const

export type StoreName = keyof typeof STORES
export type Stores = (name: StoreName) => IDBObjectStore

export const request = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  r.onsuccess = () => resolve(r.result)
  r.onerror = () => reject(r.error)
})

export async function openDb(factory: IDBFactory = indexedDB): Promise<IDBDatabase> {
  const open = factory.open('waypoint', 1)
  open.onupgradeneeded = () => {
    for (const [name, keyPath] of Object.entries(STORES)) {
      open.result.createObjectStore(name, { keyPath: typeof keyPath === 'string' ? keyPath : [...keyPath] })
    }
  }
  const db = await request(open)
  // 새 버전의 앱이 다른 창에서 저장 형식을 올릴 때 이 창이 막지 않게 한다.
  db.onversionchange = () => db.close()
  return db
}

/** 모든 저장소를 한 트랜잭션으로 묶는다. 도중에 예외가 나면 전부 취소하고, 기록이 확정된 뒤에만 완료한다. */
export function transact<T>(db: IDBDatabase, mode: IDBTransactionMode, body: (stores: Stores) => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(Object.keys(STORES), mode, { durability: 'strict' })
    let value: T
    tx.oncomplete = () => resolve(value)
    tx.onabort = () => reject(tx.error ?? new Error('저장이 취소되었습니다.'))
    body(name => tx.objectStore(name)).then(
      v => { value = v },
      e => {
        reject(e)
        try { tx.abort() } catch { /* 이미 취소된 트랜잭션 */ }
      },
    )
  })
}

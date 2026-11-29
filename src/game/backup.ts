import { allTables, db, TABLE_KEYS, TABLE_NAMES, type ContractResult, type MissionResult, type Settings } from '../db'
import { DEFAULT_SETTINGS } from '../defaults'
import { dayKey } from '../lib/dates'
import { VAULT_KINDS, VAULT_PLATFORMS } from './vault'

/** 2 — курс по таргетингу. Бэкапы старого курса несовместимы: другие уроки, недели и настройки. */
const BACKUP_VERSION = 2

export const blobToDataUrl = (b: Blob) =>
  new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(b) })

/** Полное состояние игры в JSON (фото контрактов — внутри как data URL). */
export async function exportState(): Promise<Blob> {
  const data: Record<string, unknown> = { app: 'dynasty', version: BACKUP_VERSION, exportedAt: new Date().toISOString() }
  for (const t of TABLE_NAMES) data[t] = await db.table(t).toArray()
  const withPhotos = <T extends { photo?: Blob }>(rows: T[]) => Promise.all(rows.map(async (r) => ({ ...r, photo: r.photo ? await blobToDataUrl(r.photo) : undefined })))
  data.contracts = await withPhotos(data.contracts as ContractResult[])
  data.missionResults = await withPhotos(data.missionResults as MissionResult[])
  // PIN наставника в файл не кладём: бэкап читает и ученик
  data.settings = (data.settings as Settings[]).map(({ mentorPin: _pin, ...s }) => s)
  return new Blob([JSON.stringify(data)], { type: 'application/json' })
}

export function downloadBlob(blob: Blob, name = `dynasty-backup-${dayKey()}.json`) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

/** Встроенный файл без параметров типа: так его пишет exportState (у файла с телефона тип бывает пустым — тогда octet-stream). */
const PHOTO_DATA_URL = /^data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]*$/i

function isReviewState(x: unknown) {
  const r = x as { stats?: unknown; today?: Record<string, unknown> } | null
  if (!r || typeof r !== 'object' || !r.stats || typeof r.stats !== 'object') return false
  const counts = Object.values(r.stats as Record<string, { miss?: unknown; ok?: unknown } | null>)
  if (!counts.every((c) => !!c && typeof c.miss === 'number' && typeof c.ok === 'number')) return false
  const t = r.today
  return t === undefined || (!!t && typeof t.day === 'string' && typeof t.lessonId === 'string' && typeof t.misses === 'number')
}

function isInspections(x: unknown) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false
  return Object.values(x as Record<string, { last?: unknown; step?: unknown } | null>).every((i) => !!i && typeof i.last === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(i.last) && typeof i.step === 'number')
}

function isVault(x: unknown) {
  return Array.isArray(x) && x.every((v: Record<string, unknown> | null) => !!v && typeof v.id === 'string' && typeof v.text === 'string' && typeof v.at === 'string'
    && Object.hasOwn(VAULT_KINDS, String(v.kind)) && (v.platform === undefined || Object.hasOwn(VAULT_PLATFORMS, String(v.platform))))
}

function isExamState(x: unknown) {
  if (!x || typeof x !== 'object') return false
  const e = x as Record<string, unknown>
  const opt = (v: unknown, type: string) => v === undefined || typeof v === type
  if (typeof e.attempts !== 'number' || !opt(e.lastDay, 'string') || !opt(e.bestPct, 'number') || !opt(e.passedAt, 'string') || !opt(e.certName, 'string')) return false
  if (e.run === undefined) return true
  const r = e.run as { ids?: unknown; answers?: unknown } | null
  return !!r && Array.isArray(r.ids) && Array.isArray(r.answers)
}

/** Проверка файла ДО очистки базы: версия, что таблицы — массивы объектов с ключом, и что игрок выглядит как игрок. */
function validateBackup(data: Record<string, unknown>) {
  if (data.version !== BACKUP_VERSION) throw new Error('Этот бэкап сделан для прошлого курса и сюда не подходит')
  for (const t of TABLE_NAMES) {
    const rows = data[t]
    if (rows === undefined) continue
    if (!Array.isArray(rows)) throw new Error('Файл повреждён: таблица «' + t + '» не список')
    for (const r of rows) if (!r || typeof r !== 'object' || (r as Record<string, unknown>)[TABLE_KEYS[t]] === undefined) throw new Error('Файл повреждён: в таблице «' + t + '» строка без ключа')
  }
  // Фото — только встроенные картинки. Ссылка на сайт означала бы сетевой запрос при импорте и чужой тип файла в кейсе
  for (const t of ['contracts', 'missionResults'] as const) {
    for (const r of (data[t] ?? []) as Record<string, unknown>[]) {
      if (r.photo !== undefined && r.photo !== null && (typeof r.photo !== 'string' || !PHOTO_DATA_URL.test(r.photo))) throw new Error('Файл повреждён: фото в таблице «' + t + '» не картинка')
    }
  }
  for (const s of (data.settings ?? []) as Record<string, unknown>[]) {
    if (s.exam !== undefined && !isExamState(s.exam)) throw new Error('Файл повреждён: результат экзамена не читается')
    if (s.inspections !== undefined && !isInspections(s.inspections)) throw new Error('Файл повреждён: смотры Империи не читаются')
    if (s.vault !== undefined && !isVault(s.vault)) throw new Error('Файл повреждён: склад заготовок не читается')
    if (s.review !== undefined && !isReviewState(s.review)) throw new Error('Файл повреждён: разбор утра не читается')
  }
  const players = (data.player ?? []) as Record<string, unknown>[]
  if (players.length > 1) throw new Error('Файл повреждён: игроков больше одного')
  for (const p of players) {
    if (p.id !== 'me' || typeof p.houseName !== 'string' || typeof p.rank !== 'number' || typeof p.capital !== 'number' || typeof p.xp !== 'number' || typeof p.startedAt !== 'string') throw new Error('Файл повреждён: данные игрока не читаются')
  }
}

/** Заменяет всё состояние содержимым бэкапа. */
export async function importState(file: File) {
  const data = JSON.parse(await file.text())
  if (data?.app !== 'dynasty') throw new Error('Это не бэкап «Династии»')
  validateBackup(data)
  const contracts: ContractResult[] = await Promise.all(
    (data.contracts ?? []).map(async (c: ContractResult & { photo?: string }) => ({
      ...c,
      photo: c.photo ? await (await fetch(c.photo)).blob() : undefined,
    })),
  )
  const missionResults: MissionResult[] = await Promise.all(
    (data.missionResults ?? []).map(async (m: MissionResult & { photo?: string }) => ({ ...m, photo: m.photo ? await (await fetch(m.photo)).blob() : undefined })),
  )
  await db.transaction('rw', allTables(), async () => {
    // PIN этого устройства переживает импорт; PIN из старых бэкапов, где он ещё был, не подменяет текущий
    const pin = (await db.settings.get('main'))?.mentorPin ?? DEFAULT_SETTINGS.mentorPin
    const settings = ((data.settings ?? []) as Settings[]).map((s) => ({ ...DEFAULT_SETTINGS, ...s, mentorPin: pin }))
    const rows: Record<string, unknown[]> = { contracts, missionResults, settings }
    for (const t of TABLE_NAMES) {
      await db.table(t).clear()
      await db.table(t).bulkPut(rows[t] ?? data[t] ?? [])
    }
  })
}

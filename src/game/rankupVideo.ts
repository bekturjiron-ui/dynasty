// Видео церемонии нового титула: public/art/rankup/rank-N.mp4 (эффекты на чёрном фоне, накладываются как свет).
// Ролик заранее кладётся в Cache API, а в церемонию отдаётся как blob-URL: так он стартует сразу,
// работает без сети и не упирается в Range-запросы Safari.

const CACHE = 'dynasty-rankup'
const BASE = import.meta.env.BASE_URL
export const rankVideoUrl = (n: number) => `${BASE}art/rankup/rank-${Math.min(7, Math.max(1, Math.round(n)))}.mp4`

/** Секунда главной вспышки в каждом ролике (замерено по яркости кадров). Эмблема в церемонии появляется на EMBLEM_AT. */
export const VIDEO_IMPACT: Record<number, number> = { 1: 1.13, 2: 0.96, 3: 1.04, 4: 1.21, 5: 1.0, 6: 0.83, 7: 1.58 }
export const EMBLEM_AT = 1.05

/**
 * Сдвиг ролика относительно начала церемонии, чтобы вспышка совпала с эмблемой:
 * skip — сколько секунд ролика пропустить, delay — через сколько секунд его запустить.
 */
export function videoSync(rank: number): { skip: number; delay: number } {
  const d = (VIDEO_IMPACT[rank] ?? EMBLEM_AT) - EMBLEM_AT
  return d >= 0 ? { skip: d, delay: 0 } : { skip: 0, delay: -d }
}

const hasCache = () => typeof caches !== 'undefined'

/** Тихо положить ролик титула в кэш (например, следующего титула, пока игрок к нему идёт). */
export async function prefetchRankVideo(n: number): Promise<void> {
  if (!hasCache()) return
  try {
    const url = rankVideoUrl(n)
    const c = await caches.open(CACHE)
    if (!(await c.match(url))) await c.add(url)
  } catch { /* без сети — не страшно, церемония покажет обычную анимацию */ }
}

/** blob-URL ролика или null, если его не удалось получить за timeoutMs. Вызывающий освобождает URL. */
export async function loadRankVideo(n: number, timeoutMs = 1500): Promise<string | null> {
  const url = rankVideoUrl(n)
  const get = async () => {
    let res = hasCache() ? await caches.open(CACHE).then((c) => c.match(url)).catch(() => undefined) : undefined
    if (!res) {
      res = await fetch(url)
      if (!res.ok) return null
      if (hasCache()) caches.open(CACHE).then((c) => c.put(url, res!.clone())).catch(() => {})
    }
    return URL.createObjectURL(await res.blob())
  }
  let late = false
  const timeout = new Promise<null>((r) => setTimeout(() => { late = true; r(null) }, timeoutMs))
  // если ролик пришёл после таймаута, его URL уже никому не нужен
  const got = get().then((u) => { if (late && u) URL.revokeObjectURL(u); return u }, () => null)
  return Promise.race([got, timeout])
}

const SOUND_KEY = 'dynasty-ceremony-sound'
export const ceremonySoundOn = () => localStorage.getItem(SOUND_KEY) !== 'off'
export const setCeremonySound = (on: boolean) => localStorage.setItem(SOUND_KEY, on ? 'on' : 'off')

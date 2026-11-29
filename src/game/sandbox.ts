// Песочница кампании: 7 дней без денег. Чистые функции; случайность задаётся seed, поэтому день воспроизводится.
import type { Scenario } from '../content/schema'
import type { ProjectBrief } from '../db'
import { briefEconomy, type CampaignNumbers } from './diagnose'

export const SANDBOX_DAYS = 7
/** Сколько проектов показано на экране и сколько раз в день набор можно сменить. */
export const SHELF_SIZE = 3
export const REFRESH_LIMIT = 3
/** XP дают только первые столько пройденных проектов: иначе полсотни сценариев превращаются в бесконечный фарм. */
export const SANDBOX_XP_LIMIT = 10

export type Setup = { audience: string; creative: string; offer: string; budget: number }
export type Day = CampaignNumbers & { setup: Setup; learning: boolean }
export type Run = { scenario: string; seed: number; days: Day[] }

export const scenarioBrief = (s: Scenario): ProjectBrief => ({
  name: s.title, niche: '', avgCheck: s.avgCheck, marginPct: s.marginPct, clickToLeadPct: 5, leadToSalePct: s.leadToSalePct, targetCacPct: s.targetCacPct,
})

/** mulberry32: маленький генератор с повторяемой последовательностью. */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Набор проектов на экране: какие показаны и сколько обновлений потрачено за день `day`. */
export type Shelf = { day: string; used: number; ids: string[] }

/** Разбирает сохранённый набор (из хранилища может прийти что угодно). Новый день обнуляет счётчик, набор остаётся. */
export function readShelf(raw: unknown, all: string[], today: string): Shelf {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Shelf>
  const size = Math.min(SHELF_SIZE, all.length)
  const saved = Array.isArray(r.ids) ? [...new Set(r.ids)].filter((id) => all.includes(id)) : []
  const ids = saved.length === size ? saved : all.slice(0, size)
  const used = r.day === today && typeof r.used === 'number' && r.used > 0 ? Math.min(REFRESH_LIMIT, Math.floor(r.used)) : 0
  return { day: today, used, ids }
}

/** Новый набор: сначала непройденные, которых сейчас нет на экране, затем пройденные, и только потом нынешние. */
export function refreshShelf(shelf: Shelf, all: string[], done: string[], seed: number): Shelf {
  if (shelf.used >= REFRESH_LIMIT) return shelf
  const rnd = rng(seed)
  const order = all
    .map((id) => ({ id, group: shelf.ids.includes(id) ? 2 : done.includes(id) ? 1 : 0, r: rnd() }))
    .sort((a, b) => a.group - b.group || a.r - b.r)
  return { day: shelf.day, used: shelf.used + 1, ids: order.slice(0, SHELF_SIZE).map((x) => x.id) }
}

const pick = <T extends { id: string }>(list: T[], id: string) => list.find((x) => x.id === id) ?? list[0]

/** Обучение начинается заново: сменили аудиторию, креатив, оффер или бюджет скачком больше чем на 20%. */
export const resetsLearning = (prev: Setup, next: Setup) =>
  prev.audience !== next.audience || prev.creative !== next.creative || prev.offer !== next.offer || Math.abs(next.budget - prev.budget) > prev.budget * 0.2 + 1e-9

/** Сколько последних дней прошло без сброса обучения (для настроек next). */
export function stableDays(days: Day[], next: Setup): number {
  let n = 0
  let after = next
  for (let i = days.length - 1; i >= 0 && !resetsLearning(days[i].setup, after); i--) { n++; after = days[i].setup }
  return n
}

export function simulateDay(s: Scenario, run: Run, setup: Setup): Day {
  const a = pick(s.audiences, setup.audience)
  const c = pick(s.creatives, setup.creative)
  const o = pick(s.offers, setup.offer)
  // шум зависит только от seed и номера дня: при тех же настройках цифры повторяются
  const rnd = rng(run.seed + run.days.length * 7919)
  const noise = (spread: number) => 1 - spread + rnd() * spread * 2
  const whole = (x: number) => Math.floor(x) + (rnd() < x % 1 ? 1 : 0)

  const age = stableDays(run.days, setup)
  const learn = age === 0 ? { cpm: 1.25, cr: 0.75 } : age === 1 ? { cpm: 1.1, cr: 0.9 } : { cpm: 1, cr: 1 }
  // чем больше бюджет, тем дороже каждый следующий показ
  const pressure = 1 + Math.max(0, setup.budget / s.budgets[1] - 1) * 0.25
  const cpm = a.cpm * learn.cpm * pressure * noise(0.1)
  const impressions = Math.round((setup.budget / cpm) * 1000)

  // выгорание: показы того же креатива той же аудитории копятся
  const shown = run.days.filter((d) => d.setup.audience === a.id && d.setup.creative === c.id).reduce((n, d) => n + d.impressions, 0) + impressions
  const frequency = Math.max(1.05, 1 + shown / a.size)
  const tired = 1 / (1 + Math.max(0, frequency - 2) * 0.2)
  const reach = Math.min(impressions, Math.round(impressions / frequency))

  const clicks = Math.min(impressions, whole(impressions * c.ctr * a.ctrK * tired * noise(0.15)))
  const leads = Math.min(clicks, whole(clicks * o.cr * a.crK * c.crK * learn.cr * noise(0.25)))
  const sales = Math.min(leads, whole(leads * (s.leadToSalePct / 100) * o.saleK * noise(0.35)))
  return { setup, learning: age < 2, spend: setup.budget, impressions, reach, clicks, leads, sales, revenue: sales * s.avgCheck }
}

export const playDay = (s: Scenario, run: Run, setup: Setup): Run =>
  run.days.length >= SANDBOX_DAYS ? run : { ...run, days: [...run.days, simulateDay(s, run, setup)] }

/** Сумма дней. Охват складываем только внутри одной связки — этого хватает для частоты в докладе. */
export function totals(days: Day[]): CampaignNumbers {
  return days.reduce(
    (t, d) => ({ spend: t.spend + d.spend, impressions: t.impressions + d.impressions, reach: t.reach + d.reach, clicks: t.clicks + d.clicks, leads: t.leads + d.leads, sales: t.sales + d.sales, revenue: t.revenue + d.revenue }),
    { spend: 0, impressions: 0, reach: 0, clicks: 0, leads: 0, sales: 0, revenue: 0 },
  )
}

/** Дни нынешней связки (без смены аудитории, креатива и оффера): по ним советник судит о том, что крутится сейчас. */
export function currentStretch(days: Day[]): Day[] {
  const last = days.at(-1)
  if (!last) return []
  let i = days.length - 1
  while (i > 0 && days[i - 1].setup.audience === last.setup.audience && days[i - 1].setup.creative === last.setup.creative && days[i - 1].setup.offer === last.setup.offer) i--
  return days.slice(i)
}

export type Summary = { t: CampaignNumbers; cac?: number; profit: number; resets: number; lines: string[] }

export function summarize(s: Scenario, run: Run): Summary {
  const t = totals(run.days)
  const e = briefEconomy(scenarioBrief(s))
  const cac = t.sales > 0 ? t.spend / t.sales : undefined
  const profit = Math.round(t.sales * e.profit - t.spend)
  let resets = 0
  let early = 0
  run.days.forEach((d, i) => {
    if (i === 0 || !resetsLearning(run.days[i - 1].setup, d.setup)) return
    resets++
    if (stableDays(run.days.slice(0, i), run.days[i - 1].setup) < 1) early++
  })
  const money = (v: number) => `${Math.round(v).toLocaleString('ru-RU')} ₸`
  const lines = [
    cac === undefined
      ? `Продаж не было: ${money(t.spend)} ушли без отдачи.`
      : cac <= e.targetCac
        ? `Клиент стоил ${money(cac)} при цели ${money(e.targetCac)}. Такую связку можно растить.`
        : cac <= e.maxCac
          ? `Клиент стоил ${money(cac)}: дешевле потолка ${money(e.maxCac)}, но дороже цели ${money(e.targetCac)}.`
          : `Клиент стоил ${money(cac)} при потолке ${money(e.maxCac)}: каждая продажа забирала ${money(cac - e.maxCac)} из кармана клиента.`,
    early > 0
      ? `Настройки менялись раньше, чем кампания проработала хотя бы два дня подряд: ${early} раз. Такие дни обходятся дороже, а вывод по ним сделать нельзя.`
      : resets > 0
        ? 'Каждой связке ты давал время до следующей правки. Так по цифрам видно, что именно сработало.'
        : 'За неделю настройки не менялись. Если цена клиента была выше цели, одна проверка другой связки показала бы, где запас.',
  ]
  return { t, cac, profit, resets, lines }
}

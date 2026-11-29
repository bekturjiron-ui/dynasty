// Диагностика кампании и песочница.
import { describe, expect, it } from 'vitest'
import { content } from '../src/content'
import { DEFAULT_SETTINGS } from '../src/defaults'
import { briefEconomy, diagnose, metrics, type CampaignNumbers } from '../src/game/diagnose'
import { currentStretch, playDay, readShelf, refreshShelf, REFRESH_LIMIT, resetsLearning, SANDBOX_DAYS, SHELF_SIZE, stableDays, summarize, totals, type Run, type Setup } from '../src/game/sandbox'

// чек 15 000, маржа 50% → прибыль 7 500; цель CAC 3 750; из заявок покупают 25% → потолок CPL 1 875
const brief = DEFAULT_SETTINGS.project
const healthy: CampaignNumbers = { spend: 30000, impressions: 40000, reach: 20000, clicks: 600, leads: 30, sales: 10, revenue: 150000 }
const title = (patch: Partial<CampaignNumbers>) => diagnose({ ...healthy, ...patch }, brief).title

describe('диагностика кампании', () => {
  it('считает потолки из брифа', () => {
    expect(briefEconomy(brief)).toMatchObject({ profit: 7500, maxCac: 7500, targetCac: 3750, maxCpl: 1875, targetCpl: 937.5 })
  })

  it('не делит на ноль', () => {
    const m = metrics({ spend: 0, impressions: 0, reach: 0, clicks: 0, leads: 0, sales: 0, revenue: 0 })
    expect(Object.values(m).every((v) => v === undefined)).toBe(true)
  })

  it('называет узкое место по порядку воронки', () => {
    expect(title({ impressions: 900 })).toBe('Данных пока мало')
    expect(title({ reach: 8000 })).toBe('Креатив выгорает')
    expect(title({ clicks: 200 })).toBe('Реклама не цепляет')
    expect(title({ leads: 6, sales: 2 })).toBe('Люди кликают, но не оставляют заявку')
    expect(title({ sales: 2 })).toBe('Заявки есть, продаж мало')
    expect(title({ spend: 90000 })).toBe('Клиент дороже прибыли')
    expect(title({ spend: 60000, sales: 0, leads: 14, clicks: 600, impressions: 40000 })).toBe('Заявки есть, продаж мало')
    expect(title({})).toBe('Можно растить')
    expect(title({ spend: 50000 })).toBe('Кампания в рабочем коридоре')
  })
})

describe('песочница', () => {
  const s = content.sandbox[0]
  const setup: Setup = { audience: s.audiences[0].id, creative: s.creatives[0].id, offer: s.offers[0].id, budget: s.budgets[1] }
  const week = (seed: number, change: (day: number) => Setup = () => setup) => {
    let run: Run = { scenario: s.id, seed, days: [] }
    for (let i = 0; i < SANDBOX_DAYS; i++) run = playDay(s, run, change(i))
    return run
  }

  it('повторяет цифры при том же зерне и меняет при другом', () => {
    expect(week(5)).toEqual(week(5))
    expect(totals(week(5).days)).not.toEqual(totals(week(6).days))
  })

  it('не играет дольше недели', () => {
    const done = week(1)
    expect(playDay(s, done, setup)).toBe(done)
  })

  it('держит воронку в порядке во всех сценариях', () => {
    for (const sc of content.sandbox) {
      let run: Run = { scenario: sc.id, seed: 3, days: [] }
      for (let i = 0; i < SANDBOX_DAYS; i++) run = playDay(sc, run, { audience: sc.audiences[i % sc.audiences.length].id, creative: sc.creatives[0].id, offer: sc.offers[0].id, budget: sc.budgets[0] })
      for (const d of run.days) {
        expect(d.reach).toBeLessThanOrEqual(d.impressions)
        expect(d.clicks).toBeLessThanOrEqual(d.impressions)
        expect(d.leads).toBeLessThanOrEqual(d.clicks)
        expect(d.sales).toBeLessThanOrEqual(d.leads)
        expect(d.revenue).toBe(d.sales * sc.avgCheck)
      }
    }
  })

  it('сбрасывает обучение при смене связки и скачке бюджета', () => {
    expect(resetsLearning(setup, { ...setup, budget: setup.budget * 1.2 })).toBe(false)
    expect(resetsLearning(setup, { ...setup, budget: setup.budget * 1.25 })).toBe(true)
    expect(resetsLearning(setup, { ...setup, audience: s.audiences[1].id })).toBe(true)
    const run = week(1, (i) => (i < 4 ? setup : { ...setup, audience: s.audiences[1].id }))
    expect(stableDays(run.days.slice(0, 4), setup)).toBe(4)
    expect(currentStretch(run.days)).toHaveLength(3)
    expect(summarize(s, run).resets).toBe(1)
  })

  it('разбирает набор проектов и ограничивает обновления', () => {
    const all = content.sandbox.map((x) => x.id)
    let shelf = readShelf('мусор', all, '2026-11-29')
    expect(shelf.ids).toHaveLength(SHELF_SIZE)
    for (let i = 0; i < REFRESH_LIMIT; i++) {
      const before = shelf.ids
      shelf = refreshShelf(shelf, all, [], i + 1)
      expect(shelf.ids.some((id) => before.includes(id))).toBe(false)
    }
    expect(refreshShelf(shelf, all, [], 99)).toBe(shelf)
    expect(readShelf(shelf, all, '2026-11-30').used).toBe(0)
  })
})

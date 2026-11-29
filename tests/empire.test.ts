// Смотр построек и Склад заготовок — на настоящей базе (fake-indexeddb).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { content } from '../src/content'
import { db } from '../src/db'
import { exportState, importState } from '../src/game/backup'
import { completeLesson, foundHouse, inspectBuilding, INSPECTION_XP } from '../src/game/engine'
import { buildingLessons, dueBuildings, INTERVALS, nextInspection, pickInspection } from '../src/game/inspection'
import { removeFromVault, saveToVault } from '../src/game/vault'

const building = (id: string) => content.empire.buildings.find((b) => b.id === id)!
const lessonsOf = (key: number) => content.weeks.find((w) => w.key === key)!.lessonIds
const me = async () => (await db.player.get('me'))!
const settings = async () => (await db.settings.get('main'))!
const progress = async () => new Map((await db.progress.toArray()).map((p) => [p.lessonId, p]))
const at = (day: string) => vi.setSystemTime(new Date(`${day}T10:00:00+05:00`))

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  at('2026-11-29')
  await db.transaction('rw', db.tables, async () => { for (const t of db.tables) await t.clear() })
  localStorage.clear()
  await foundHouse(content, 'Тест')
})
afterEach(() => { vi.useRealTimers() })

describe('смотр построек', () => {
  it('чистые смотры раздвигают интервал, промах возвращает к началу', () => {
    let s = nextInspection(undefined, '2026-11-29', 0)
    expect(s.step).toBe(0)
    for (let i = 0; i < 6; i++) s = nextInspection(s, '2026-11-29', 0)
    expect(s.step).toBe(INTERVALS.length - 1)
    expect(nextInspection(s, '2026-11-29', 1).step).toBe(0)
  })

  it('без пройденных уроков своих недель постройка не ждёт смотра', async () => {
    expect(dueBuildings(content, new Set(), await progress(), undefined, '2026-11-29')).toEqual([])
    expect(await inspectBuilding(content, 'lavka', 0)).toEqual({ capital: 0, xp: 0 })
  })

  it('доход выдаётся раз за интервал, двойной тап не удваивает', async () => {
    await completeLesson(content, lessonsOf(201)[0], 0, 1)
    const before = await me()
    const [a, b] = await Promise.all([inspectBuilding(content, 'lavka', 0), inspectBuilding(content, 'lavka', 0)])
    expect([a.capital, b.capital].sort((x, y) => x - y)).toEqual([0, building('lavka').income])
    expect((await me()).capital).toBe(before.capital + building('lavka').income)
    expect((await me()).xp).toBe(before.xp + INSPECTION_XP)
    at('2026-11-30')
    expect((await inspectBuilding(content, 'lavka', 0)).capital).toBe(0)
    expect(await db.activity.get('2026-11-30')).toBeUndefined()
    at('2026-12-01')
    expect((await inspectBuilding(content, 'lavka', 2)).capital).toBe(Math.round(building('lavka').income / 2))
    expect((await settings()).inspections?.lavka).toEqual({ last: '2026-12-01', step: 0 })
    expect(await db.activity.get('2026-12-01')).toBeDefined()
  })

  it('некупленная постройка не даёт смотра', async () => {
    await completeLesson(content, lessonsOf(204)[0], 0, 1)
    expect((await inspectBuilding(content, 'sklad', 0)).capital).toBe(0)
    await db.buildings.put({ id: 'sklad', at: '', paid: 600 })
    expect((await inspectBuilding(content, 'sklad', 0)).capital).toBe(building('sklad').income)
  })

  it('вопрос берётся только из недель постройки и не меняется за день', async () => {
    for (const id of [...lessonsOf(201), ...lessonsOf(204)]) await completeLesson(content, id, 0, 1)
    const p = await progress()
    const own = Object.keys(buildingLessons(building('sklad'), content, p))
    expect(own.every((id) => lessonsOf(204).includes(id))).toBe(true)
    for (let day = 1; day <= 20; day++) {
      const key = `2026-12-${String(day).padStart(2, '0')}`
      const a = pickInspection(building('sklad'), content, p, {}, key)!
      expect(own).toContain(a.lesson.id)
      expect(a.ex.textCheck).toBeUndefined()
      expect(pickInspection(building('sklad'), content, p, {}, key)!.ex).toBe(a.ex)
    }
  })
})

describe('склад заготовок', () => {
  it('дубликат не пишется, свежее — сверху, удаление работает', async () => {
    await saveToVault({ kind: 'ad', source: 't04-l1', text: ' Первый текст ' })
    await saveToVault({ kind: 'ad', source: 't04-l1', text: 'Первый текст' })
    await saveToVault({ kind: 'hook', text: 'Хук' })
    await saveToVault({ kind: 'hook', text: '   ' })
    const items = (await settings()).vault!
    expect(items.map((x) => x.text)).toEqual(['Хук', 'Первый текст'])
    await removeFromVault(items[0].id)
    expect((await settings()).vault).toHaveLength(1)
  })

  it('склад и смотры переживают бэкап, испорченный файл отклоняется до очистки базы', async () => {
    await saveToVault({ kind: 'idea', platform: 'telegram', text: 'Идея' })
    await completeLesson(content, lessonsOf(201)[0], 0, 1)
    await inspectBuilding(content, 'lavka', 0)
    const saved = await settings()
    const text = await (await exportState()).text()
    await db.settings.clear()
    await importState(new File([text], 'b.json'))
    expect((await settings()).vault).toEqual(saved.vault)
    expect((await settings()).inspections).toEqual(saved.inspections)
    const broken = JSON.parse(text)
    broken.settings[0].vault = [{ id: 'x' }]
    await expect(importState(new File([JSON.stringify(broken)], 'b.json'))).rejects.toThrow('склад')
    expect((await settings()).vault).toEqual(saved.vault)
  })
})

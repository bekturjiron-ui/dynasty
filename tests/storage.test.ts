// База, бэкап, рестарт и перенос правок плана на новую версию.
import { beforeEach, describe, expect, it } from 'vitest'
import { content } from '../src/content'
import { db, TABLE_KEYS, TABLE_NAMES } from '../src/db'
import { restartGame } from '../src/game/admin'
import { exportState, importState } from '../src/game/backup'
import { completeContract, completeLesson, foundHouse, savePlan, setMentorPin } from '../src/game/engine'
import { effectiveContent, rebaseWeeks } from '../src/game/plan'

const asFile = (data: unknown) => new File([JSON.stringify(data)], 'backup.json')

beforeEach(async () => {
  await db.transaction('rw', db.tables, async () => { for (const t of db.tables) await t.clear() })
  await foundHouse(content, 'Тест')
})

describe('список таблиц', () => {
  it('совпадает со схемой базы вместе с ключами', async () => {
    await db.open()
    expect([...TABLE_NAMES].sort()).toEqual(db.tables.map((t) => t.name).sort())
    for (const t of db.tables) expect(t.schema.primKey.name, t.name).toBe(TABLE_KEYS[t.name as keyof typeof TABLE_KEYS])
  })
})

describe('бэкап', () => {
  it('восстанавливает прогресс и фото, а PIN не выносит', async () => {
    await setMentorPin('4321')
    await completeLesson(content, 't01-l1', 0, 1)
    await completeContract(content, 201, 'photo', { photo: new Blob(['кадр'], { type: 'image/png' }) })
    const text = await (await exportState()).text()
    expect(text).not.toContain('4321')
    const before = await db.player.get('me')

    await db.progress.clear()
    await db.contracts.clear()
    await setMentorPin('9999')
    await importState(new File([text], 'backup.json'))

    expect(await db.player.get('me')).toEqual(before)
    expect(await db.progress.count()).toBe(1)
    expect(await (await db.contracts.get(201))!.photo!.text()).toBe('кадр')
    expect((await db.settings.get('main'))!.mentorPin).toBe('9999')
  })

  it('отклоняет плохой файл, не тронув базу', async () => {
    await completeLesson(content, 't01-l1', 0, 1)
    const good = JSON.parse(await (await exportState()).text())
    const bad: [string, unknown][] = [
      ['чужое приложение', { ...good, app: 'другое' }],
      ['старая версия', { ...good, version: 1 }],
      ['таблица не список', { ...good, progress: {} }],
      ['строка без ключа', { ...good, progress: [{}] }],
      ['два игрока', { ...good, player: [good.player[0], good.player[0]] }],
      ['фото ссылкой', { ...good, contracts: [{ week: 201, photo: 'https://example.com/a.png' }] }],
      ['битый экзамен', { ...good, settings: [{ id: 'main', exam: { attempts: 'x' } }] }],
      ['битый разбор', { ...good, settings: [{ id: 'main', review: { stats: { a: 1 } } }] }],
    ]
    for (const [name, data] of bad) await expect(importState(asFile(data)), name).rejects.toThrow()
    expect(await db.progress.count()).toBe(1)
  })
})

describe('рестарт', () => {
  it('сбрасывает нажитое, а настройки и план наставника оставляет', async () => {
    await setMentorPin('4321')
    await completeLesson(content, 't01-l1', 0, 1)
    await savePlan(content.weeks, [], content.weeks)
    await db.settings.update('main', { exam: { attempts: 1 }, review: { stats: {} } })
    await restartGame()
    expect(await db.player.get('me')).toMatchObject({ houseName: 'Тест', xp: 0, capital: 0, rank: 1 })
    expect(await db.progress.count()).toBe(0)
    expect(await db.activity.count()).toBe(0)
    expect(await db.plan.count()).toBe(1)
    const s = (await db.settings.get('main'))!
    expect(s.mentorPin).toBe('4321')
    expect(s.exam).toBeUndefined()
    expect(s.review).toBeUndefined()
  })
})

describe('правки плана и новая версия игры', () => {
  const base = content.weeks
  const old = base.filter((w) => !w.bonus)

  it('новая неделя из обновления доходит до того, кто менял план', () => {
    const own = old.map((w) => (w.key === 201 ? { ...w, title: 'Своё название' } : w))
    const merged = rebaseWeeks(base, own, old)
    expect(merged.map((w) => w.key)).toEqual(base.map((w) => w.key))
    expect(merged[0].title).toBe('Своё название')
    expect(merged.at(-1)!.bonus).toBe(true)
  })

  it('удалённая наставником неделя не возвращается', () => {
    const own = old.filter((w) => w.key !== 203)
    expect(rebaseWeeks(base, own, old).some((w) => w.key === 203)).toBe(false)
  })

  it('пропавший из контента урок не ломает план', () => {
    const own = base.map((w) => (w.key === 201 ? { ...w, lessonIds: ['t99-l1', ...w.lessonIds] } : w))
    expect(effectiveContent(content, { weeks: own, baseWeeks: base }).weeks[0].lessonIds).toEqual(base[0].lessonIds)
  })
})

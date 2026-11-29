// Награды, серия, открытие недель, экзамен и разбор утра — на настоящей базе (fake-indexeddb).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { content } from '../src/content'
import { db } from '../src/db'
import {
  answerExam, buyBuilding, completeBoss, completeContract, completeLesson, completeNegotiation, completeReview, completeSandbox, computeStreak,
  CONTRACT_REWARD, foundHouse, lessonLocked, REVIEW_REWARD, saveWeeklyReport, startExam, weekLocked, type State,
} from '../src/game/engine'
import { buildExam, examProgress, scoreBySkill } from '../src/game/exam'
import { rivalCurve } from '../src/game/rival'
import { SANDBOX_XP_LIMIT } from '../src/game/sandbox'
import { scheduledWeeks } from '../src/game/plan'

const me = async () => (await db.player.get('me'))!
const emptyState = (): State => ({ progress: new Map(), bosses: new Map(), contracts: new Map(), missions: new Map(), negotiations: new Map() })
/** Пройдены все уроки, боссы и переговоры перечисленных недель. */
function passed(keys: number[]): State {
  const st = emptyState()
  const at = ''
  for (const w of content.weeks.filter((x) => keys.includes(x.key!))) {
    for (const id of w.lessonIds) st.progress.set(id, { lessonId: id, status: 'done', at, attempts: 1, hintsUsed: 0 })
    if (w.bossId) st.bosses.set(w.bossId, { bossId: w.bossId, week: w.key!, at, attempts: 1, livesLeft: 3 })
    if (w.negotiationId) st.negotiations!.set(w.negotiationId, { id: w.negotiationId, at, end: 'deal', discount: 0, loyalty: 50, saving: 0, runs: 1 })
  }
  return st
}
const core = content.weeks.filter((w) => !w.bonus).map((w) => w.key!)

beforeEach(async () => {
  // подменяем только дату: таймеры нужны базе
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-29T10:00:00+05:00'))
  await db.transaction('rw', db.tables, async () => { for (const t of db.tables) await t.clear() })
  localStorage.clear()
  await foundHouse(content, 'Тест')
})
afterEach(() => { vi.useRealTimers() })

describe('серия со щитом', () => {
  it('один пропуск в неделю закрывает щит, второй рвёт серию', () => {
    // 23–29.11.2026 — понедельник–воскресенье
    expect(computeStreak(['2026-11-23', '2026-11-24', '2026-11-26'], '2026-11-26')).toMatchObject({ streak: 3, shieldUsedThisWeek: true })
    expect(computeStreak(['2026-11-23', '2026-11-26'], '2026-11-26').streak).toBe(1)
    expect(computeStreak([], '2026-11-26').streak).toBe(0)
  })

  it('пока сегодня не сыграно, серия держится', () => {
    expect(computeStreak(['2026-11-24', '2026-11-25'], '2026-11-26')).toMatchObject({ streak: 2, activeToday: false })
  })
})

describe('награды', () => {
  const lesson = content.lessons['t01-l1']

  it('урок с подсказками даёт половину Капитала, чистый повтор — вторую', async () => {
    const half = Math.round(lesson.reward.capital / 2)
    expect(await completeLesson(content, lesson.id, 1, 2)).toEqual({ capital: half, xp: lesson.reward.xp })
    expect(await completeLesson(content, lesson.id, 0, 1)).toEqual({ capital: lesson.reward.capital - half, xp: 0 })
    expect(await completeLesson(content, lesson.id, 0, 1)).toEqual({ capital: 0, xp: 0 })
    expect(await me()).toMatchObject({ capital: lesson.reward.capital, xp: lesson.reward.xp })
  })

  it('двойной тап не удваивает награду за урок, босса и контракт', async () => {
    const boss = content.bosses['t01-boss']
    await Promise.all([completeLesson(content, lesson.id, 0, 1), completeLesson(content, lesson.id, 0, 1)])
    await Promise.all([completeBoss(content, boss.id, 1, 3), completeBoss(content, boss.id, 1, 3)])
    await Promise.all([completeContract(content, 201, 'checkbox', {}), completeContract(content, 201, 'checkbox', {})])
    expect(await me()).toMatchObject({
      capital: lesson.reward.capital + boss.reward.capital + CONTRACT_REWARD.capital,
      xp: lesson.reward.xp + boss.reward.xp + CONTRACT_REWARD.xp,
    })
  })

  it('неизвестный урок ничего не даёт', async () => {
    expect(await completeLesson(content, 'нет', 0, 1)).toEqual({ capital: 0, xp: 0 })
    expect(await db.activity.count()).toBe(0)
  })

  it('контракт нужной недели повышает титул', async () => {
    await completeContract(content, 202, 'checkbox', {})
    expect((await me()).rank).toBe(2)
  })

  it('переговоры: XP один раз, Репутация только за прирост', async () => {
    const id = 't08-neg'
    const deal = { end: 'deal' as const, discount: 10, loyalty: 60, saving: 1000, xp: true, influence: 5, reputation: 4 }
    const first = await completeNegotiation(content, id, deal)
    expect(first).toMatchObject({ xp: content.negotiations[id].reward.xp, influence: 5, reputation: 4 })
    expect(await completeNegotiation(content, id, deal)).toEqual({ xp: 0, influence: 0, reputation: 0 })
    expect(await completeNegotiation(content, id, { ...deal, reputation: 6 })).toEqual({ xp: 0, influence: 0, reputation: 2 })
    expect((await me()).reputation).toBe(56)
  })

  it('недельный отчёт даёт XP один раз', async () => {
    const report = { week: 1, spend: 1, impressions: 1, reach: 1, clicks: 1, leads: 1, sales: 1, revenue: 1 }
    await saveWeeklyReport(content, report)
    await saveWeeklyReport(content, { ...report, spend: 2 })
    expect((await me()).xp).toBe(40)
    expect((await db.reports.get(1))!.spend).toBe(2)
  })

  it('песочница платит только за первые проекты и хранит лучшую цену', async () => {
    const list = content.sandbox.slice(0, SANDBOX_XP_LIMIT + 1)
    for (const s of list) await completeSandbox(content, s.id, 5000)
    await completeSandbox(content, list[0].id, 3000)
    await completeSandbox(content, list[0].id, 9000)
    expect((await me()).xp).toBe(list.slice(0, SANDBOX_XP_LIMIT).reduce((n, s) => n + s.reward.xp, 0))
    expect((await db.settings.get('main'))!.sandbox![list[0].id].cac).toBe(3000)
  })

  it('постройку не купить без титула и Капитала', async () => {
    const b = content.empire.buildings.filter((x) => x.cost > 0).sort((a, z) => z.minRank - a.minRank)[0]
    expect(await buyBuilding(content, b.id)).toEqual({ ok: false, reason: 'rank' })
    await db.player.update('me', { rank: b.minRank })
    expect(await buyBuilding(content, b.id)).toEqual({ ok: false, reason: 'capital' })
    await db.player.update('me', { capital: b.cost })
    const results = await Promise.all([buyBuilding(content, b.id), buyBuilding(content, b.id)])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect((await me()).capital).toBe(0)
    expect(await db.activity.count()).toBe(0)
  })

  it('разбор утра — раз в день, а старая память телефона переезжает в базу', async () => {
    localStorage.setItem('dynasty-review', JSON.stringify({ 't01-l1': { miss: 2, ok: 0 } }))
    const both = await Promise.all([completeReview(content, 't01-l2', 1), completeReview(content, 't01-l2', 1)])
    expect(both.map((g) => g.xp).sort()).toEqual([0, REVIEW_REWARD.xp])
    expect((await db.settings.get('main'))!.review!.stats).toEqual({ 't01-l1': { miss: 2, ok: 0 }, 't01-l2': { miss: 1, ok: 0 } })
    expect(localStorage.getItem('dynasty-review')).toBeNull()
    vi.setSystemTime(new Date('2026-11-30T10:00:00+05:00'))
    expect((await completeReview(content, 't01-l2', 0)).xp).toBe(REVIEW_REWARD.xp)
    expect(await db.activity.count()).toBe(2)
  })
})

describe('открытие уроков и недель', () => {
  const [w1, w2] = content.weeks

  it('идёт по порядку', () => {
    const st = emptyState()
    expect(lessonLocked(w1.lessonIds[0], content, st)).toBe(false)
    expect(lessonLocked(w1.lessonIds[1], content, st)).toBe(true)
    expect(weekLocked(w2, content, st)).toBe(true)
    expect(weekLocked(w2, content, passed([201]))).toBe(false)
  })

  it('урок, добавленный в пройденную неделю, не закрывает следующие', () => {
    const st = passed([201])
    st.progress.delete(w1.lessonIds.at(-1)!)
    expect(weekLocked(w2, content, st)).toBe(false)
  })
})

describe('бонусная неделя', () => {
  it('не входит в график и не двигает соперника', () => {
    expect(content.weeks.some((w) => w.bonus)).toBe(true)
    expect(scheduledWeeks(content.weeks)).toBe(12)
    expect(rivalCurve(content)).toHaveLength(13)
  })

  it('открывается после основных и не нужна для экзамена', () => {
    const bonus = content.weeks.find((w) => w.bonus)!
    expect(weekLocked(bonus, content, passed(core.slice(0, -1)))).toBe(true)
    expect(weekLocked(bonus, content, passed(core))).toBe(false)
    expect(examProgress(content, passed(core))).toEqual({ done: 12, total: 12, open: true })
    expect(examProgress(content, passed(core.slice(0, -1))).open).toBe(false)
  })
})

describe('итоговый экзамен', () => {
  const size = content.exam.perSkill * 8
  const run = async () => (await db.settings.get('main'))!.exam!
  async function answerAll(right: number) {
    let gained = 0
    for (let i = 0; i < size; i++) gained += (await answerExam(content, i, i < right)).xp
    return gained
  }
  const passing = Math.ceil((content.exam.passPct / 100) * size)

  it('набирает поровну по темам, без повторов и воспроизводимо', () => {
    const ids = buildExam(content.exam, 42)
    expect(new Set(ids).size).toBe(size)
    expect(buildExam(content.exam, 42)).toEqual(ids)
    expect(buildExam(content.exam, 43)).not.toEqual(ids)
    for (const s of scoreBySkill(content.exam, { ids, answers: ids.map(() => true) })) expect(s).toMatchObject({ right: 2, total: 2 })
  })

  it('начатую попытку продолжает, новую даёт только на следующий день', async () => {
    expect(await startExam(content, 1)).toBe(true)
    await answerExam(content, 0, true)
    expect(await startExam(content, 2)).toBe(true)
    expect(await run()).toMatchObject({ attempts: 1, run: { answers: [true] } })
    for (let i = 1; i < size; i++) await answerExam(content, i, false)
    expect(await startExam(content, 3)).toBe(false)
    vi.setSystemTime(new Date('2026-11-30T10:00:00+05:00'))
    expect(await startExam(content, 3)).toBe(true)
    expect((await run()).attempts).toBe(2)
  })

  it('ниже порога награды нет и день в серию не идёт', async () => {
    await startExam(content, 1)
    expect(await answerAll(passing - 1)).toBe(0)
    expect((await run()).passedAt).toBeUndefined()
    expect(await db.activity.count()).toBe(0)
  })

  it('платит только за первую сдачу, даже при двойном тапе', async () => {
    await startExam(content, 1)
    for (let i = 0; i < size; i++) {
      await Promise.all([answerExam(content, i, true), answerExam(content, i, true)])
      // второй тап не должен ответить за следующий вопрос
      expect((await run()).run!.answers).toHaveLength(i + 1)
    }
    await startExam(content, 2, true)
    expect(await answerAll(size)).toBe(0)
    expect(await me()).toMatchObject({ xp: content.exam.reward.xp, capital: content.exam.reward.capital })
    expect((await run()).bestPct).toBe(100)
  })
})

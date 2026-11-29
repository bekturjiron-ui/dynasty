// Игровая логика: серия со щитом, текущая неделя, статусы, награды и повышение ранга.
import { DEFAULT_SETTINGS } from '../defaults'
import { allTables, db, type BossResult, type ContractResult, type MissionResult, type NegotiationResult, type Player, type Progress, type Settings, type WeeklyReport } from '../db'
import { SANDBOX_XP_LIMIT } from './sandbox'
import { addReviewResult, clearLegacyReview, reviewState } from './review'
import { inspectionIncome, isDue, nextInspection } from './inspection'
import { buildExam, canStartExam, runFinished, runPct, validRun } from './exam'
import { addDays, dayKey, daysBetween, weekStart } from '../lib/dates'
import type { Content, Mission, Week } from '../content/schema'
import { emitRankUp } from './events'
import { effectiveContent, rankContracts } from './plan'

export const TOTAL_WEEKS = 12
export const CONTRACT_REWARD = { capital: 500, xp: 200 }

// ---------- Серия дней со щитом ----------
export type StreakInfo = { streak: number; shieldUsedThisWeek: boolean; activeToday: boolean; lastDay?: string; daysAway: number }

/** Серия: сегодня ещё не сыграл — серия не рвётся. Один пропуск в календарную неделю закрывает «щит». */
export function computeStreak(days: string[], today = dayKey()): StreakInfo {
  const set = new Set(days)
  const sorted = [...days].sort()
  const first = sorted[0]
  const lastDay = sorted[sorted.length - 1]
  const activeToday = set.has(today)
  const daysAway = lastDay ? daysBetween(lastDay, today) : 0
  if (!first) return { streak: 0, shieldUsedThisWeek: false, activeToday, daysAway }

  let streak = 0
  let d = activeToday ? today : addDays(today, -1)
  const shields = new Set<string>()
  while (d >= first) {
    if (set.has(d)) { streak++; d = addDays(d, -1); continue }
    const wk = weekStart(d)
    if (!shields.has(wk)) { shields.add(wk); d = addDays(d, -1); continue }
    break
  }
  return { streak, shieldUsedThisWeek: shields.has(weekStart(today)), activeToday, lastDay, daysAway }
}

// ---------- Неделя плана ----------
export function currentWeek(p: Player, today = dayKey(), total = TOTAL_WEEKS): number {
  const w = Math.floor(daysBetween(p.startedAt, today) / 7) + 1 - (p.planOffsetWeeks ?? 0)
  return Math.min(Math.max(w, 1), total)
}

export type State = {
  progress: Map<string, Progress>
  bosses: Map<string, BossResult>
  contracts: Map<number, ContractResult>
  missions: Map<string, MissionResult>
  /** Сыгранные переговоры (id диалога). Нужны, чтобы неделя с диалогом-боссом закрывалась только после него. */
  negotiations?: Map<string, NegotiationResult>
}

export type WeekStatus = {
  week: Week
  lessonsDone: number
  lessonsTotal: number
  nextLessonId?: string
  bossReady: boolean // контент босса есть
  bossDone: boolean
  bossUnlocked: boolean // уроки недели пройдены и неделя не закрыта
  locked: boolean // не пройдены предыдущие недели
  contractDone: boolean
  missions: Mission[]
  missionsDone: number
  complete: boolean
  hasContent: boolean
}

/** Неделя «пройдена»: все уроки и босс (или переговоры). Контракт и миссии — задания в реальной жизни, они дорогу дальше не закрывают. */
export function weekPassed(week: Week, content: Content, st: State): boolean {
  const ids = week.lessonIds.filter((id) => content.lessons[id])
  const bossReady = !!(week.bossId && content.bosses[week.bossId])
  const negReady = !!(week.negotiationId && content.negotiations[week.negotiationId])
  // Босс (или переговоры) открывается только после всех уроков недели, значит победа над ним = неделя пройдена.
  // Так урок, добавленный в курс позже, не закрывает игроку следующие недели: он просто ждёт в своей неделе
  const bossOk = !bossReady || st.bosses.has(week.bossId!)
  const negOk = !negReady || !!st.negotiations?.has(week.negotiationId!)
  if ((bossReady || negReady) && bossOk && negOk) return true
  return ids.every((id) => st.progress.has(id))
    && (!bossReady || st.bosses.has(week.bossId!))
    && (!negReady || !!st.negotiations?.has(week.negotiationId!))
}

/** Неделя закрыта, пока не пройдены все предыдущие недели с контентом. */
export function weekLocked(week: Week, content: Content, st: State): boolean {
  return content.weeks.some((w) => {
    if (w.n >= week.n) return false
    const hasContent = w.lessonIds.some((id) => content.lessons[id]) || !!(w.bossId && content.bosses[w.bossId]) || !!(w.negotiationId && content.negotiations[w.negotiationId])
    return hasContent && !weekPassed(w, content, st)
  })
}

/** Урок закрыт, если закрыта его неделя или не пройден какой-то из уроков выше в списке недели. Пройденный урок открыт всегда. */
export function lessonLocked(lessonId: string, content: Content, st: State): boolean {
  if (st.progress.has(lessonId)) return false
  const week = content.weeks.find((w) => w.lessonIds.includes(lessonId))
  if (!week) return false
  if (weekLocked(week, content, st)) return true
  const ids = week.lessonIds.filter((id) => content.lessons[id])
  const idx = ids.indexOf(lessonId)
  return ids.slice(0, idx).some((id) => !st.progress.has(id))
}

export function weekStatus(week: Week, content: Content, st: State): WeekStatus {
  const ids = week.lessonIds.filter((id) => content.lessons[id])
  const done = ids.filter((id) => st.progress.has(id))
  const bossReady = !!(week.bossId && content.bosses[week.bossId])
  const bossDone = bossReady && st.bosses.has(week.bossId!)
  const contractDone = st.contracts.has(week.key ?? week.n)
  const missions = content.missions.filter((m) => m.weekKey === (week.key ?? week.n))
  const missionsDone = missions.filter((m) => st.missions.has(m.id)).length
  const lessonsComplete = done.length === ids.length
  const locked = weekLocked(week, content, st)
  // Диалог вместо босса: неделя закрыта, когда диалог сыгран хотя бы раз
  const negReady = !!(week.negotiationId && content.negotiations[week.negotiationId])
  const negDone = !negReady || !!st.negotiations?.has(week.negotiationId!)
  return {
    week,
    lessonsDone: done.length,
    lessonsTotal: ids.length,
    nextLessonId: ids.find((id) => !st.progress.has(id)),
    bossReady,
    bossDone,
    bossUnlocked: lessonsComplete && !locked,
    locked,
    contractDone,
    missions,
    missionsDone,
    complete: lessonsComplete && (!bossReady || bossDone) && negDone && contractDone && missionsDone === missions.length,
    hasContent: ids.length > 0 || bossReady || negReady || missions.length > 0,
  }
}

/** Неделя, над которой игрок работает: самая ранняя незакрытая неделя с контентом не позже текущей,
 *  иначе — текущая (или следующая с контентом, если всё закрыто — «на опережение»). */
export function focusWeek(content: Content, st: State, now: number): WeekStatus {
  const statuses = content.weeks.map((w) => weekStatus(w, content, st))
  const behind = statuses.find((s) => s.week.n <= now && !s.complete && (s.hasContent || s.week.n === now))
  if (behind) return behind
  const ahead = statuses.find((s) => s.week.n > now && !s.complete && s.hasContent)
  return ahead ?? statuses.find((s) => s.week.n === now) ?? statuses[0]
}

// ---------- Ранги ----------
export function rankProgress(content: Content, player: Player, st: State) {
  const rank = content.ranks.find((r) => r.n === player.rank) ?? content.ranks[0]
  const next = content.ranks.find((r) => r.n === player.rank + 1)
  const need = rank ? rankContracts(rank, content.weeks) : []
  const have = need.filter((w) => st.contracts.has(w)).length
  return { rank, next, need, have, ratio: need.length ? have / need.length : 1 }
}

async function loadState(): Promise<State> {
  const [progress, bosses, contracts, missions, negotiations] = await Promise.all([db.progress.toArray(), db.bosses.toArray(), db.contracts.toArray(), db.missionResults.toArray(), db.negotiations.toArray()])
  return {
    progress: new Map(progress.map((p) => [p.lessonId, p])),
    bosses: new Map(bosses.map((b) => [b.bossId, b])),
    contracts: new Map(contracts.map((c) => [c.week, c])),
    missions: new Map(missions.map((m) => [m.id, m])),
    negotiations: new Map(negotiations.map((n) => [n.id, n])),
  }
}

// Награды выдаются одной транзакцией: «был ли результат» и начисление не должны расходиться при двойном тапе.
// Окно «новый титул» показываем после коммита, а не внутри транзакции.
let pendingRank: { rank: number; title: string } | null = null
async function atomic<T>(fn: () => Promise<T>): Promise<T> {
  let r: T
  try {
    r = await db.transaction('rw', allTables(), fn)
  } catch (e) {
    pendingRank = null
    throw e
  }
  if (pendingRank) { emitRankUp(pendingRank); pendingRank = null }
  return r
}

/** Повышает титул, пока выполнены условия (может быть несколько подряд). Условия считаются по плану с правками. */
async function promote(content: Content, p: Player) {
  const [st, override] = await Promise.all([loadState(), db.plan.get('main')])
  const { weeks } = effectiveContent(content, override)
  const before = p.rank
  for (;;) {
    const r = content.ranks.find((x) => x.n === p.rank)
    const next = content.ranks.find((x) => x.n === p.rank + 1)
    if (!r || !next || r.promoteWhen.contracts.length === 0) break
    if (!rankContracts(r, weeks).every((w) => st.contracts.has(w))) break
    p.rank = next.n
  }
  if (p.rank > before) {
    const r = content.ranks.find((x) => x.n === p.rank)!
    pendingRank = { rank: r.n, title: r.title }
  }
}

/** Начисляет награду, отмечает активность дня и проверяет повышение ранга. */
async function award(content: Content, gain: { capital?: number; xp?: number; influence?: number; reputation?: number }) {
  const today = dayKey()
  const p = await db.player.get('me')
  if (!p) return
  const updated: Player = {
    ...p,
    capital: p.capital + (gain.capital ?? 0),
    xp: p.xp + (gain.xp ?? 0),
    influence: p.influence + (gain.influence ?? 0),
    reputation: Math.max(0, Math.min(100, p.reputation + (gain.reputation ?? 0))),
  }
  const act = await db.activity.get(today)
  await db.activity.put({ day: today, xp: (act?.xp ?? 0) + (gain.xp ?? 0), actions: (act?.actions ?? 0) + 1 })

  await promote(content, updated)
  await db.player.put(updated)
}

/** Урок решён. Первый раз — полная награда (половина Капитала, если были подсказки).
 *  Повтор без подсказок после «с подсказками» — доплачивает вторую половину. Повтор засчитывается в серию. */
async function completeLessonRaw(content: Content, lessonId: string, hintsUsed: number, attempts: number) {
  const lesson = content.lessons[lessonId]
  if (!lesson) return { capital: 0, xp: 0 }
  const prev = await db.progress.get(lessonId)
  const status: Progress['status'] = hintsUsed > 0 ? 'done_with_hints' : 'done'
  const full = lesson.reward.capital
  const half = Math.round(full / 2)
  let gain = { capital: 0, xp: 0 }
  if (!prev) gain = { capital: status === 'done' ? full : half, xp: lesson.reward.xp }
  else if (prev.status === 'done_with_hints' && status === 'done') gain = { capital: full - half, xp: 0 }
  await db.progress.put({
    lessonId,
    status: prev?.status === 'done' ? 'done' : status,
    at: new Date().toISOString(),
    attempts: (prev?.attempts ?? 0) + attempts,
    hintsUsed: Math.min(prev?.hintsUsed ?? Infinity, hintsUsed),
  })
  await award(content, gain)
  return gain
}

async function completeBossRaw(content: Content, bossId: string, attempts: number, livesLeft: number) {
  const boss = content.bosses[bossId]
  if (!boss) return { capital: 0, xp: 0 }
  const prev = await db.bosses.get(bossId)
  const gain = prev ? { capital: 0, xp: 0 } : boss.reward
  if (!prev) {
    // week — постоянный ключ недели по плану с правками, не позиция (как в админке)
    const { weeks } = effectiveContent(content, await db.plan.get('main'))
    const w = weeks.find((x) => x.bossId === bossId)
    await db.bosses.put({ bossId, week: w ? (w.key ?? w.n) : boss.week, at: new Date().toISOString(), attempts, livesLeft })
  }
  await award(content, gain)
  return gain
}

/** week — постоянный ключ недели (Week.key), не позиция в плане. */
async function completeContractRaw(content: Content, week: number, proof: ContractResult['proof'], data: { value?: number; photo?: Blob }) {
  const prev = await db.contracts.get(week)
  await db.contracts.put({ week, at: new Date().toISOString(), proof, ...data })
  const gain = prev ? { capital: 0, xp: 0 } : CONTRACT_REWARD
  await award(content, gain)
  return gain
}

/** Переговоры завершены. XP — один раз и только за сделку; Влияние и Репутация — по качеству отношений.
 *  Повтор с лучшей экономией обновляет рекорд, но награду не удваивает. */
async function completeNegotiationRaw(
  content: Content,
  id: string,
  r: { end: NegotiationResult['end']; discount: number; loyalty: number; saving: number; xp: boolean; influence: number; reputation: number },
) {
  const n = content.negotiations[id]
  if (!n) return { xp: 0, influence: 0, reputation: 0 }
  const prev = await db.negotiations.get(id)
  const firstDeal = r.xp && !prev?.rewarded
  const better = !prev || r.saving > prev.saving
  // Первый прогон — Репутация как есть (и плюс, и минус). Повтор — только прирост сверх лучшего выданного: перепроходить ради Репутации бесполезно
  const given = prev ? (prev.reputationGiven ?? 0) : 0
  const repGain = prev ? Math.max(0, r.reputation - given) : r.reputation
  await db.negotiations.put({
    id,
    at: new Date().toISOString(),
    end: better ? r.end : prev!.end,
    discount: better ? r.discount : prev!.discount,
    loyalty: better ? r.loyalty : prev!.loyalty,
    saving: better ? r.saving : prev!.saving,
    runs: (prev?.runs ?? 0) + 1,
    rewarded: prev?.rewarded || firstDeal,
    reputationGiven: Math.max(given, given + repGain),
  })
  const gain = { xp: firstDeal ? n.reward.xp : 0, influence: firstDeal ? r.influence : 0, reputation: repGain }
  await award(content, gain)
  return gain
}

// ---------- План наставника ----------
/** Сохранить правки плана (наставник или порядок уроков игроком). */
export async function savePlan(weeks: Week[], missions: Mission[], baseWeeks: Week[], baseMissions: Mission[] = []) {
  await db.plan.put({ id: 'main', weeks: weeks.map((w, i) => ({ ...w, key: w.key ?? w.n, n: i + 1 })), missions, baseWeeks, baseMissionIds: baseMissions.map((m) => m.id), updatedAt: new Date().toISOString() })
}
/** После правки плана условие титула могло стать выполненным: например, удалена неделя с последним нужным контрактом. */
export const syncRank = (content: Content) => atomic(async () => {
  const p = await db.player.get('me')
  if (!p) return
  const updated = { ...p }
  await promote(content, updated)
  if (updated.rank !== p.rank) await db.player.put(updated)
})
export async function resetPlan() {
  await db.plan.delete('main')
}
/** «Растянуть план на N недель»: сдвигает текущую неделю и дедлайны. */
export async function setPlanOffset(weeks: number) {
  const p = await db.player.get('me')
  if (p) await db.player.put({ ...p, planOffsetWeeks: Math.max(0, Math.min(TOTAL_WEEKS, Math.round(weeks))) })
}
export async function setMentorPin(pin: string) {
  const s = (await db.settings.get('main')) ?? { ...DEFAULT_SETTINGS }
  await db.settings.put({ ...s, mentorPin: pin })
}

/** Своя миссия наставника: награда — один раз. */
async function completeMissionRaw(content: Content, m: Mission, data: { value?: number; photo?: Blob }) {
  const prev = await db.missionResults.get(m.id)
  await db.missionResults.put({ id: m.id, at: new Date().toISOString(), ...data })
  const gain = prev ? { xp: 0, capital: 0 } : m.reward
  await award(content, gain)
  return gain
}

export const REPORT_REWARD = { xp: 40 }

/** Совет Дома: недельные цифры рекламной кампании. XP — один раз за неделю плана; исправить цифры можно без награды. */
async function saveWeeklyReportRaw(content: Content, r: WeeklyReport) {
  const prev = await db.reports.get(r.week)
  await db.reports.put({ ...r, at: new Date().toISOString() })
  const gain = prev ? { xp: 0 } : REPORT_REWARD
  if (!prev) await award(content, gain)
  return gain
}

/** Прожитая неделя в песочнице. XP — один раз за сценарий и только за первые SANDBOX_XP_LIMIT проектов;
 *  дальше обновляется только лучшая цена клиента. */
async function completeSandboxRaw(content: Content, id: string, cac?: number) {
  const scenario = content.sandbox.find((s) => s.id === id)
  if (!scenario) return { xp: 0 }
  const settings: Settings = (await db.settings.get('main')) ?? DEFAULT_SETTINGS
  const prev = settings.sandbox?.[id]
  const best = [prev?.cac, cac].filter((x): x is number => x !== undefined)
  await db.settings.put({ ...settings, sandbox: { ...settings.sandbox, [id]: { at: prev?.at ?? new Date().toISOString(), cac: best.length ? Math.min(...best) : undefined } } })
  const paid = !prev && Object.keys(settings.sandbox ?? {}).length < SANDBOX_XP_LIMIT
  const gain = paid ? scenario.reward : { xp: 0 }
  if (paid) await award(content, gain)
  return gain
}

/** Новая попытка экзамена. Незаконченная попытка продолжается; новую можно начать раз в день (admin — без ограничения).
 *  Попытка записывается сразу: выйти и набрать другие вопросы в тот же день нельзя. */
async function startExamRaw(content: Content, seed: number, admin = false) {
  const settings: Settings = (await db.settings.get('main')) ?? DEFAULT_SETTINGS
  const exam = settings.exam ?? { attempts: 0 }
  const today = dayKey()
  const run = validRun(content.exam, exam.run)
  if (run && !runFinished(run)) return true
  if (!canStartExam(exam, today) && !admin) return false
  await db.settings.put({ ...settings, exam: { ...exam, attempts: exam.attempts + 1, lastDay: today, run: { ids: buildExam(content.exam, seed), answers: [] } } })
  return true
}

/** Ответ на вопрос номер index. Повторный вызов с тем же номером (двойной тап) ничего не меняет.
 *  Последний ответ подводит итог: награда — только за первую сдачу. */
async function answerExamRaw(content: Content, index: number, ok: boolean) {
  const none = { capital: 0, xp: 0 }
  const settings: Settings = (await db.settings.get('main')) ?? DEFAULT_SETTINGS
  const exam = settings.exam
  const run = validRun(content.exam, exam?.run)
  if (!exam || !run || run.answers.length !== index || runFinished(run)) return none
  const next = { ids: run.ids, answers: [...run.answers, ok] }
  const done = runFinished(next)
  const pct = done ? runPct(next) : 0
  const passed = done && pct >= content.exam.passPct
  const first = passed && !exam.passedAt
  await db.settings.put({ ...settings, exam: { ...exam, run: next, bestPct: done ? Math.max(exam.bestPct ?? 0, pct) : exam.bestPct, passedAt: first ? new Date().toISOString() : exam.passedAt } })
  const gain = first ? content.exam.reward : none
  if (passed) await award(content, gain)
  return gain
}

/** Имя на сертификате. */
export async function setCertName(name: string) {
  await db.transaction('rw', db.settings, async () => {
    const settings: Settings = (await db.settings.get('main')) ?? DEFAULT_SETTINGS
    if (settings.exam) await db.settings.put({ ...settings, exam: { ...settings.exam, certName: name.slice(0, 60) } })
  })
}

export const REVIEW_REWARD = { xp: 10 }

/** Пройденный «Разбор утра»: XP и день серии — один раз в день. */
async function completeReviewRaw(content: Content, lessonId: string, misses: number) {
  const settings: Settings = (await db.settings.get('main')) ?? DEFAULT_SETTINGS
  const today = dayKey()
  const state = reviewState(settings.review)
  if (!content.lessons[lessonId] || state.today?.day === today) return { xp: 0 }
  await db.settings.put({ ...settings, review: addReviewResult(state, { day: today, lessonId, misses }) })
  await award(content, REVIEW_REWARD)
  return REVIEW_REWARD
}

export const INSPECTION_XP = 10

/** Смотр постройки: Капитал, XP и день серии — раз за интервал и только у построенной, ждущей смотра. */
async function inspectBuildingRaw(content: Content, id: string, misses: number) {
  const none = { capital: 0, xp: 0 }
  const [override, owned, progress] = await Promise.all([db.plan.get('main'), db.buildings.toArray(), db.progress.toArray()])
  const eff = effectiveContent(content, override)
  const b = eff.empire.buildings.find((x) => x.id === id)
  if (!b) return none
  const settings: Settings = (await db.settings.get('main')) ?? DEFAULT_SETTINGS
  const today = dayKey()
  const prev = settings.inspections?.[id]
  if (!isDue(b, eff, new Set(owned.map((x) => x.id)), new Map(progress.map((p) => [p.lessonId, p])), prev, today)) return none
  await db.settings.put({ ...settings, inspections: { ...settings.inspections, [id]: nextInspection(prev, today, misses) } })
  const gain = { capital: inspectionIncome(b, misses), xp: INSPECTION_XP }
  await award(content, gain)
  return gain
}

export type BuyResult = { ok: true } | { ok: false; reason: 'owned' | 'rank' | 'capital' | 'missing' }

/** Покупка постройки: нужен и титул, и Капитал. Списание и запись — одной транзакцией.
 *  Активностью дня не считается: это трата, а не проверяемый результат. */
export async function buyBuilding(content: Content, id: string): Promise<BuyResult> {
  const b = content.empire.buildings.find((x) => x.id === id)
  if (!b) return { ok: false, reason: 'missing' }
  return db.transaction('rw', db.player, db.buildings, async () => {
    const p = await db.player.get('me')
    if (!p) return { ok: false, reason: 'missing' } as const
    if (b.cost === 0 || (await db.buildings.get(id))) return { ok: false, reason: 'owned' } as const
    if (p.rank < b.minRank) return { ok: false, reason: 'rank' } as const
    if (p.capital < b.cost) return { ok: false, reason: 'capital' } as const
    await db.player.put({ ...p, capital: p.capital - b.cost })
    await db.buildings.put({ id, at: new Date().toISOString(), paid: b.cost })
    return { ok: true } as const
  })
}

export async function foundHouse(content: Content, houseName: string) {
  await db.player.put({
    id: 'me',
    houseName: houseName.trim() || 'Мой Дом',
    rank: 1,
    xp: 0,
    capital: 0,
    influence: 0,
    reputation: 50,
    startedAt: dayKey(),
    planOffsetWeeks: 0,
  })
  // первый титул игрок получает сразу: показываем его церемонию
  const first = content.ranks.find((r) => r.n === 1)
  if (first) emitRankUp({ rank: 1, title: first.title })
}

// Публичные версии наград — атомарные
export const completeLesson = (...a: Parameters<typeof completeLessonRaw>) => atomic(() => completeLessonRaw(...a))
export const completeBoss = (...a: Parameters<typeof completeBossRaw>) => atomic(() => completeBossRaw(...a))
export const completeContract = (...a: Parameters<typeof completeContractRaw>) => atomic(() => completeContractRaw(...a))
export const completeNegotiation = (...a: Parameters<typeof completeNegotiationRaw>) => atomic(() => completeNegotiationRaw(...a))
export const completeMission = (...a: Parameters<typeof completeMissionRaw>) => atomic(() => completeMissionRaw(...a))
export const startExam = (...a: Parameters<typeof startExamRaw>) => atomic(() => startExamRaw(...a))
export const answerExam = (...a: Parameters<typeof answerExamRaw>) => atomic(() => answerExamRaw(...a))
export const completeReview = async (...a: Parameters<typeof completeReviewRaw>) => {
  const gain = await atomic(() => completeReviewRaw(...a))
  // память прошлых версий переезжает в базу; чистим только после записи
  clearLegacyReview()
  return gain
}
export const inspectBuilding = (...a: Parameters<typeof inspectBuildingRaw>) => atomic(() => inspectBuildingRaw(...a))
export const completeSandbox = (...a: Parameters<typeof completeSandboxRaw>) => atomic(() => completeSandboxRaw(...a))
export const saveWeeklyReport = (...a: Parameters<typeof saveWeeklyReportRaw>) => atomic(() => saveWeeklyReportRaw(...a))

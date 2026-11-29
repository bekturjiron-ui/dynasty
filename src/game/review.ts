import type { Content, Exercise, Lesson, SkillId } from '../content/schema'
import type { Progress, ReviewDay, ReviewState, ReviewStats, Settings } from '../db'

/** «Разбор утра»: один вопрос в день из уже пройденных уроков — выбор, расчёт или таблица.
 *  Чаще достаются уроки, где игрок брал подсказки или промахивался, и темы, которые идут труднее остальных. */

/** Ключи версий до 0.10: тогда разбор жил только в памяти телефона. */
const LEGACY_STATS = 'dynasty-review'
const LEGACY_DAY = 'dynasty-review-day'

function readLegacy<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : undefined
  } catch {
    return undefined
  }
}
export function clearLegacyReview() {
  try { localStorage.removeItem(LEGACY_STATS); localStorage.removeItem(LEGACY_DAY) } catch { /* хранилища нет — и чистить нечего */ }
}

/** Память разбора из настроек; пока там пусто — из старых ключей телефона. */
export function reviewState(saved: ReviewState | undefined): ReviewState {
  return saved ?? { stats: readLegacy<ReviewStats>(LEGACY_STATS) ?? {}, today: readLegacy<ReviewDay>(LEGACY_DAY) }
}

export function addReviewResult(state: ReviewState, result: ReviewDay): ReviewState {
  const s = state.stats[result.lessonId] ?? { miss: 0, ok: 0 }
  const next = result.misses > 0 ? { ...s, miss: s.miss + 1 } : { ...s, ok: s.ok + 1 }
  return { stats: { ...state.stats, [result.lessonId]: next }, today: result }
}

/** Задания урока, которые годятся для разбора. Тексты объявлений не берём: писать их на ходу долго. */
export const reviewTasks = (l: Lesson): Exercise[] => [l.solo, l.guided].filter((e) => !e.textCheck)

/** Детерминированный «случайный» выбор на день: до полуночи вопрос не меняется. */
function seeded(seed: string): () => number {
  let h = 1779033703 ^ seed.length
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19) }
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function weightOf(p: Progress, s: { miss: number; ok: number } | undefined): number {
  const w = 1
    + (p.status === 'done_with_hints' ? 2 : 0)
    + Math.min(3, Math.max(0, p.attempts - 1)) * 0.7
    + Math.min(3, p.hintsUsed) * 0.3
    + (s?.miss ?? 0) * 2
    - (s?.ok ?? 0) * 0.5
  return Math.max(0.3, w)
}

/** Насколько тема идёт трудно: непогашенные промахи разбора и вопросы последней попытки экзамена без очка. */
export function weakSkills(content: Content, stats: ReviewStats, exam: Settings['exam']): Partial<Record<SkillId, number>> {
  const out: Partial<Record<SkillId, number>> = {}
  const add = (skill: SkillId, n: number) => { out[skill] = (out[skill] ?? 0) + n }
  for (const [id, s] of Object.entries(stats)) {
    const l = content.lessons[id]
    if (l) add(l.skill, Math.max(0, s.miss - s.ok))
  }
  const run = exam?.run
  run?.answers.forEach((ok, i) => {
    const q = content.exam.questions.find((x) => x.id === run.ids[i])
    if (q && !ok) add(q.skill, 1)
  })
  return out
}

export function pickReview(lessons: Record<string, Lesson>, progress: Map<string, Progress>, stats: ReviewStats, day: string, weak: Partial<Record<SkillId, number>> = {}): { lesson: Lesson; ex: Exercise } | null {
  const pool = [...progress.values()]
    .map((p) => ({ p, lesson: lessons[p.lessonId] }))
    .filter((x): x is { p: Progress; lesson: Lesson } => !!x.lesson && reviewTasks(x.lesson).length > 0)
    .sort((a, b) => a.p.lessonId.localeCompare(b.p.lessonId))
  if (pool.length === 0) return null
  const weights = pool.map((x) => weightOf(x.p, stats[x.p.lessonId]) + Math.min(4, weak[x.lesson.skill] ?? 0) * 0.5)
  const total = weights.reduce((a, b) => a + b, 0)
  const rnd = seeded(day)
  let r = rnd() * total
  let i = 0
  while (i < pool.length - 1 && (r -= weights[i]) > 0) i++
  const { lesson } = pool[i]
  // расчёт и таблицу берём вдвое охотнее выбора: их труднее вспомнить по памяти
  const tasks = reviewTasks(lesson).flatMap((e) => (e.choice ? [e] : [e, e]))
  return { lesson, ex: tasks[Math.floor(rnd() * tasks.length)] }
}

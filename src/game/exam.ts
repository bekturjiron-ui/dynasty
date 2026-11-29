// Итоговый экзамен: набор вопросов, подсчёт и условие открытия. Чистые функции, без обращения к базе.
import { SkillSchema, type Content, type Exam, type SkillId } from '../content/schema'
import type { ExamState } from '../db'
import { weekPassed, type State } from './engine'
import { rng } from './sandbox'

export const SKILL_TITLES: Record<SkillId, string> = {
  basics: 'Основы рекламы',
  audience: 'Аудитория и оффер',
  economics: 'Экономика проекта',
  creative: 'Креативы',
  meta: 'Meta Ads',
  telegram: 'Telegram Ads',
  analytics: 'Аналитика',
  launch: 'Запуск и работа с клиентом',
}

export type ExamRun = NonNullable<ExamState['run']>

/** Одна попытка: по perSkill вопросов каждого навыка в случайном порядке. Тот же seed — тот же набор. */
export function buildExam(exam: Exam, seed: number): string[] {
  const rnd = rng(seed)
  const shuffle = <T,>(list: T[]) => list.map((x) => ({ x, r: rnd() })).sort((a, b) => a.r - b.r).map((y) => y.x)
  return shuffle(SkillSchema.options.flatMap((skill) => shuffle(exam.questions.filter((q) => q.skill === skill)).slice(0, exam.perSkill))).map((q) => q.id)
}

/** Попытка пригодна, пока все её вопросы есть в курсе: после обновления контента старый набор может не открыться. */
export function validRun(exam: Exam, run: ExamState['run']): ExamRun | undefined {
  if (!run?.ids.length || run.answers.length > run.ids.length) return undefined
  const known = new Set(exam.questions.map((q) => q.id))
  return run.ids.every((id) => known.has(id)) ? run : undefined
}

export const runFinished = (run: ExamRun) => run.answers.length >= run.ids.length
export const runPct = (run: ExamRun) => Math.round((run.answers.filter(Boolean).length / run.ids.length) * 100)

/** Новая попытка — не чаще раза в день. */
export const canStartExam = (state: ExamState | undefined, today: string) => state?.lastDay !== today

export function scoreBySkill(exam: Exam, run: ExamRun) {
  const byId = new Map(exam.questions.map((q) => [q.id, q]))
  return SkillSchema.options
    .map((skill) => {
      const idx = run.ids.map((id, i) => (byId.get(id)?.skill === skill ? i : -1)).filter((i) => i >= 0)
      return { skill, title: SKILL_TITLES[skill], right: idx.filter((i) => run.answers[i]).length, total: idx.length }
    })
    .filter((x) => x.total > 0)
}

/** Сколько недель основного курса (ключи 201–212) пройдено. Свои недели наставника и бонусные экзамен не держат. */
export function examProgress(content: Content, st: State) {
  const core = content.weeks.filter((w) => (w.key ?? w.n) >= 201 && (w.key ?? w.n) <= 212)
  const done = core.filter((w) => weekPassed(w, content, st)).length
  return { done, total: core.length, open: core.length > 0 && done === core.length }
}

import type { Building, Content, Exercise, Lesson } from '../content/schema'
import type { Inspection, Progress, ReviewStats } from '../db'
import { daysBetween } from '../lib/dates'
import { pickReview, reviewTasks } from './review'

/** «Смотр построек»: интервальное повторение. Постройка ждёт смотра, когда её навыки давно не повторяли;
 *  смотр — один вопрос из пройденных уроков её недель. Чистые смотры раздвигают интервал, промах возвращает к началу. */
export const INTERVALS = [2, 4, 7, 14]

const intervalOf = (step: number) => INTERVALS[Math.min(Math.max(step, 0), INTERVALS.length - 1)]

export function nextInspection(prev: Inspection | undefined, today: string, misses: number): Inspection {
  const step = !prev || misses > 0 ? 0 : Math.min(prev.step + 1, INTERVALS.length - 1)
  return { last: today, step }
}

/** Сколько дней до следующего смотра; без записи постройка ждёт уже сейчас. */
export const daysLeft = (state: Inspection | undefined, today: string) => (state ? Math.max(0, intervalOf(state.step) - daysBetween(state.last, today)) : 0)

/** Пройденные уроки недель постройки, по которым есть что спросить. */
export function buildingLessons(b: Building, content: Content, progress: Map<string, Progress>): Record<string, Lesson> {
  const keys = new Set(b.skills.flatMap((s) => s.weeks))
  const out: Record<string, Lesson> = {}
  for (const w of content.weeks) {
    if (!keys.has(w.key ?? w.n)) continue
    for (const id of w.lessonIds) {
      const l = content.lessons[id]
      if (l && progress.has(id) && reviewTasks(l).length > 0) out[id] = l
    }
  }
  return out
}

export const isBuilt = (b: Building, owned: Set<string>) => b.cost === 0 || owned.has(b.id)

export function isDue(b: Building, content: Content, owned: Set<string>, progress: Map<string, Progress>, state: Inspection | undefined, today: string): boolean {
  return isBuilt(b, owned) && daysLeft(state, today) === 0 && Object.keys(buildingLessons(b, content, progress)).length > 0
}

export function dueBuildings(content: Content, owned: Set<string>, progress: Map<string, Progress>, inspections: Record<string, Inspection> | undefined, today: string): Building[] {
  return content.empire.buildings.filter((b) => isDue(b, content, owned, progress, inspections?.[b.id], today))
}

/** Вопрос смотра: до полуночи не меняется, у каждой постройки свой. */
export function pickInspection(b: Building, content: Content, progress: Map<string, Progress>, stats: ReviewStats, today: string): { lesson: Lesson; ex: Exercise } | null {
  return pickReview(buildingLessons(b, content, progress), progress, stats, `${today}:${b.id}`)
}

/** Доход смотра в Капитале: с подсказками советника — половина. */
export const inspectionIncome = (b: Building, misses: number) => (misses > 0 ? Math.round(b.income / 2) : b.income)

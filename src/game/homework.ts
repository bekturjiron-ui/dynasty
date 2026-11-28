// Домашки: пакет для наставника, разбор обратно в игру, заметки к шагам проекта.
import type { Week } from '../content/schema'
import { db, type ContractResult, type MentorReview, type ProjectBrief, type Settings } from '../db'
import { DEFAULT_SETTINGS } from '../defaults'
import { fmtNum, fmtTg } from '../lib/format'
import { briefEconomy } from './diagnose'

export type ReviewState = MentorReview['verdict'] | 'waiting'
export const REVIEW_LABEL: Record<ReviewState, string> = { ok: 'принято', rework: 'на доработку', waiting: 'ждёт разбора' }

/** Что показывать у шага: вердикт или ожидание, если после разбора сдали новый пруф. */
export function reviewState(result?: ContractResult, review?: MentorReview): ReviewState | undefined {
  if (!result || !review) return undefined
  return review.at >= result.at ? review.verdict : 'waiting'
}

/** Текст пакета: всё, что нужно для проверки, в одном сообщении. Чистая функция. */
export function homeworkText(week: Week, result: ContractResult, project: ProjectBrief, note: string): string {
  const key = week.key ?? week.n
  const c = week.contract
  const e = briefEconomy(project)
  const untouched = JSON.stringify(project) === JSON.stringify(DEFAULT_SETTINGS.project)
  const list = (title: string, rows: string[]) => (rows.length ? ['', title, ...rows.map((r, i) => `${i + 1}. ${r}`)] : [])
  return [
    `#домашка ${key} · неделя ${week.n}: ${c.title ?? week.title}`,
    `Сдано: ${new Date(result.at).toLocaleDateString('ru-RU')}`,
    '',
    `Задание: ${c.text}`,
    ...list('Шаги:', c.steps),
    ...list('Критерии:', c.rubric?.criteria ?? []),
    '',
    `Проект: «${project.name}»${project.niche ? `, ${project.niche}` : ''}${untouched ? ' (бриф не заполнен, цифры учебные)' : ''}`,
    `Чек ${fmtTg(project.avgCheck)}, маржа ${fmtNum(project.marginPct)}%, клик → заявка ${fmtNum(project.clickToLeadPct)}%, заявка → продажа ${fmtNum(project.leadToSalePct)}%`,
    `Потолок CAC ${fmtTg(e.maxCac)}, целевой ${fmtTg(e.targetCac)}; потолок CPL ${fmtTg(e.maxCpl)}, целевой ${fmtTg(e.targetCpl)}`,
    '',
    ...(result.value !== undefined ? [`${c.numberLabel ?? 'Цифра'}: ${fmtNum(result.value)}`] : []),
    result.photo ? 'Фото пруфа: приложено отдельным файлом.' : 'Фото пруфа: нет.',
    '',
    'Что сделал и какой вывод:',
    note.trim() || '(заметки нет)',
    '',
    `Проверь по критериям и начни ответ строкой «#разбор ${key} · принято» или «#разбор ${key} · доработать».`,
  ].join('\n')
}

export type ParsedReview = { ok: true; verdict: MentorReview['verdict']; text: string } | { ok: false; message: string }

const MARK = /#\s*разбор\s*(\d+)\s*[·•|:.,\-–—]*\s*(принято|доработать)[*_.!]*/i

/** Разбор из мессенджера: ищем метку в любом месте (сверху бывает подпись пересылки), всё после неё — текст. */
export function parseReview(raw: string, key: number): ParsedReview {
  const m = MARK.exec(raw)
  if (!m) return { ok: false, message: `Не вижу метку. Разбор начинается строкой «#разбор ${key} · принято» или «· доработать».` }
  if (Number(m[1]) !== key) return { ok: false, message: `Это разбор домашки ${m[1]}, а здесь домашка ${key}. Открой нужную неделю.` }
  return { ok: true, verdict: m[2].toLowerCase() === 'принято' ? 'ok' : 'rework', text: raw.slice(m.index + m[0].length).trim() }
}

/** Чтение и запись настроек одной транзакцией: заметка и разбор не затирают друг друга и бриф. */
const patchSettings = (patch: (s: Settings) => Partial<Settings>) =>
  db.transaction('rw', db.settings, async () => {
    const s: Settings = (await db.settings.get('main')) ?? DEFAULT_SETTINGS
    await db.settings.put({ ...s, ...patch(s) })
  })

export const saveCaseNote = (key: number, text: string) => patchSettings((s) => ({ caseNotes: { ...s.caseNotes, [key]: text } }))

export const saveMentorReview = (key: number, review: Omit<MentorReview, 'at'>) =>
  patchSettings((s) => ({ mentorReviews: { ...s.mentorReviews, [key]: { ...review, at: new Date().toISOString() } } }))

/** Файлы пакета для системного «Поделиться». Текст кладём и файлом: мессенджеры часто теряют подпись у вложений. */
export function homeworkFiles(key: number, text: string, photo?: Blob): File[] {
  const files = [new File([text], `домашка-${key}.txt`, { type: 'text/plain' })]
  if (photo) files.push(new File([photo], photoName(key, photo), { type: photo.type || 'image/jpeg' }))
  return files
}

export const photoName = (key: number, photo: Blob) => `домашка-${key}.${(photo.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')}`

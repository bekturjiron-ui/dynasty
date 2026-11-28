import { useState } from 'react'
import type { Week } from '../content/schema'
import type { ContractResult, Settings } from '../db'
import { downloadBlob } from '../game/backup'
import { homeworkFiles, homeworkText, parseReview, photoName, reviewState, saveCaseNote, saveMentorReview } from '../game/homework'
import { Button, Label } from './ui'

const field = 'w-full rounded-xl border border-line bg-ink px-3 py-2 text-[15px] leading-relaxed outline-none focus:border-gold'

/** «Сдано хорошо, если…»: самопроверка до отправки. Галочки нигде не хранятся и на награду не влияют. */
export function Rubric({ rubric }: { rubric: NonNullable<Week['contract']['rubric']> }) {
  return (
    <details className="mt-3 rounded-xl border border-line/70 px-3 py-2">
      <summary className="cursor-pointer py-1 text-[14px] text-gold">Сдано хорошо, если…</summary>
      <ul className="mt-1 space-y-1.5">
        {rubric.criteria.map((c) => (
          <li key={c}>
            <label className="flex items-start gap-2.5 text-[14px] leading-snug">
              <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#C9A227]" />
              {c}
            </label>
          </li>
        ))}
      </ul>
      {rubric.pitfalls.length > 0 && (
        <>
          <p className="mt-3 text-[12px] text-muted">Где обычно теряют деньги и время:</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-[13px] leading-snug text-muted">
            {rubric.pitfalls.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </>
      )}
      {rubric.example && (
        <>
          <p className="mt-3 text-[12px] text-muted">Пример сдачи (чужой проект, свои слова не копируй):</p>
          <p className="mt-1 mb-1 break-words text-[13px] leading-relaxed text-parch/80">{rubric.example}</p>
        </>
      )}
    </details>
  )
}

/** Блок наставника у сданного контракта: заметка, отправка пакета, приём разбора. */
export function Mentor({ week, result, settings }: { week: Week; result: ContractResult; settings: Settings }) {
  const key = week.key ?? week.n
  const [note, setNote] = useState(settings.caseNotes?.[key] ?? '')
  const [paste, setPaste] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  const [fallback, setFallback] = useState('')
  const review = settings.mentorReviews?.[key]
  const state = reviewState(result, review)
  const text = () => homeworkText(week, result, settings.project, note)

  async function send() {
    setMsg('')
    const files = homeworkFiles(key, text(), result.photo)
    // share должен вызываться прямо из нажатия: перед ним ничего не ждём
    if (navigator.canShare?.({ files })) {
      try {
        await navigator.share({ files })
        return
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
      }
    }
    await copy()
  }

  async function copy() {
    const t = text()
    try {
      await navigator.clipboard.writeText(t)
      setFallback('')
      setMsg(result.photo ? 'Текст скопирован. Вставь его в чат и отправь следом фото.' : 'Текст скопирован. Вставь его в чат наставнику.')
    } catch {
      setFallback(t)
      setMsg('Выдели текст ниже и скопируй вручную.')
    }
  }

  async function accept() {
    const parsed = parseReview(paste ?? '', key)
    if (!parsed.ok) { setMsg(parsed.message); return }
    await saveMentorReview(key, { verdict: parsed.verdict, text: parsed.text })
    setPaste(null)
    setMsg('')
  }

  return (
    <div className="mt-3 space-y-3 border-t border-line/60 pt-3">
      {review && (
        <div className={`rounded-xl border p-3 ${state === 'ok' ? 'border-gain/40 bg-gain/[0.06]' : 'border-gold/40 bg-gold/[0.06]'}`}>
          <Label tone="gold">Доклад наставника · {review.verdict === 'ok' ? 'принято' : 'на доработку'}</Label>
          {review.text && <p className="mt-1 whitespace-pre-wrap break-words text-[14px] leading-relaxed">{review.text}</p>}
          {state === 'waiting' && <p className="mt-2 text-[12px] text-gold">Пруф обновлён после этого доклада — отправь домашку ещё раз.</p>}
        </div>
      )}

      <label className="block">
        <span className="text-[12px] text-muted">Что сделал и какой вывод (увидит наставник, попадёт в кейс)</span>
        <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)}
          onBlur={() => { if (note !== (settings.caseNotes?.[key] ?? '')) void saveCaseNote(key, note) }}
          placeholder="Например: сравнил три объявления, у всех оффер про бесплатный подбор. Беру этот угол."
          className={`mt-1 ${field}`} />
      </label>

      <Button variant="ghost" full onClick={send}>Отправить наставнику</Button>
      <div className="flex flex-wrap justify-center gap-x-2">
        <Button variant="quiet" className="!px-2 !text-[14px]" onClick={copy}>Скопировать текст</Button>
        {result.photo && <Button variant="quiet" className="!px-2 !text-[14px]" onClick={() => downloadBlob(result.photo!, photoName(key, result.photo!))}>Сохранить фото</Button>}
        {paste === null && <Button variant="quiet" className="!px-2 !text-[14px]" onClick={() => { setPaste(''); setMsg('') }}>Вставить разбор</Button>}
      </div>
      <p className="text-[12px] leading-relaxed text-muted">Перед отправкой проверь, что на фото нет паролей, данных карты и телефонов покупателей.</p>

      {paste !== null && (
        <div className="space-y-2">
          <textarea rows={6} autoFocus value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={`#разбор ${key} · принято\n…`} aria-label="Разбор наставника" className={field} />
          <div className="flex gap-2">
            <Button variant="quiet" onClick={() => { setPaste(null); setMsg('') }}>Отмена</Button>
            <Button full disabled={!paste.trim()} onClick={accept}>Принять доклад</Button>
          </div>
        </div>
      )}
      {msg && <p role="status" className="text-[13px] leading-relaxed text-gold-soft">{msg}</p>}
      {fallback && <textarea readOnly rows={6} value={fallback} onFocus={(e) => e.target.select()} aria-label="Текст домашки" className={field} />}
    </div>
  )
}

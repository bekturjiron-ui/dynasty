import { useNavigate } from 'react-router-dom'
import { reviewState } from '../game/homework'
import type { Game } from '../game/useGame'
import { Icon } from './ui'

/** После сдачи «Сегодня» уходит к следующей неделе: напоминание ведёт назад к домашке, чтобы отправить её или переделать. */
export function HomeworkReminder({ game }: { game: Game }) {
  const nav = useNavigate()
  const focusKey = game.focus ? (game.focus.week.key ?? game.focus.week.n) : undefined
  const fresh = Date.now() - 14 * 24 * 3600 * 1000
  const item = game.content.weeks
    .map((w) => {
      const key = w.key ?? w.n
      const result = game.st.contracts.get(key)
      return { w, key, result, state: reviewState(result, game.settings.mentorReviews?.[key]) }
    })
    .filter((x) => x.result && x.key !== focusKey && x.state !== 'ok' && (x.state === 'rework' || new Date(x.result.at).getTime() > fresh))
    .sort((a, b) => Number(b.state === 'rework') - Number(a.state === 'rework') || b.result!.at.localeCompare(a.result!.at))[0]
  if (!item) return null
  const what = item.state === 'rework' ? 'вернулась на доработку' : item.state === 'waiting' ? 'переделана — отправь ещё раз' : 'сдана — отправь наставнику'
  return (
    <button onClick={() => nav('/plan', { state: { open: item.key } })} className="surface-contract flex w-full items-center gap-3 rounded-2xl border p-4 text-left active:scale-[0.99]">
      <span className="text-emerald"><Icon name="council" size={20} /></span>
      <span className="min-w-0 flex-1 text-[14px] leading-snug">Домашка недели {item.w.n} «{item.w.contract.title ?? item.w.title}» {what} ›</span>
    </button>
  )
}

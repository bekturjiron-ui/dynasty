import { useNavigate } from 'react-router-dom'
import { examProgress, runFinished, validRun } from '../game/exam'
import type { Game } from '../game/useGame'
import { Button, Card, Icon, Label } from './ui'

/** Вход на итоговый экзамен: после карты плана и на «Сегодня». */
export function ExamCard({ game, hideWhenPassed }: { game: Game; hideWhenPassed?: boolean }) {
  const nav = useNavigate()
  const state = game.settings.exam
  const progress = examProgress(game.content, game.st)
  const passed = !!state?.passedAt
  const run = validRun(game.content.exam, state?.run)
  const going = !!run && !runFinished(run)
  const open = progress.open || passed || going
  if (passed && hideWhenPassed) return null
  return (
    <Card tone={open ? 'gold' : 'plain'} className={open ? '' : 'opacity-70'}>
      <div className="flex items-center justify-between">
        <Label tone={open ? 'gold' : undefined}>Итоговый экзамен</Label>
        {!open && <span className="text-muted"><Icon name="lock" size={18} /></span>}
      </div>
      <div className="mt-1 font-serif text-[19px]">{passed ? `Сдан: ${state!.bestPct}%` : 'Испытание Главы Дома'}</div>
      <p className="mt-1 text-[13px] leading-relaxed text-muted">
        {passed
          ? 'Сертификат ждёт на странице экзамена.'
          : open
            ? `${game.content.exam.perSkill * 8} вопросов по всему курсу, порог ${game.content.exam.passPct}%. За сдачу — сертификат.`
            : `Откроется после всех недель курса: пройдено ${progress.done} из ${progress.total}.`}
      </p>
      {open && <Button full className="mt-3" variant={passed ? 'ghost' : 'gold'} onClick={() => nav('/exam')}>{going ? 'Продолжить экзамен' : passed ? 'К сертификату' : 'К экзамену'}</Button>}
    </Card>
  )
}

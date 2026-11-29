import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { content } from '../content'
import { withVars } from '../content/scope'
import { completeReview, REVIEW_REWARD } from '../game/engine'
import { pickReview, reviewState, weakSkills } from '../game/review'
import type { Game } from '../game/useGame'
import { dayKey } from '../lib/dates'
import { ExerciseView } from './ExerciseView'
import { Button, Card, Icon, Label } from './ui'

/** После стольких промахов советник показывает решение: разбор не должен становиться тупиком. */
const REVEAL_AFTER = 3

/** «Разбор утра»: один вопрос в день из пройденных уроков, чаще из тех, где было трудно. За него XP и день серии. */
export function MorningReview({ game }: { game: Game }) {
  const nav = useNavigate()
  const day = dayKey()
  const state = reviewState(game.settings.review)
  const done = state.today?.day === day ? state.today : undefined
  // счётчик привязан к дню: приложение может провисеть открытым до завтра
  const [count, setCount] = useState({ day, n: 0 })
  const misses = count.day === day ? count.n : 0
  const progress = game.st.progress
  const exam = game.settings.exam
  // вопрос не меняется, пока не пройден: память разбора пишется только после ответа
  const pick = useMemo(
    () => pickReview(content.lessons, progress, state.stats, day, weakSkills(content, state.stats, exam)),
    [progress, day, exam, JSON.stringify(state.stats)], // eslint-disable-line react-hooks/exhaustive-deps
  )

  if (done) {
    const lesson = content.lessons[done.lessonId]
    return (
      <Card className="flex items-center gap-3">
        <span className="animate-check text-gain"><Icon name="check" size={22} /></span>
        <div className="min-w-0 flex-1">
          <Label>Разбор утра · готово</Label>
          <p className="mt-0.5 text-[14px] text-muted">{done.misses === 0 ? 'С первого раза.' : 'Прошёл с подсказками советника.'} День засчитан в серию. Новый вопрос будет завтра.</p>
        </div>
        {lesson && <button onClick={() => nav(`/lesson/${lesson.id}`)} className="shrink-0 text-[13px] text-gold underline-offset-4 active:underline">К уроку</button>}
      </Card>
    )
  }
  if (!pick) return null

  const scope = withVars(game.scope, pick.lesson.vars)
  return (
    <Card tone="gold" className="space-y-3 p-5">
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <Label tone="gold">Разбор утра</Label>
          <span className="text-[12px] text-muted">+{REVIEW_REWARD.xp} XP</span>
        </div>
        <p className="mt-1 text-[13px] text-muted">Один вопрос из пройденного: «{pick.lesson.title}».</p>
      </div>
      <ExerciseView
        key={`${day}-${pick.lesson.id}`}
        ex={pick.ex}
        scope={scope}
        mode="solo"
        doneLabel="Готово"
        reveal={misses >= REVEAL_AFTER}
        onOff={() => setCount((c) => ({ day, n: c.day === day ? c.n + 1 : 1 }))}
        onSolved={() => { void completeReview(content, pick.lesson.id, misses) }}
      />
      <Button variant="quiet" full onClick={() => nav(`/lesson/${pick.lesson.id}`)}>Открыть урок целиком</Button>
    </Card>
  )
}

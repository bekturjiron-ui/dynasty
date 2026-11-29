import { useState } from 'react'
import { content } from '../content'
import type { Building } from '../content/schema'
import { withVars } from '../content/scope'
import { inspectBuilding, INSPECTION_XP } from '../game/engine'
import { daysLeft, isBuilt, isDue, pickInspection } from '../game/inspection'
import { reviewState } from '../game/review'
import type { Game } from '../game/useGame'
import { dayKey } from '../lib/dates'
import { fmtNum } from '../lib/format'
import { ExerciseView } from './ExerciseView'
import { RewardPills } from './Reward'
import { Advisor, Button, Label } from './ui'

/** После стольких промахов советник показывает решение. */
const REVEAL_AFTER = 3
/** Промахи живут вне карточки: закрыть и открыть заново не делает смотр чистым. */
const missCount = new Map<string, number>()

const inDays = (n: number) => {
  const d = n % 10, h = n % 100
  return `через ${n} ${d === 1 && h !== 11 ? 'день' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'дня' : 'дней'}`
}

/** Блок «Смотр» в карточке постройки Империи. */
export function Inspection({ game, building: b }: { game: Game; building: Building }) {
  const day = dayKey()
  const key = `${day}:${b.id}`
  const [open, setOpen] = useState(false)
  const [misses, setMisses] = useState(() => missCount.get(key) ?? 0)
  const [result, setResult] = useState<{ capital: number; xp: number; misses: number } | null>(null)
  const state = game.settings.inspections?.[b.id]
  const progress = game.st.progress

  if (!isBuilt(b, game.buildings)) return <p className="text-[13px] text-muted">Постройка откроет смотр: короткий вопрос по её навыкам и доход +{fmtNum(b.income)} ₸.</p>

  if (result) {
    return (
      <Advisor tone="gain">
        {result.misses ? `Смотр принят с подсказками советника. Чистый смотр принёс бы ${fmtNum(b.income)} ₸.` : 'Смотр пройден с первого раза.'}
        {' '}Следующий {inDays(daysLeft(state, day))}.
        <RewardPills capital={result.capital} xp={result.xp} />
      </Advisor>
    )
  }

  const due = isDue(b, game.content, game.buildings, progress, state, day)
  const pick = due ? pickInspection(b, game.content, progress, reviewState(game.settings.review).stats, day) : null
  if (!pick) {
    return <p className="text-[13px] text-muted">{state && daysLeft(state, day) > 0 ? `В постройке порядок. Следующий смотр ${inDays(daysLeft(state, day))}.` : 'Смотр откроется после первого урока по навыкам этой постройки.'}</p>
  }

  if (!open) return <Button full onClick={() => setOpen(true)}>Провести смотр · +{fmtNum(b.income)} ₸</Button>

  return (
    <div className="space-y-3 rounded-2xl border border-gold/40 p-4">
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <Label tone="gold">Смотр</Label>
          <span className="text-[12px] text-muted">+{fmtNum(b.income)} ₸ · +{INSPECTION_XP} XP</span>
        </div>
        <p className="mt-1 text-[13px] text-muted">Вопрос из урока «{pick.lesson.title}».</p>
      </div>
      <ExerciseView
        key={`${key}-${pick.lesson.id}`}
        ex={pick.ex}
        scope={withVars(game.scope, pick.lesson.vars)}
        mode="solo"
        doneLabel="Принять смотр"
        reveal={misses >= REVEAL_AFTER}
        onOff={() => { const n = misses + 1; missCount.set(key, n); setMisses(n) }}
        onSolved={async () => {
          const gain = await inspectBuilding(content, b.id, misses)
          if (gain.xp) setResult({ ...gain, misses })
        }}
      />
    </div>
  )
}

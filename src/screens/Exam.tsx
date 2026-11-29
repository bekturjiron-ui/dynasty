import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { content } from '../content'
import type { ExamQuestion } from '../content/schema'
import { isAdmin } from '../game/admin'
import { downloadBlob } from '../game/backup'
import { renderCertificateHtml } from '../game/certificate'
import { answerExam, setCertName, startExam } from '../game/engine'
import { canStartExam, examProgress, runFinished, runPct, scoreBySkill, SKILL_TITLES, validRun, type ExamRun } from '../game/exam'
import { useGame, type Game } from '../game/useGame'
import { dayKey } from '../lib/dates'
import { ExerciseView } from '../components/ExerciseView'
import { LockedGate } from '../components/LockedGate'
import { LessonBackdrop } from '../components/LessonBackdrop'
import { RewardPills } from '../components/Reward'
import { Advisor, Bar, Button, Card, Icon, Label } from '../components/ui'

/** Выбор решения — один заход; расчёт, таблица и текст — два: на телефоне легко опечататься. */
const triesFor = (q: ExamQuestion) => (q.choice ? 1 : 2)

function Question({ q, game, last, onDone, onFail, onNext }: { q: ExamQuestion; game: Game; last: boolean; onDone: () => void; onFail: () => void; onNext: () => void }) {
  const misses = useRef(0)
  const [state, setState] = useState<'open' | 'warned' | 'failed'>('open')
  const next = last ? 'Подвести итог' : 'Следующий вопрос'
  function off() {
    misses.current += 1
    if (misses.current >= triesFor(q)) { setState('failed'); onFail() } else setState('warned')
  }
  return (
    <div className="space-y-3">
      <Label>{SKILL_TITLES[q.skill]}</Label>
      {/* заходы кончились: ответ записан, поля больше не принимают ввод */}
      <fieldset disabled={state === 'failed'} className="m-0 min-w-0 border-0 p-0">
        <ExerciseView ex={q} scope={game.scope} mode="solo" onOff={off} onSolved={onDone} doneLabel={next} />
      </fieldset>
      {state === 'warned' && <p className="text-[13px] text-gold">Остался один заход на этот вопрос.</p>}
      {state === 'failed' && (
        <>
          <p className="text-[13px] text-muted">Вопрос уходит в доклад без очка. Тема появится в разборе итога.</p>
          <Button full onClick={onNext}>{next}</Button>
        </>
      )}
    </div>
  )
}

function Result({ game, run }: { game: Game; run: ExamRun }) {
  const nav = useNavigate()
  const pct = runPct(run)
  const right = run.answers.filter(Boolean).length
  const passed = pct >= game.content.exam.passPct
  // Неделя, где темы навыка больше всего: туда и ведёт «повторить»
  const weekOf = (skill: string) => {
    const count = (ids: string[]) => ids.filter((id) => content.lessons[id]?.skill === skill).length
    return [...game.content.weeks].sort((a, b) => count(b.lessonIds) - count(a.lessonIds))[0]
  }
  return (
    <div className="space-y-4">
      <Advisor tone={passed ? 'gain' : 'loss'}>
        {passed
          ? `Экзамен сдан: ${right} из ${run.ids.length}, это ${pct}%.`
          : `В докладе ${right} из ${run.ids.length}, это ${pct}%. До порога ${game.content.exam.passPct}% осталось повторить темы ниже. Прогресс курса на месте.`}
      </Advisor>
      <Card className="space-y-3">
        <Label>Разбор по темам</Label>
        {scoreBySkill(game.content.exam, run).map((s) => {
          const week = s.right < s.total ? weekOf(s.skill) : undefined
          return (
            <div key={s.skill}>
              <div className="flex items-baseline justify-between gap-3 text-[14px]">
                <span>{s.title}</span>
                <span className={`tabular-nums ${s.right === s.total ? 'text-gain' : 'text-gold-soft'}`}>{s.right} из {s.total}</span>
              </div>
              <Bar value={s.right / s.total} className="mt-1" />
              {week && <button onClick={() => nav('/plan', { state: { open: week.key ?? week.n } })} className="mt-1 block min-h-8 w-full text-left text-[13px] text-gold underline-offset-4 active:underline">Повторить: неделя {week.n} «{week.title}» ›</button>}
            </div>
          )
        })}
      </Card>
    </div>
  )
}

function CertificateCard({ game }: { game: Game }) {
  const state = game.settings.exam!
  const [name, setName] = useState(state.certName ?? '')
  async function download() {
    await setCertName(name.trim())
    const html = renderCertificateHtml({
      name,
      houseName: game.player?.houseName ?? '',
      passedAt: state.passedAt!,
      pct: state.bestPct ?? 0,
      skills: Object.values(SKILL_TITLES),
    })
    downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `dynasty-certificate-${dayKey()}.html`)
  }
  return (
    <Card tone="gold" className="space-y-3">
      <Label tone="gold">Сертификат</Label>
      <label className="block">
        <span className="text-[13px] text-muted">Имя и фамилия, как напечатать</span>
        <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onBlur={() => setCertName(name.trim())} placeholder="Например, Айдана Серикова" className="mt-1 min-h-12 w-full rounded-xl border border-line bg-ink px-4 text-[16px] outline-none focus:border-gold" />
      </label>
      <Button full onClick={download} disabled={!name.trim()}>Скачать сертификат</Button>
      <p className="text-[12px] leading-relaxed text-muted">Файл открывается в любом браузере. Для PDF нажми в нём «Печать или PDF» и выбери «Сохранить как PDF». Это сертификат игры, а не документ об образовании.</p>
    </Card>
  )
}

export default function ExamScreen() {
  const nav = useNavigate()
  const game = useGame()
  // Пока на экране доклад по уже записанному ответу, держим этот вопрос
  const [hold, setHold] = useState<number | null>(null)
  const [gain, setGain] = useState<{ capital: number; xp: number } | null>(null)

  if (game.loading || !game.player) return null
  const exam = game.content.exam
  const state = game.settings.exam
  const run = validRun(exam, state?.run)
  const progress = examProgress(game.content, game.st)
  const going = !!run && (hold !== null || !runFinished(run))
  if (!progress.open && !state?.passedAt && !going) return <LockedGate message={`Экзамен откроется после всех недель курса: пройдено ${progress.done} из ${progress.total}.`} />

  const index = going ? hold ?? run!.answers.length : 0
  const q = going ? exam.questions.find((x) => x.id === run!.ids[index]) : undefined
  const admin = isAdmin()
  const canStart = canStartExam(state, dayKey()) || admin
  const size = exam.perSkill * Object.keys(SKILL_TITLES).length

  async function save(i: number, ok: boolean) {
    const g = await answerExam(content, i, ok)
    if (g.xp || g.capital) setGain(g)
  }
  async function start() {
    setHold(null)
    setGain(null)
    await startExam(content, Date.now() >>> 0, admin)
    window.scrollTo({ top: 0 })
  }

  return (
    <>
      <LessonBackdrop weekKey={212} />
      <div className="pt-safe relative z-10 mx-auto min-h-dvh max-w-2xl px-4 pb-16 md:pt-8">
        <div className="mb-4 flex items-center justify-between">
          <button onClick={() => nav('/plan')} aria-label="Закрыть" className="flex h-10 w-10 items-center justify-center rounded-full text-muted active:bg-panel"><Icon name="close" /></button>
          {going && <span className="text-[13px] tabular-nums text-muted">Вопрос {index + 1} из {run!.ids.length}</span>}
        </div>
        <Label tone="gold">Итоговый экзамен</Label>
        <h1 className="mt-1 font-serif text-[26px] leading-tight">Испытание Главы Дома</h1>

        {going && q ? (
          <div className="mt-4 space-y-4">
            <Bar value={index / run!.ids.length} />
            <Question
              key={`${state!.attempts}-${q.id}`}
              q={q}
              game={game}
              last={index === run!.ids.length - 1}
              onDone={async () => { await save(index, true); setHold(null); window.scrollTo({ top: 0 }) }}
              onFail={() => { setHold(index); void save(index, false) }}
              onNext={() => { setHold(null); window.scrollTo({ top: 0 }) }}
            />
          </div>
        ) : (
          <div className="animate-rise mt-4 space-y-4">
            {gain && <Advisor tone="gain"><div>Награда за экзамен в казне Дома.<RewardPills capital={gain.capital} xp={gain.xp} /></div></Advisor>}
            {run && runFinished(run) ? (
              <Result game={game} run={run} />
            ) : (
              <Card className="space-y-2 text-[15px] leading-relaxed">
                <p>{size} вопросов по всему курсу, по {exam.perSkill} на каждую тему. Порог сдачи — {exam.passPct}%.</p>
                <p className="text-muted">На выбор решения один заход, на расчёт, таблицу и текст — два. Подсказок нет, Арсенал перед стартом открыт.</p>
                <p className="text-muted">Новая попытка — раз в день. Начатую можно закрыть и продолжить позже. Награда выдаётся за первую сдачу.</p>
              </Card>
            )}
            {state?.passedAt && <CertificateCard game={game} />}
            {(progress.open || state?.passedAt) && (
              canStart
                ? <Button full variant={state?.passedAt ? 'ghost' : 'gold'} onClick={start}>{state?.attempts ? 'Новая попытка' : 'Начать экзамен'}</Button>
                : <p className="text-center text-[13px] text-muted">Новая попытка откроется завтра, с другим набором вопросов.</p>
            )}
            <Button variant="quiet" full onClick={() => nav('/')}>В Дом</Button>
          </div>
        )}
      </div>
    </>
  )
}

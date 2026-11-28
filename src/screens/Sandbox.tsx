import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { content } from '../content'
import type { Scenario } from '../content/schema'
import { briefEconomy, diagnose, metrics } from '../game/diagnose'
import { completeSandbox } from '../game/engine'
import { REFRESH_LIMIT, SANDBOX_DAYS, SANDBOX_XP_LIMIT, currentStretch, playDay, readShelf, refreshShelf, resetsLearning, scenarioBrief, summarize, totals, type Run, type Setup, type Shelf } from '../game/sandbox'
import type { Game } from '../game/useGame'
import { dayKey } from '../lib/dates'
import { fmtNum, fmtPct, fmtTg } from '../lib/format'
import { Advisor, Button, Card, Label, Title } from '../components/ui'

const STORE = 'dynasty-sandbox'
type Saved = { run: Run; setup: Setup }
/** Набор проектов на экране и счётчик обновлений — настройка устройства, в базу и бэкап не входит. */
const SHELF_STORE = 'dynasty-sandbox-shelf'
const allIds = () => content.sandbox.map((s) => s.id)

function loadShelf(): Shelf {
  let raw: unknown = null
  try { raw = JSON.parse(localStorage.getItem(SHELF_STORE) ?? 'null') } catch { /* начнём с набора по умолчанию */ }
  return readShelf(raw, allIds(), dayKey())
}

/** Незаконченная неделя переживает перезагрузку; в базу и бэкап не входит. */
function load(): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Saved | null
    return s && content.sandbox.some((x) => x.id === s.run?.scenario) && Array.isArray(s.run.days) && s.setup ? s : null
  } catch { return null }
}
function store(s: Saved | null) {
  try { if (s) localStorage.setItem(STORE, JSON.stringify(s)); else localStorage.removeItem(STORE) } catch { /* без памяти неделя просто начнётся заново */ }
}

const firstSetup = (s: Scenario): Setup => ({ audience: s.audiences[0].id, creative: s.creatives[0].id, offer: s.offers[0].id, budget: s.budgets[1] })

export default function Sandbox({ game }: { game: Game }) {
  const nav = useNavigate()
  const [saved, setSaved] = useState<Saved | null>(load)
  const [gained, setGained] = useState(0)
  const [shelf, setShelf] = useState<Shelf>(loadShelf)
  const update = (s: Saved | null) => { setSaved(s); store(s) }
  const scenario = saved && content.sandbox.find((x) => x.id === saved.run.scenario)

  function start(s: Scenario) {
    setGained(0)
    // стартовая связка нарочно случайна: готовый хороший ответ не подставляем
    const seed = Math.floor(Math.random() * 1e9)
    const any = <T,>(list: T[], shift: number) => list[Math.floor(seed / shift) % list.length]
    update({ run: { scenario: s.id, seed, days: [] }, setup: { ...firstSetup(s), audience: any(s.audiences, 1).id, creative: any(s.creatives, 7).id, offer: any(s.offers, 53).id } })
  }

  function refresh() {
    // день проверяем в момент нажатия: экран мог провисеть открытым за полночь
    const next = refreshShelf(readShelf(shelf, allIds(), dayKey()), allIds(), Object.keys(game.settings.sandbox ?? {}), Math.floor(Math.random() * 1e9))
    setShelf(next)
    try { localStorage.setItem(SHELF_STORE, JSON.stringify(next)) } catch { /* без памяти набор вернётся к начальному */ }
  }

  if (!saved || !scenario) {
    const results = game.settings.sandbox ?? {}
    const passed = content.sandbox.filter((s) => results[s.id]).length
    const xpLeft = Math.max(0, SANDBOX_XP_LIMIT - Object.keys(results).length)
    const left = REFRESH_LIMIT - readShelf(shelf, allIds(), dayKey()).used
    return (
      <div className="stagger space-y-4">
        <div className="pt-2">
          <button onClick={() => nav('/council')} className="text-[14px] text-gold underline-offset-4 active:underline">‹ В Совет</button>
          <Title className="mt-1">Песочница</Title>
          <p className="mt-1 text-[14px] leading-relaxed text-muted">Неделя рекламы без денег: собери кампанию, проживи 7 дней и решай по цифрам, что менять. Данные учебные и упрощённые, настоящий кабинет шумит сильнее.</p>
        </div>
        <div className="space-y-2">
          <p className="text-[13px] leading-relaxed text-muted">
            Пройдено {passed} из {content.sandbox.length}. {xpLeft ? `XP дают первые ${SANDBOX_XP_LIMIT} проектов, осталось с наградой: ${xpLeft}.` : 'Награды XP за песочницу получены, дальше — тренировка.'}
          </p>
          <Button variant="ghost" full disabled={left <= 0} onClick={refresh}>Обновить · {left} из {REFRESH_LIMIT}</Button>
          <p role="status" className="text-[12px] text-muted">{left > 0 ? 'Меняет проекты на экране. Результаты пройденных сохраняются.' : 'На сегодня обновления закончились, завтра будут снова.'}</p>
        </div>
        {shelf.ids.map((id) => content.sandbox.find((x) => x.id === id)!).map((s) => {
          const done = results[s.id]
          return (
            <Card key={s.id} className="space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="font-serif text-[20px] leading-snug">{s.title}</div>
                <span className="shrink-0 rounded-full bg-emerald/15 px-2.5 py-1 text-[12px] font-semibold text-emerald">{done ? 'пройдено' : xpLeft ? `+${s.reward.xp} XP` : 'без XP'}</span>
              </div>
              <p className="text-[14px] leading-relaxed text-muted">{s.story}</p>
              {done?.cac !== undefined && <p className="text-[13px] text-muted">Лучшая цена клиента: {fmtTg(done.cac)}</p>}
              <Button variant="ghost" full onClick={() => start(s)}>{done ? 'Сыграть ещё раз' : 'Начать неделю'}</Button>
            </Card>
          )
        })}
      </div>
    )
  }

  const { run, setup } = saved
  const brief = scenarioBrief(scenario)
  const e = briefEconomy(brief)
  const dayN = run.days.length
  const over = dayN >= SANDBOX_DAYS
  const last = run.days.at(-1)
  const all = totals(run.days)
  const m = metrics(all)
  const verdict = last ? diagnose(totals(currentStretch(run.days)), brief) : null
  const reset = !!last && resetsLearning(last.setup, setup)
  const summary = over ? summarize(scenario, run) : null

  async function nextDay() {
    if (!saved || !scenario) return
    const next = playDay(scenario, saved.run, saved.setup)
    update({ ...saved, run: next })
    if (next.days.length >= SANDBOX_DAYS) {
      const r = summarize(scenario, next)
      setGained((await completeSandbox(content, scenario.id, r.cac === undefined ? undefined : Math.round(r.cac))).xp)
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const choose = (label: string, key: 'audience' | 'creative' | 'offer', list: { id: string; title: string; note: string }[]) => (
    <fieldset className="space-y-1.5">
      <legend className="mb-1 text-[13px] text-muted">{label}</legend>
      {list.map((x) => (
        <button key={x.id} type="button" aria-pressed={setup[key] === x.id} onClick={() => update({ ...saved, setup: { ...setup, [key]: x.id } })}
          className={`block w-full rounded-xl border px-3 py-2 text-left ${setup[key] === x.id ? 'border-gold bg-gold/10' : 'border-line bg-white/[0.03]'}`}>
          <span className="block text-[14px] leading-snug">{x.title}</span>
          <span className="block text-[12px] leading-snug text-muted">{x.note}</span>
        </button>
      ))}
    </fieldset>
  )

  const stats: [string, string][] = [
    ['Расход', fmtTg(all.spend)], ['Клики', fmtNum(all.clicks)], ['Заявки', fmtNum(all.leads)], ['Продажи', fmtNum(all.sales)],
    ['CTR', m.ctr === undefined ? '—' : fmtPct(m.ctr)], ['CPL', m.cpl === undefined ? '—' : fmtTg(Math.round(m.cpl))], ['CAC', m.cac === undefined ? '—' : fmtTg(Math.round(m.cac))], ['Выручка', fmtTg(all.revenue)],
  ]

  return (
    <div className="space-y-4">
      <div className="pt-2">
        <button onClick={() => { update(null) }} className="text-[14px] text-gold underline-offset-4 active:underline">‹ Другой проект</button>
        <Title className="mt-1">{scenario.title}</Title>
        <p className="mt-1 text-[13px] leading-relaxed text-muted">
          {over ? 'Неделя прожита.' : `День ${dayN + 1} из ${SANDBOX_DAYS}.`} Чек {fmtTg(scenario.avgCheck)}, прибыль с продажи {fmtTg(e.profit)}. Потолок CPL {fmtTg(Math.round(e.maxCpl))}, цель по клиенту {fmtTg(Math.round(e.targetCac))}.
        </p>
      </div>

      {summary && (
        <Card tone="gold" className="space-y-3">
          <Label tone="gold">Итог недели{gained ? ` · +${gained} XP` : ''}</Label>
          <p className={`font-serif text-[22px] ${summary.profit >= 0 ? 'text-gain' : 'text-loss'}`}>{summary.profit >= 0 ? 'Прибыль' : 'Убыток'} после рекламы: {fmtTg(Math.abs(summary.profit))}</p>
          {summary.lines.map((l) => <Advisor key={l} tone={summary.profit >= 0 ? 'gain' : 'loss'}>{l}</Advisor>)}
          <Button full onClick={() => start(scenario)}>Сыграть ещё раз</Button>
        </Card>
      )}

      {last && (
        <Card className="space-y-3">
          <Label>Доклад за {dayN} дн.</Label>
          <p className="text-[14px] leading-relaxed">
            За вчера: показы {fmtNum(last.impressions)}, клики {fmtNum(last.clicks)}, заявки {fmtNum(last.leads)}, продажи {fmtNum(last.sales)}.
            {last.learning && <span className="text-muted"> Шло обучение.</span>}
          </p>
          {!over && verdict && <Advisor tone={verdict.tone}><b>{verdict.title}.</b> {verdict.text}</Advisor>}
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {stats.map(([k, v]) => (
              <div key={k} className="min-w-0 rounded-xl bg-white/[0.04] px-2 py-2">
                <div className="text-[11px] text-muted">{k}</div>
                <div className="truncate text-[14px] font-semibold tabular-nums">{v}</div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {!over && (
        <Card className="space-y-4">
          <Label>{last ? 'Что делаем сегодня' : 'Собери кампанию'}</Label>
          <div className="grid gap-4 md:grid-cols-3">
            {choose('Аудитория', 'audience', scenario.audiences)}
            {choose('Креатив', 'creative', scenario.creatives)}
            {choose('Оффер', 'offer', scenario.offers)}
          </div>
          <fieldset>
            <legend className="mb-1 text-[13px] text-muted">Бюджет в день</legend>
            <div className="grid grid-cols-4 gap-2">
              {scenario.budgets.map((b) => (
                <button key={b} type="button" aria-pressed={setup.budget === b} onClick={() => update({ ...saved, setup: { ...setup, budget: b } })}
                  className={`min-h-11 rounded-xl border text-[13px] tabular-nums ${setup.budget === b ? 'border-gold bg-gold/10' : 'border-line'}`}>{fmtNum(b)}</button>
              ))}
            </div>
          </fieldset>
          {reset && <p role="status" className="text-[13px] text-gold">Эта правка запустит обучение заново: пару дней показы будут дороже.</p>}
          <Button full onClick={nextDay}>{!last ? 'Запустить' : reset ? 'Изменить и прожить день' : 'Не трогать, прожить день'}</Button>
        </Card>
      )}
    </div>
  )
}

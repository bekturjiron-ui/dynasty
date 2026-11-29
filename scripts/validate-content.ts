// npm run validate — проверяет весь контент: схемы zod, что каждая формула считается,
// шаблоны раскрываются, а эталонные решения тренажёра проходят свою же проверку.
// Печатает ответы, чтобы их можно было вычитать глазами.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parseContent, SkillSchema, type Exercise, type Table } from '../src/content/schema'
import { baseScope, checkSteps, exerciseScope, offerEconomy, resolveTable, withVars } from '../src/content/scope'
import { checkAd } from '../src/content/adCheck'
import { checkTarget, expectedValues, setCell } from '../src/content/sheetCheck'
import { evalNum, type Scope } from '../src/lib/expr'
import { render, hasBrokenTemplate } from '../src/lib/template'
import { fmtUnit } from '../src/lib/format'
import { jitterVars } from '../src/game/jitter'
import { choose, negScope, outcome, startNeg, type NegState } from '../src/game/negotiation'
import { rivalCurve } from '../src/game/rival'
import { briefEconomy } from '../src/game/diagnose'
import { SANDBOX_DAYS, playDay, scenarioBrief, totals, type Run } from '../src/game/sandbox'

const root = join(import.meta.dirname, '..', 'content')
const read = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8'))
const lessonFiles = Object.fromEntries(readdirSync(join(root, 'lessons')).filter((f) => f.endsWith('.json')).map((f) => [f, read(join('lessons', f))]))

let problems = 0
const fail = (where: string, msg: string) => { problems++; console.log(`  ✗ ${where}: ${msg}`) }

const content = parseContent({ lessonFiles, bosses: read('bosses.json'), negotiations: read('negotiations.json'), empire: read('empire.json'), plan: read('plan.json'), ranks: read('ranks.json'), offers: read('offers.json'), skills: read('skills.json'), glossary: read('glossary.json'), changelog: read('changelog.json'), sandbox: read('sandbox.json'), exam: read('exam.json') })
const base = baseScope(content.offers)
const WEEKS = 12

console.log('Офферы: прибыль с продажи / потолок клиента / заявки / клика')
for (const o of content.offers) { const e = offerEconomy(o); console.log(`  ${o.id} ${o.name}: ${Math.round(e.profit)} / ${Math.round(e.maxCac)} / ${Math.round(e.maxCpl)} / ${Math.round(e.maxCpc)} ₸`) }

function checkText(where: string, text: string, scope: Scope) {
  const out = render(text, scope)
  if (hasBrokenTemplate(out)) fail(where, `шаблон не раскрылся: ${out}`)
}
function checkTable(where: string, table: Table, scope: Scope) {
  try {
    const g = resolveTable(table, scope)
    for (const row of g) for (const cell of row) if (typeof cell === 'string' && hasBrokenTemplate(cell)) fail(where, `ячейка: ${cell}`)
  } catch (e) { fail(where, `таблица: ${(e as Error).message}`) }
}
function checkExercise(where: string, ex: Exercise, scope0: Scope, mode: 'guided' | 'solo') {
  let scope: Scope
  try { scope = exerciseScope(scope0, ex) } catch (e) { fail(where, `inputs: ${(e as Error).message}`); return }
  checkText(`${where}.prompt`, ex.prompt, scope)
  ex.hints.forEach((h, i) => checkText(`${where}.hint${i}`, h, scope))
  if (ex.choice) {
    ex.choice.options.forEach((o, i) => { checkText(`${where}.opt${i}`, o.text, scope); checkText(`${where}.why${i}`, o.why, scope) })
    return
  }
  if (ex.textCheck) {
    const sample = render(ex.textCheck.sample, scope)
    const issues = checkAd(sample, ex.textCheck)
    if (issues.length) fail(where, `эталон объявления не проходит: ${issues.map((x) => x.text).join(' ')}`)
    return
  }
  if (ex.sheet) {
    const grid = resolveTable(ex.sheet.grid, scope)
    const exp = expectedValues(grid, ex.sheet)
    let g = grid
    for (const t of ex.sheet.targets) {
      g = setCell(g, t.cell, t.solution)
      const v = checkTarget(g, t.cell, exp[t.cell], t.mustInclude)
      if (!v.ok) fail(where, `эталон ${t.cell} ${t.solution} не проходит проверку (${v.reason})`)
    }
    console.log(`  ${where}: ${ex.sheet.targets.map((t) => `${t.cell}=${typeof exp[t.cell] === 'number' ? Math.round((exp[t.cell] as number) * 100) / 100 : exp[t.cell]}`).join(', ')}`)
    return
  }
  const parts: string[] = []
  for (const s of checkSteps(ex, mode)) {
    try {
      const v = evalNum(s.formula, scope)
      parts.push(`${s.label}: ${fmtUnit(v, s.unit)}`)
      if (s.hint) checkText(`${where}.step.hint`, s.hint, scope)
    } catch (e) { fail(where, `${s.label}: ${(e as Error).message}`) }
  }
  if (ex.report) {
    try {
      const correct = evalNum(ex.answerFormula!, scope)
      const rs = { ...scope, correct, answer: correct * 1.1, diff: correct * 0.1 }
      if (ex.report.ok) checkText(`${where}.report.ok`, ex.report.ok, rs)
      if (ex.report.off) checkText(`${where}.report.off`, ex.report.off, rs)
    } catch (e) { fail(where, `report: ${(e as Error).message}`) }
  }
  console.log(`  ${where}: ${parts.join(' · ')}`)
}

for (const w of content.weeks) {
  if (!w.lessonIds.length && !w.bossId) continue
  console.log(`\nНеделя ${w.n}: ${w.title}`)
  for (const id of w.lessonIds) {
    const l = content.lessons[id]
    if (l.week !== w.n) fail(id, `week=${l.week}, а в плане неделя ${w.n}`)
    let scope: Scope
    try { scope = withVars(base, l.vars) } catch (e) { fail(id, `vars: ${(e as Error).message}`); continue }
    checkText(`${id}.why`, l.why, scope)
    if (l.video?.question) l.video.question.choice.options.forEach((o, i) => checkText(`${id}.video.opt${i}`, o.why, scope))
    l.demo.forEach((d, i) => { checkText(`${id}.demo${i}`, d.text, scope); if (d.table) checkTable(`${id}.demo${i}`, d.table, scope) })
    if (l.analogy) checkText(`${id}.analogy`, l.analogy, scope)
    checkExercise(`${id}.guided`, l.guided, scope, 'guided')
    checkExercise(`${id}.solo`, l.solo, scope, 'solo')
  }
  if (w.bossId) {
    const b = content.bosses[w.bossId]
    for (let run = 0; run < 20; run++) {
      const vars = run === 0 ? withVars(base, b.vars) : jitterVars(withVars(base, b.vars), b.jitter)
      const tag = run === 0 ? `${b.id}` : `${b.id}#${run}`
      checkText(`${tag}.story`, b.story, vars)
      if (b.table) checkTable(`${tag}.table`, b.table, vars)
      b.rounds.forEach((r, i) => {
        if (run === 0) checkExercise(`${tag}.round${i + 1}`, r, vars, 'solo')
        else if (r.answerFormula) { try { evalNum(r.answerFormula, exerciseScope(vars, r)) } catch (e) { fail(tag, (e as Error).message) } }
      })
    }
  }
}

// ---------- Переговоры: полный перебор состояний ----------
for (const n of Object.values(content.negotiations)) {
  console.log(`\nПереговоры ${n.id}: ${n.title} (${n.nodes.length} узлов)`)
  const nodes = Object.fromEntries(n.nodes.map((x) => [x.id, x]))
  const sc0 = negScope(n, base)
  checkText(`${n.id}.intro`, n.intro, sc0)
  for (const node of n.nodes) {
    checkText(`${n.id}.${node.id}`, node.npcLine, sc0)
    node.options.forEach((o, i) => checkText(`${n.id}.${node.id}.opt${i}`, o.text, sc0))
  }
  // все узлы достижимы со старта
  const seenNodes = new Set<string>([n.start])
  const q = [n.start]
  while (q.length) for (const o of nodes[q.shift()!].options) if (!o.next.startsWith('$') && !seenNodes.has(o.next)) { seenNodes.add(o.next); q.push(o.next) }
  for (const node of n.nodes) if (!seenNodes.has(node.id)) fail(n.id, `узел ${node.id} недостижим`)

  // перебор всех состояний: каждый путь должен заканчиваться (нет вечных циклов)
  const key = (s: NegState) => `${s.node}|${s.discount}|${s.loyalty}|${s.patience}|${s.cold}`
  const onStack = new Set<string>(), done = new Set<string>()
  const ends: NegState[] = []
  let loop = false
  const dfs = (s: NegState) => {
    if (s.end) { ends.push(s); return }
    const k = key(s)
    if (onStack.has(k)) { loop = true; return }
    if (done.has(k)) return
    onStack.add(k)
    for (const o of nodes[s.node].options) dfs(choose(n, s, o))
    onStack.delete(k); done.add(k)
  }
  dfs(startNeg(n))
  if (loop) fail(n.id, 'есть маршрут, который никогда не заканчивается')

  const outs = ends.map((s) => ({ s, o: outcome(n, s, base) }))
  const byEnd: Record<string, number> = {}
  for (const { s } of outs) byEnd[s.end!] = (byEnd[s.end!] ?? 0) + 1
  const goodDeals = outs.filter(({ s }) => s.end === 'deal' && s.loyalty >= n.coldBelow)
  const badDeals = outs.filter(({ s }) => s.end === 'deal' && s.loyalty < n.coldBelow)
  const best = goodDeals.reduce((m, x) => (x.o.saving > m.o.saving ? x : m), goodDeals[0])
  const worstPressure = badDeals.reduce((m, x) => (x.s.discount > m.s.discount ? x : m), badDeals[0])
  const be = sc0.target as number | undefined
  console.log(`  исходов: ${outs.length} — ${JSON.stringify(byEnd)}`)
  if (best) console.log(`  лучшая сделка с отношениями: скидка ${best.s.discount}%, цена ${best.o.dealUnit} ₸, лояльность ${best.s.loyalty}, экономия за ${n.orders} размещения ${best.o.saving} ₸ (потолок ${best.o.bestSaving} ₸)`)
  if (worstPressure) console.log(`  давление: скидка ${worstPressure.s.discount}%, лояльность ${worstPressure.s.loyalty}, итог за ${n.orders} размещения ${worstPressure.o.saving} ₸`)
  if (be !== undefined) {
    const reach = goodDeals.filter((x) => (x.o.dealUnit ?? Infinity) <= be).length
    console.log(`  целевая цена ${Math.round(be)} ₸: достигают ${reach} из ${goodDeals.length} сделок с отношениями`)
    if (!reach) fail(n.id, 'ни одна честная сделка не достигает целевой цены')
  }
  if (!goodDeals.length) fail(n.id, 'нет ни одной сделки с сохранёнными отношениями')
  if (!badDeals.length) fail(n.id, 'давление нигде не ведёт к сделке с холодным партнёром')
  if (best && worstPressure && worstPressure.o.saving >= best.o.saving) fail(n.id, 'давление выгоднее влияния — урок перевёрнут')
  if (!outs.some(({ s }) => s.end === 'left' || s.end === 'walkout')) fail(n.id, 'партнёр ни на одном пути не уходит сам')
}

// ---------- Навыки Арсенала ----------
{
  console.log('\nНавыки Арсенала:')
  const seen = new Map<number, string>()
  for (const sk of content.skills) {
    for (const k of sk.weeks) {
      if (!content.weeks.some((w) => (w.key ?? w.n) === k)) fail(sk.id, `в плане нет недели с ключом ${k}`)
      if (seen.has(k)) fail(sk.id, `неделя ${k} уже входит в навык «${seen.get(k)}»`)
      seen.set(k, sk.id)
    }
    const lessons = sk.weeks.flatMap((k) => content.weeks.find((w) => (w.key ?? w.n) === k)?.lessonIds ?? []).length
    console.log(`  ${sk.title}: недель ${sk.weeks.length}, уроков ${lessons}`)
  }
  for (const w of content.weeks) if (!seen.has(w.key ?? w.n)) fail('навыки', `неделя ${w.n} не входит ни в один навык`)
  for (const b of content.empire.buildings)
    for (const bs of b.skills) if (!bs.weeks.every((k) => seen.has(k))) fail(b.id, `навык постройки «${bs.title}» ссылается на неделю вне навыков`)
}

// ---------- Империя: экономика построек и соперник ----------
{
  const curve = rivalCurve(content)
  console.log(`\nСоперник «${content.empire.rival.name}»: XP к неделям 3/6/9/12 — ${[3, 6, 9, 12].map((w) => curve[w]).join(' / ')}`)
  // Капитал игрока, идущего ровно по плану: уроки без подсказок + боссы + контракты (типичная неделя без контента — как неделя 1)
  const capByWeek = [0]
  for (let n = 1; n <= WEEKS; n++) {
    const w = content.weeks.find((x) => x.n === n)
    const ls = w?.lessonIds.map((id) => content.lessons[id]) ?? []
    const boss = w?.bossId ? content.bosses[w.bossId] : undefined
    capByWeek.push(capByWeek[n - 1] + (ls.length ? ls.reduce((s, l) => s + l.reward.capital, 0) : 500) + (boss ? boss.reward.capital : w?.bossTitle !== '—' ? 300 : 0) + 500)
  }
  let spent = 0
  for (const b of content.empire.buildings) {
    for (const s of b.skills) for (const k of s.weeks) if (!content.weeks.some((w) => (w.key ?? w.n) === k)) fail(b.id, `навык «${s.title}»: в плане нет недели с ключом ${k}`)
  }
  for (const b of [...content.empire.buildings].sort((a, z) => a.cost - z.cost)) {
    if (!b.cost) continue
    const rank = content.ranks.find((r) => r.n === b.minRank)!
    const rankWeek = parseInt(rank.weeks, 10)
    const affordWeek = capByWeek.findIndex((c) => c - spent >= b.cost)
    spent += b.cost
    const when = Math.max(rankWeek, affordWeek)
    console.log(`  ${b.title}: ${b.cost} ₸, титул «${rank.title}» (с недели ${rankWeek}) → по плану доступна с недели ${affordWeek < 0 ? '—' : when}`)
    if (affordWeek < 0) fail(b.id, 'по плану на неё никогда не хватит Капитала')
    else if (when > WEEKS) fail(b.id, 'доступна только после последней недели')
  }
  console.log(`  Капитал за ${WEEKS} недель по плану: ${capByWeek[WEEKS]} ₸, все постройки: ${spent} ₸`)
  const scheduled = content.weeks.filter((w) => !w.bonus)
  if (scheduled.length !== WEEKS) fail('план', `недель ${scheduled.length} без бонусных, ожидается ${WEEKS}`)
  if (content.weeks.some((w) => w.bonus && w.n <= WEEKS)) fail('план', 'бонусные недели стоят после основных')
  for (const w of content.weeks) if (!w.contract.rubric) fail(`неделя ${w.n}`, 'у контракта нет критериев проверки (contract.rubric)')
  for (const r of content.ranks) for (const k of r.promoteWhen.contracts) if (!content.weeks.some((w) => (w.key ?? w.n) === k)) fail(`титул ${r.n}`, `контракт ссылается на неделю с ключом ${k}, её нет в плане`)
}

console.log('Песочница: цена клиента за неделю (лучшая связка / стартовый бюджет, зерно 1…20)')
if (new Set(content.sandbox.map((s) => s.title)).size !== content.sandbox.length) fail('песочница', 'повторяются названия проектов')
for (const s of content.sandbox) {
  for (const list of [s.audiences, s.creatives, s.offers]) if (new Set(list.map((x) => x.id)).size !== list.length) fail(`песочница ${s.id}`, 'повторяются id вариантов')
  const e = briefEconomy(scenarioBrief(s))
  const results: number[] = []
  for (const a of s.audiences) for (const c of s.creatives) for (const o of s.offers) {
    let spend = 0
    let sales = 0
    for (let seed = 1; seed <= 20; seed++) {
      let run: Run = { scenario: s.id, seed, days: [] }
      for (let i = 0; i < SANDBOX_DAYS; i++) run = playDay(s, run, { audience: a.id, creative: c.id, offer: o.id, budget: s.budgets[1] })
      const t = totals(run.days)
      spend += t.spend
      sales += t.sales
    }
    results.push(sales ? spend / sales : Infinity)
  }
  const best = Math.min(...results)
  const good = results.filter((x) => x <= e.targetCac).length
  const bad = results.filter((x) => x > e.maxCac).length
  console.log(`  ${s.id}: лучшая ${Math.round(best)} ₸ (цель ${Math.round(e.targetCac)}, потолок ${Math.round(e.maxCac)}); в цели ${good} из ${results.length}, убыточных ${bad}`)
  if (!good) fail(`песочница ${s.id}`, 'ни одна связка не достигает целевой цены клиента')
  if (bad < results.length / 2) fail(`песочница ${s.id}`, 'убыточных связок меньше половины: выбирать нечего')
}

console.log('\nИтоговый экзамен:')
{
  const { questions, perSkill } = content.exam
  for (const skill of SkillSchema.options) {
    const n = questions.filter((q) => q.skill === skill).length
    // меньше двойного набора — пересдача повторит те же вопросы
    if (n < perSkill * 2) fail('экзамен', `навык ${skill}: вопросов ${n}, нужно хотя бы ${perSkill * 2}`)
  }
  for (const q of questions) checkExercise(`экзамен ${q.id}`, q, base, 'solo')
  console.log(`  вопросов ${questions.length}, в попытке ${perSkill * SkillSchema.options.length}`)
}

console.log(problems ? `\n✗ Проблем: ${problems}` : '\n✓ Контент в порядке')
process.exit(problems ? 1 : 0)

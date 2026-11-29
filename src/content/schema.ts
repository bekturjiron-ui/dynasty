import { z } from 'zod'

/** Ячейка таблицы: число, текст, «$выражение» (значение из контекста), «=формула», «12%», шаблон «{{…}}». */
export const CellSchema = z.union([z.string(), z.number(), z.null()])
export const TableSchema = z.array(z.array(CellSchema))

export const UnitSchema = z.enum(['tg', 'pct', 'num'])

export const SheetTargetSchema = z.object({
  cell: z.string().regex(/^[A-E][1-5]$/),
  solution: z.string().startsWith('='),
  label: z.string(),
  mustInclude: z.array(z.string()).optional(),
})

export const SheetTaskSchema = z.object({
  grid: TableSchema.refine((g) => g.length <= 5 && g.every((r) => r.length <= 5), 'Тренажёр — максимум 5×5'),
  targets: z.array(SheetTargetSchema).min(1),
})

export const StepSchema = z.object({
  label: z.string(),
  formula: z.string(),
  unit: UnitSchema.optional(),
  hint: z.string().optional(),
})

/** Вариант ответа: why показывается после выбора — это «доклад советника». */
export const ChoiceOptionSchema = z.object({ text: z.string(), correct: z.boolean().default(false), why: z.string() })
export const ChoiceSchema = z.object({ options: z.array(ChoiceOptionSchema).min(2).max(5) })
  .refine((c) => c.options.filter((o) => o.correct).length === 1, 'Нужен ровно один верный вариант')

export const AdRuleSchema = z.enum(['caps', 'exclaim', 'guarantee', 'personal', 'informal', 'spaces'])
/** Игрок пишет объявление; проверка — длина, правила площадки и обязательные слова. sample — эталон, его гоняет валидатор. */
export const TextCheckSchema = z.object({
  maxLength: z.number().int().positive().default(160),
  minLength: z.number().int().min(1).default(40),
  rules: z.array(AdRuleSchema).default(['caps', 'exclaim', 'guarantee', 'personal', 'informal', 'spaces']),
  /** Каждая группа: должно встретиться хотя бы одно слово */
  mustInclude: z.array(z.object({ label: z.string(), any: z.array(z.string()).min(1) })).default([]),
  placeholder: z.string().optional(),
  sample: z.string(),
})

export const ExerciseSchema = z
  .object({
    prompt: z.string(),
    /** Число или выражение над базовым контекстом: "p2.price", "fee", "worst.cost+worst.inbound" */
    inputs: z.record(z.string(), z.union([z.number(), z.string()])).default({}),
    steps: z.array(StepSchema).optional(),
    answerFormula: z.string().optional(),
    unit: UnitSchema.default('tg'),
    tolerance: z.number().min(0).max(0.2).default(0.01),
    hints: z.array(z.string()).default([]),
    sheet: SheetTaskSchema.optional(),
    choice: ChoiceSchema.optional(),
    textCheck: TextCheckSchema.optional(),
    /** Шаблоны доклада советника; доступны answer, correct, diff */
    report: z.object({ ok: z.string().optional(), off: z.string().optional() }).optional(),
  })
  .refine((e) => e.sheet || e.answerFormula || e.choice || e.textCheck, 'Нужен answerFormula, sheet, choice или textCheck')

export const DemoStepSchema = z.object({
  text: z.string(),
  table: TableSchema.optional(),
  highlight: z.array(z.string()).optional(),
})

export const SkillSchema = z.enum(['basics', 'audience', 'economics', 'creative', 'meta', 'telegram', 'analytics', 'launch'])

/** Вопрос итогового экзамена: обычное задание плюс навык, который он проверяет. */
export const ExamQuestionSchema = ExerciseSchema.safeExtend({ id: z.string().min(1), skill: SkillSchema })
export const ExamSchema = z.object({
  /** Порог сдачи, % */
  passPct: z.number().int().min(1).max(100),
  /** Сколько вопросов каждого навыка попадает в одну попытку */
  perSkill: z.number().int().min(1),
  /** Награда — только за первую сдачу */
  reward: z.object({ capital: z.number().min(0), xp: z.number().min(0) }),
  questions: z.array(ExamQuestionSchema),
})
export type Exam = z.infer<typeof ExamSchema>
export type ExamQuestion = z.infer<typeof ExamQuestionSchema>
export type SkillId = z.infer<typeof SkillSchema>

/** Вставка с YouTube: отрезок открытого урока. Без сети урок проходится по тексту. */
export const VideoSchema = z.object({
  youtubeId: z.string().regex(/^[\w-]{11}$/),
  title: z.string(),
  channel: z.string().optional(),
  /** Начало и конец отрезка, секунды */
  start: z.number().int().min(0),
  end: z.number().int().positive(),
  /** На что смотреть в отрезке */
  focus: z.string(),
  question: z.object({ prompt: z.string(), choice: ChoiceSchema }).optional(),
}).refine((v) => v.end > v.start, 'Конец отрезка раньше начала')

export const LessonSchema = z.object({
  id: z.string().regex(/^t\d{2}-l\d+$/),
  week: z.number().int().min(1),
  skill: SkillSchema,
  title: z.string(),
  why: z.string(),
  /** Переменные урока для демо-текстов (выражения над базовым контекстом) */
  vars: z.record(z.string(), z.union([z.number(), z.string()])).default({}),
  video: VideoSchema.optional(),
  demo: z.array(DemoStepSchema).min(1),
  analogy: z.string().optional(),
  guided: ExerciseSchema,
  solo: ExerciseSchema,
  arsenalCard: z.object({ title: z.string(), body: z.string() }),
  reward: z.object({ capital: z.number(), xp: z.number() }),
})

export const BossSchema = z.object({
  id: z.string(),
  week: z.number().int(),
  title: z.string(),
  story: z.string(),
  vars: z.record(z.string(), z.union([z.number(), z.string()])).default({}),
  /** Какие переменные случайно меняются при перезапуске */
  jitter: z.array(z.string()).default([]),
  table: TableSchema.optional(),
  rounds: z.array(ExerciseSchema).min(1),
  lives: z.literal(3).default(3),
  reward: z.object({ capital: z.number(), xp: z.number() }),
})

export const ProofSchema = z.enum(['checkbox', 'number', 'photo'])

// ---------- Переговоры ----------
/** effect.price — сколько процентных пунктов скидки даёт реплика; loyalty/patience — сдвиг шкал 0…100 */
export const NegOptionSchema = z.object({
  text: z.string(),
  tactic: z.enum(['pressure', 'influence', 'info', 'neutral']).default('neutral'),
  effect: z.object({ price: z.number().default(0), loyalty: z.number().default(0), patience: z.number().default(0) }),
  /** id следующего узла, либо «$deal» (сделка по текущей цене) / «$walk» (игрок уходит без сделки) */
  next: z.string(),
})
export const NegotiationNodeSchema = z.object({
  id: z.string(),
  npcLine: z.string(),
  options: z.array(NegOptionSchema).min(1).max(4),
})
export const NegotiationSchema = z.object({
  id: z.string(),
  week: z.number().int(),
  title: z.string(),
  intro: z.string(),
  /** С кем договариваемся: блогер, партнёр, подрядчик */
  partner: z.object({ name: z.string(), company: z.string(), role: z.string() }),
  vars: z.record(z.string(), z.union([z.number(), z.string()])).default({}),
  /** Цена за единицу на старте, ₸ (выражение) */
  startPrice: z.union([z.number(), z.string()]),
  /** Скрытый потолок скидки партнёра, % */
  maxDiscountPct: z.number().min(0).max(50),
  /** Единиц в одном размещении и сколько размещений считать в итоге */
  volume: z.number().int().positive(),
  orders: z.number().int().min(1).default(3),
  loyalty: z.number().min(0).max(100).default(60),
  patience: z.number().min(0).max(100).default(100),
  /** Ниже этой лояльности партнёр «холодеет»; если не потеплело за 2 хода — уходит */
  coldBelow: z.number().default(35),
  /** Во сколько раз дороже обходится замена ушедшего партнёра */
  replacementMarkup: z.number().default(1.05),
  start: z.string(),
  nodes: z.array(NegotiationNodeSchema).min(12),
  reward: z.object({ xp: z.number(), influence: z.number() }),
})

// ---------- Империя ----------
/** Навык, который «питает» постройку: weeks — постоянные ключи недель плана (Week.key), прогресс считается по их урокам */
export const BuildingSkillSchema = z.object({ title: z.string(), weeks: z.array(z.number().int()).min(1) })
export const BuildingSchema = z.object({
  id: z.string(),
  title: z.string(),
  /** Цена в Капитале; 0 — есть с самого начала */
  cost: z.number().min(0),
  /** Минимальный титул: статус не покупается одним Капиталом */
  minRank: z.number().int().min(1),
  /** Позиция на карте (viewBox 360×300) */
  x: z.number(),
  y: z.number(),
  kind: z.enum(['shop', 'warehouse', 'office', 'house', 'exchange', 'bank']),
  text: z.string(),
  skills: z.array(BuildingSkillSchema).min(1),
})
export const EmpireSchema = z.object({
  rival: z.object({ name: z.string(), motto: z.string(), news: z.array(z.object({ week: z.number().int(), text: z.string() })) }),
  buildings: z.array(BuildingSchema).min(1),
})
/** Навык для Арсенала: группа недель плана (Week.key), по урокам которых считается уровень */
export const ArsenalSkillSchema = z.object({
  id: z.string(),
  title: z.string(),
  group: z.enum(['base', 'creative', 'meta', 'telegram', 'data']),
  icon: z.enum(['formula', 'unit', 'box', 'tag', 'chart', 'card', 'megaphone', 'star', 'handshake', 'crown', 'briefcase']),
  tagline: z.string(),
  description: z.string(),
  outcomes: z.array(z.string()).min(2),
  weeks: z.array(z.number().int()).min(1),
})
export type ArsenalSkill = z.infer<typeof ArsenalSkillSchema>
export type Building = z.infer<typeof BuildingSchema>
export type Empire = z.infer<typeof EmpireSchema>

/** Термин словаря: кликабельное слово/аббревиатура в текстах курса. */
export const TermCategorySchema = z.enum(['metrics', 'meta', 'telegram', 'creative', 'analytics', 'basics'])
export const TermSchema = z.object({
  id: z.string().min(1),
  term: z.string().min(1),
  aliases: z.array(z.string().min(1)).optional(),
  full: z.string().min(1),
  ru: z.string().min(1),
  meaning: z.string().min(1),
  formula: z.string().optional(),
  category: TermCategorySchema,
})
export type TermCategory = z.infer<typeof TermCategorySchema>
export type Term = z.infer<typeof TermSchema>

/** Запись об обновлении приложения: первая запись в content/changelog.json — текущая версия. */
export const ReleaseSchema = z.object({
  version: z.string().regex(/^\d+\.\d+[a-z]?$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().min(1),
  changes: z.array(z.string().min(1)).min(1),
})
export type Release = z.infer<typeof ReleaseSchema>

const share = z.number().gt(0).lt(1)
const choiceItem = { id: z.string().min(1), title: z.string(), note: z.string() }
/** Сценарий песочницы: бриф проекта и варианты кампании со скрытыми коэффициентами (content/sandbox.json). */
export const ScenarioSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  story: z.string(),
  avgCheck: z.number().positive(),
  marginPct: z.number().positive().max(100),
  leadToSalePct: z.number().positive().max(100),
  targetCacPct: z.number().positive().max(100),
  /** Бюджеты в день, ₸; второй — базовый: выше него показы дорожают */
  budgets: z.array(z.number().positive()).min(2).max(4),
  /** cpm — ₸ за 1000 показов, ctrK и crK — поправки к клику и заявке, size — сколько людей в аудитории */
  audiences: z.array(z.object({ ...choiceItem, cpm: z.number().positive(), ctrK: z.number().positive(), crK: z.number().positive(), size: z.number().positive() })).min(2),
  creatives: z.array(z.object({ ...choiceItem, ctr: share, crK: z.number().positive() })).min(2),
  /** cr — клик → заявка, saleK — поправка к доле продаж из заявок */
  offers: z.array(z.object({ ...choiceItem, cr: share, saleK: z.number().positive() })).min(2),
  reward: z.object({ xp: z.number().min(0).max(1000) }),
})
export type Scenario = z.infer<typeof ScenarioSchema>

/** Своя миссия наставника: привязана к неделе по её постоянному key. */
export const MissionSchema = z.object({
  id: z.string().min(1),
  weekKey: z.number().int(),
  title: z.string().min(1),
  description: z.string().default(''),
  check: z.enum(['number', 'checkbox', 'photo']),
  numberLabel: z.string().optional(),
  reward: z.object({ xp: z.number().min(0).max(1000), capital: z.number().min(0).max(5000) }),
})
export type Mission = z.infer<typeof MissionSchema>

export const WeekSchema = z.object({
  /** Позиция в плане (1…N). Меняется при перестановке. */
  n: z.number().int().min(1),
  /** Постоянный ключ недели (исходный номер). К нему привязаны контракты и условия титулов. */
  key: z.number().int().optional(),
  /** Дедлайн недели, YYYY-MM-DD. Нет — считается от даты старта. */
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  act: z.string(),
  title: z.string(),
  /** Бонусная неделя: вне графика, дедлайнов, соперника и обязательных шагов проекта. */
  bonus: z.boolean().optional(),
  lessonIds: z.array(z.string()).default([]),
  bossId: z.string().optional(),
  negotiationId: z.string().optional(),
  bossTitle: z.string(),
  contract: z.object({
    text: z.string(),
    proof: ProofSchema,
    numberLabel: z.string().optional(),
    /** Название шага сквозного проекта («Карта ЦА»). Нет — показывается только текст. */
    title: z.string().optional(),
    /** Что именно сделать: короткие шаги в живом кабинете. */
    steps: z.array(z.string()).default([]),
    /** Что из этого шага идёт в итоговый кейс. */
    deliverable: z.string().optional(),
    /** Критерии проверки домашки: самопроверка и разбор наставника. Обязательны в базовом плане (npm run validate),
     *  необязательны в схеме: свои недели наставника и старые правки плана их не имеют. */
    rubric: z.object({ criteria: z.array(z.string()).min(2), pitfalls: z.array(z.string()).default([]), example: z.string().optional() }).optional(),
  }),
  resource: z
    .object({ title: z.string(), url: z.string().optional(), kind: z.enum(['course', 'guide', 'video', 'book', 'practice']) })
    .optional(),
})

/** Учебный оффер: вымышленный проект с экономикой одной продажи. В формулах — o1…oN. */
export const OfferSchema = z.object({
  id: z.string().regex(/^o\d+$/),
  name: z.string(),
  short: z.string().optional(),
  kind: z.enum(['product', 'service', 'project']),
  /** Средний чек, ₸ */
  price: z.number().positive(),
  /** Маржинальность, доля (0.55 = 55%) */
  margin: z.number().gt(0).lt(1),
  /** Конверсия клика в заявку, доля */
  clickToLead: z.number().gt(0).lt(1),
  /** Конверсия заявки в продажу, доля */
  leadToSale: z.number().gt(0).lte(1),
})

export const RankSchema = z.object({
  n: z.number().int(),
  title: z.string(),
  weeks: z.string(),
  requirement: z.string(),
  /** Контракты недель, после которых открывается следующий титул */
  promoteWhen: z.object({ contracts: z.array(z.number().int()) }),
})

export const OffersFileSchema = z.object({ demo: z.boolean().default(false), offers: z.array(OfferSchema).min(3) })

export type Cell = z.infer<typeof CellSchema>
export type Table = z.infer<typeof TableSchema>
export type Exercise = z.infer<typeof ExerciseSchema>
export type DemoStep = z.infer<typeof DemoStepSchema>
export type Lesson = z.infer<typeof LessonSchema>
export type Boss = z.infer<typeof BossSchema>
export type Week = z.infer<typeof WeekSchema>
export type Offer = z.infer<typeof OfferSchema>
export type Choice = z.infer<typeof ChoiceSchema>
export type TextCheck = z.infer<typeof TextCheckSchema>
export type AdRule = z.infer<typeof AdRuleSchema>
export type Video = z.infer<typeof VideoSchema>
export type Rank = z.infer<typeof RankSchema>
export type Step = z.infer<typeof StepSchema>
export type SheetTask = z.infer<typeof SheetTaskSchema>
export type Negotiation = z.infer<typeof NegotiationSchema>
export type NegotiationNode = z.infer<typeof NegotiationNodeSchema>
export type NegOption = z.infer<typeof NegOptionSchema>

export type Content = {
  lessons: Record<string, Lesson>
  bosses: Record<string, Boss>
  negotiations: Record<string, Negotiation>
  empire: Empire
  weeks: Week[]
  /** Свои миссии наставника (из правок плана) */
  missions: Mission[]
  ranks: Rank[]
  offers: Offer[]
  skills: ArsenalSkill[]
  glossary: Term[]
  changelog: Release[]
  sandbox: Scenario[]
  exam: Exam
}

/** Разбирает и проверяет сырые JSON-файлы контента. Бросает понятную ошибку. */
export function parseContent(raw: {
  lessonFiles: Record<string, unknown>
  bosses: unknown
  negotiations?: unknown
  empire?: unknown
  plan: unknown
  ranks: unknown
  offers: unknown
  skills?: unknown
  glossary?: unknown
  changelog?: unknown
  sandbox?: unknown
  exam: unknown
}): Content {
  const lessons: Record<string, Lesson> = {}
  for (const [file, data] of Object.entries(raw.lessonFiles)) {
    const arr = z.array(LessonSchema).safeParse(data)
    if (!arr.success) throw new Error(`${file}: ${z.prettifyError(arr.error)}`)
    for (const l of arr.data) {
      if (lessons[l.id]) throw new Error(`Урок ${l.id} встречается дважды`)
      lessons[l.id] = l
    }
  }
  const bossArr = z.array(BossSchema).parse(raw.bosses)
  const bosses = Object.fromEntries(bossArr.map((b) => [b.id, b]))
  const weeks = z.array(WeekSchema).parse(raw.plan).sort((a, b) => a.n - b.n).map((w) => ({ ...w, key: w.key ?? w.n }))
  const ranks = z.array(RankSchema).parse(raw.ranks).sort((a, b) => a.n - b.n)
  const offerFile = OffersFileSchema.parse(raw.offers)

  const negArr = z.array(NegotiationSchema).parse(raw.negotiations ?? [])
  const negotiations = Object.fromEntries(negArr.map((n) => [n.id, n]))
  for (const n of negArr) {
    const ids = new Set(n.nodes.map((x) => x.id))
    if (ids.size !== n.nodes.length) throw new Error(`Переговоры ${n.id}: повторяются id узлов`)
    if (!ids.has(n.start)) throw new Error(`Переговоры ${n.id}: нет стартового узла ${n.start}`)
    for (const node of n.nodes)
      for (const o of node.options)
        if (!o.next.startsWith('$') && !ids.has(o.next)) throw new Error(`Переговоры ${n.id}, узел ${node.id}: ведёт в несуществующий «${o.next}»`)
        else if (o.next.startsWith('$') && o.next !== '$deal' && o.next !== '$walk') throw new Error(`Переговоры ${n.id}: странный конец «${o.next}»`)
  }

  for (const w of weeks) {
    for (const id of w.lessonIds) if (!lessons[id]) throw new Error(`Неделя ${w.n}: нет урока ${id}`)
    if (w.bossId && !bosses[w.bossId]) throw new Error(`Неделя ${w.n}: нет босса ${w.bossId}`)
    if (w.negotiationId && !negotiations[w.negotiationId]) throw new Error(`Неделя ${w.n}: нет переговоров ${w.negotiationId}`)
  }
  const empire = EmpireSchema.parse(raw.empire ?? { rival: { name: 'Соперник', motto: '', news: [] }, buildings: [{ id: 'lavka', title: 'Лавка', cost: 0, minRank: 1, x: 70, y: 230, kind: 'shop', text: '' }] })
  const bIds = new Set(empire.buildings.map((b) => b.id))
  if (bIds.size !== empire.buildings.length) throw new Error('Империя: повторяются id построек')
  for (const b of empire.buildings)
    if (!ranks.some((r) => r.n === b.minRank)) throw new Error(`Постройка ${b.id}: нет титула ${b.minRank}`)

  const skills = z.array(ArsenalSkillSchema).parse(raw.skills ?? [])
  if (new Set(skills.map((s) => s.id)).size !== skills.length) throw new Error('Навыки: повторяются id')
  const glossary = z.array(TermSchema).parse(raw.glossary ?? [])
  if (new Set(glossary.map((t) => t.id)).size !== glossary.length) throw new Error('Словарь: повторяются id терминов')
  const changelog = z.array(ReleaseSchema).parse(raw.changelog ?? [])
  if (new Set(changelog.map((r) => r.version)).size !== changelog.length) throw new Error('Версии: повторяются номера версий в changelog.json')
  const sandbox = z.array(ScenarioSchema).parse(raw.sandbox ?? [])
  if (new Set(sandbox.map((s) => s.id)).size !== sandbox.length) throw new Error('Песочница: повторяются id сценариев')
  const exam = ExamSchema.parse(raw.exam)
  if (new Set(exam.questions.map((q) => q.id)).size !== exam.questions.length) throw new Error('Экзамен: повторяются id вопросов')
  return { exam, sandbox, lessons, bosses, negotiations, empire, weeks, missions: [], ranks, offers: offerFile.offers, skills, glossary, changelog }
}

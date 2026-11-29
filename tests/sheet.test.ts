import { describe, expect, it } from 'vitest'
import { checkTarget, setCell } from '../src/content/sheetCheck'
import { displayCell, evalFormula, formulaRefs, NOT_FOUND, type Grid } from '../src/lib/sheet'

const grid: Grid = [
  ['Канал', 'Расход', 'Заявки', 'Статус'],
  ['Meta', 120000, 40, 'ок'],
  ['Telegram', 30000, 10, 'стоп'],
  ['2ГИС', 15000, 0, 'ок'],
]
const run = (f: string, g: Grid = grid) => evalFormula(f, g)

describe('формулы тренажёра', () => {
  it('считает русские функции и диапазоны', () => {
    expect(run('=СУММ(B2:B4)')).toBe(165000)
    expect(run('=СРЗНАЧ(C2:C3)')).toBe(25)
    expect(run('=B2/C2')).toBe(3000)
    expect(run('=МАКС(B2:B4)-МИН(B2:B4)')).toBe(105000)
    expect(run('=СЧЁТ(C2:C4)')).toBe(3)
  })

  it('понимает дробную запятую и точку с запятой', () => {
    expect(run('=СУММ(B2:B4)*1,2')).toBeCloseTo(198000)
    expect(run('=ОКРУГЛ(B3/7;2)')).toBeCloseTo(4285.71)
    expect(run('=B2*10%')).toBeCloseTo(12000)
  })

  it('считает степень как Excel', () => {
    expect(run('=-2^2')).toBe(4)
    expect(run('=2^3^2')).toBe(64)
  })

  it('работает с условиями и текстом, в том числе с кавычками iPhone', () => {
    expect(run('=ЕСЛИ(C2>20;"растить";"ждать")')).toBe('растить')
    expect(run('=ЕСЛИ(D3=«СТОП»;1;0)')).toBe(1)
    expect(run('=СЧЁТЕСЛИ(D2:D4;"ок")')).toBe(2)
    expect(run('=СУММЕСЛИ(C2:C4;">0";B2:B4)')).toBe(150000)
  })

  it('ищет по таблице: ВПР и ПРОСМОТРХ', () => {
    expect(run('=ВПР("telegram";A2:C4;2;0)')).toBe(30000)
    expect(run('=ПРОСМОТРХ("2ГИС";A2:A4;C2:C4)')).toBe(0)
    expect(run('=ПРОСМОТРХ("TikTok";A2:A4;B2:B4;"нет")')).toBe('нет')
    expect(() => run('=ВПР("TikTok";A2:C4;2;0)')).toThrow(NOT_FOUND)
  })

  it('сообщает о делении на ноль, цикле и открытой кавычке', () => {
    expect(() => run('=B4/C4')).toThrow()
    expect(() => run('=A1', [['=B1', '=A1']])).toThrow(/сама на себя/)
    expect(() => run('=ЕСЛИ(1;"а;"б")')).toThrow()
    expect(displayCell([['=1/0']], 0, 0)).toMatchObject({ text: '#ЗНАЧ!', error: true })
  })

  it('не принимает выполнение кода', () => {
    expect(() => run('=CONSTRUCTOR(1)')).toThrow()
    expect(() => run('=ALERT(1)')).toThrow()
  })

  it('перечисляет ссылки формулы без учёта текста в кавычках', () => {
    expect(formulaRefs('=ЕСЛИ(B2>0;"A1";C3)')).toEqual(['B2', 'C3'])
  })
})

describe('проверка ячейки', () => {
  const check = (f: string | number | null, expected: number | string = 3000, must: string[] = []) =>
    checkTarget(setCell(grid, 'E2', f), 'E2', expected, must)

  it('принимает верную формулу', () => {
    expect(check('=B2/C2')).toMatchObject({ ok: true, value: 3000 })
  })

  it('называет причину, по которой ответ не принят', () => {
    expect(check(null)).toMatchObject({ reason: 'empty' })
    expect(check(3000)).toMatchObject({ reason: 'not_formula' })
    expect(check('=120000/40')).toMatchObject({ reason: 'no_refs' })
    expect(check('=B3/C3*2')).toMatchObject({ reason: 'value' })
    expect(check('=B2/C4')).toMatchObject({ reason: 'error' })
    expect(check('=B2/C2', 3000, ['СУММ'])).toMatchObject({ reason: 'missing' })
    expect(check('=ВПР("x";A2:C4;2;0)')).toMatchObject({ reason: 'not_found' })
  })

  it('прощает русские буквы в группах ABC', () => {
    expect(check('=ЕСЛИ(B2>0;"А";"C")', 'A')).toMatchObject({ ok: true })
  })
})

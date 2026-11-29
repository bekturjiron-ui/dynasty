import { describe, expect, it } from 'vitest'
import { evalNum, evaluate } from '../src/lib/expr'
import { closeEnough, parseUserNumber, toRaw } from '../src/lib/format'

describe('выражения контента', () => {
  it('соблюдает порядок действий', () => {
    expect(evalNum('2 + 3 * 4', {})).toBe(14)
    expect(evalNum('(2 + 3) * 4', {})).toBe(20)
    expect(evalNum('10 / 4 - 1', {})).toBe(1.5)
  })

  it('степень в контенте идёт раньше минуса и справа налево', () => {
    expect(evalNum('-2^2', {})).toBe(-4)
    expect(evalNum('2^3^2', {})).toBe(512)
  })

  it('читает поля офферов, функции и тернарный оператор', () => {
    const scope = { o1: { price: 18000, margin: 0.55 } }
    expect(evalNum('o1.price * o1.margin', scope)).toBeCloseTo(9900)
    expect(evalNum('round(10 / 3, 2)', {})).toBe(3.33)
    expect(evalNum('max(1, 5, 3) > 4 ? 1 : 0', {})).toBe(1)
    expect(evaluate('"а" + "б"', {})).toBe('аб')
  })

  it('не пускает к прототипам и чужим функциям', () => {
    for (const src of ['constructor', '__proto__', 'o.constructor', 'o.__proto__', 'o.toString', 'toString()', 'eval("1")', 'alert(1)']) {
      expect(() => evaluate(src, { o: {} }), src).toThrow()
    }
  })

  it('отказывается от бессмыслицы вместо молчаливого числа', () => {
    expect(() => evalNum('1 / 0', {})).toThrow()
    expect(() => evalNum('неизвестное + 1', {})).toThrow()
    expect(() => evalNum('2 +', {})).toThrow()
    expect(() => evalNum('2 2', {})).toThrow()
  })
})

describe('ответ игрока', () => {
  it('разбирает числа так, как их пишут на телефоне', () => {
    expect(parseUserNumber('12 345,5 ₸')).toBe(12345.5)
    expect(parseUserNumber('23,5%')).toBe(23.5)
    expect(parseUserNumber('−668')).toBe(-668)
    expect(parseUserNumber('')).toBeNull()
    expect(parseUserNumber('около 5')).toBeNull()
  })

  it('сверяет с допуском, а мелкие суммы — строже', () => {
    expect(closeEnough(1005, 1000, 0.01, 'tg')).toBe(true)
    expect(closeEnough(1020, 1000, 0.01, 'tg')).toBe(false)
    expect(closeEnough(1, 0.6, 0.01, 'tg')).toBe(false)
    expect(closeEnough(0.62, 0.6, 0.01, 'tg')).toBe(true)
    expect(closeEnough(toRaw(32, 'pct'), 0.32, 0.01, 'pct')).toBe(true)
  })
})

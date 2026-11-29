// Основание Дома: игрок получает первый титул и сразу видит его церемонию.
import { describe, expect, it } from 'vitest'
import { foundHouse } from '../src/game/engine'
import { clearRankUp, peekRankUp } from '../src/game/events'
import { db } from '../src/db'
import { content } from '../src/content'

describe('основание Дома', () => {
  it('ставит первый титул и просит показать его церемонию', async () => {
    clearRankUp()
    await foundHouse(content, '  Дом Тестовых ')
    expect((await db.player.get('me'))?.rank).toBe(1)
    expect(peekRankUp()).toEqual({ rank: 1, title: content.ranks[0].title })
    clearRankUp()
  })
})

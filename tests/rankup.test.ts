// Видео церемонии: вспышка ролика должна совпасть с появлением эмблемы.
import { describe, expect, it } from 'vitest'
import { EMBLEM_AT, VIDEO_IMPACT, rankVideoUrl, videoSync } from '../src/game/rankupVideo'

describe('видео церемонии титула', () => {
  it('для каждого из 7 титулов есть момент вспышки', () => {
    for (let n = 1; n <= 7; n++) expect(VIDEO_IMPACT[n]).toBeGreaterThan(0)
  })

  it('сдвиг совмещает вспышку с эмблемой', () => {
    for (let n = 1; n <= 7; n++) {
      const { skip, delay } = videoSync(n)
      expect(skip >= 0 && delay >= 0).toBe(true)
      expect(skip === 0 || delay === 0).toBe(true)
      // в момент EMBLEM_AT от начала церемонии ролик стоит на своей вспышке
      expect(EMBLEM_AT - delay + skip).toBeCloseTo(VIDEO_IMPACT[n], 5)
    }
  })

  it('номер ролика всегда в пределах 1…7', () => {
    expect(rankVideoUrl(0)).toMatch(/rank-1\.mp4$/)
    expect(rankVideoUrl(9)).toMatch(/rank-7\.mp4$/)
  })
})

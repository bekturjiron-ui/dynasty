import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { content } from '../content'
import { clearRankUp, onRankUp, peekRankUp, type RankUp } from '../game/events'
import { Button } from './ui'
import { RankBadge } from './RankBadge'
import { EMBLEM_AT, loadRankVideo, videoSync } from '../game/rankupVideo'
import { setSoundOn, soundOn } from '../game/sound'
import { SoundButton } from './SoundButton'

const BASE = import.meta.env.BASE_URL
const stageSrc = (n: number, v: 'p' | 'l') => `${BASE}art/stage-${Math.max(1, Math.min(7, n))}-${v}.webp`
/** Фон стадии: вертикальная картинка на телефоне, широкая на ПК (чтобы не было прямоугольника посреди экрана). */
const StageImg = ({ n, className }: { n: number; className: string }) => (
  <picture>
    <source media="(min-width: 768px)" srcSet={stageSrc(n, 'l')} />
    <img src={stageSrc(n, 'p')} alt="" className={className} onError={(ev) => (ev.currentTarget.style.display = 'none')} />
  </picture>
)

/** Подпись над названием и вибрация. Все эффекты — в видео титула, кодом их не рисуем. */
const THEMES: Record<number, { label: string; vibe: number[] }> = {
  1: { label: 'Первый шаг', vibe: [40, 60, 40] },
  2: { label: 'Печать Дома', vibe: [70, 40, 110] },
  3: { label: 'Дом богатеет', vibe: [30, 30, 30, 30, 30, 30, 130] },
  4: { label: 'Двери открыты', vibe: [50, 260, 90] },
  5: { label: 'Договор скреплён', vibe: [40, 50, 40, 50, 40, 50, 160] },
  6: { label: 'Знамёна подняты', vibe: [60, 60, 60, 60, 60, 60, 200] },
  7: { label: 'Коронация', vibe: [80, 50, 80, 50, 80, 50, 80, 300] },
}

/** Церемония нового титула: фон стадии, видео титула поверх, эмблема и название. */
export function RankCeremony() {
  const [e, setE] = useState<RankUp | null>(() => peekRankUp())
  const [ready, setReady] = useState(false)
  useEffect(() => { const u = peekRankUp(); if (u) setE(u); return onRankUp(setE) }, [])

  const theme = THEMES[e?.rank ?? 1] ?? THEMES[1]
  const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  // Видео-эффект титула: ждём его не дольше 1,5 с (обычно он уже в кэше), иначе — без него.
  // Пока ждём, сцена не монтируется: эмблема появляется вместе со вспышкой ролика.
  const [vid, setVid] = useState<{ url: string | null } | null>(null)
  const [vidFailed, setVidFailed] = useState(false)
  const [sound, setSound] = useState(soundOn)
  const videoRef = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    setVid(null); setVidFailed(false)
    if (!e) return
    if (reduce) { setVid({ url: null }); return }
    let url: string | null = null, alive = true
    loadRankVideo(e.rank).then((u) => { url = u; if (alive) setVid({ url: u }); else if (u) URL.revokeObjectURL(u) })
    return () => { alive = false; if (url) URL.revokeObjectURL(url) }
  }, [e, reduce])
  const withVideo = !!vid?.url && !vidFailed

  // старт ролика со сдвигом: вспышка ролика совпадает с появлением эмблемы
  useEffect(() => {
    const v = videoRef.current
    if (!e || !vid?.url || !v) return
    const { skip, delay } = videoSync(e.rank)
    v.currentTime = skip
    v.muted = !soundOn()
    const start = () => v.play().catch(() => {
      // iOS не даёт звук без касания: играем без звука, кнопка звука остаётся
      v.muted = true
      setSound(false)
      v.play().catch(() => setVidFailed(true))
    })
    const t = setTimeout(start, delay * 1000)
    return () => { clearTimeout(t); v.pause() }
  }, [e, vid])

  // эффект ролика нарисован в центре кадра: ставим центр кадра на середину эмблемы.
  // Кадр не растягиваем под экран, иначе кольца и крылья раздуваются и уезжают от эмблемы.
  const emblemRef = useRef<HTMLDivElement>(null)
  const [videoY, setVideoY] = useState<number | null>(null)
  useLayoutEffect(() => {
    const el = emblemRef.current
    if (!el || !withVideo) return
    // offsetTop, а не getBoundingClientRect: появление эмблемы (scale) не должно влиять на замер
    const measure = () => setVideoY(el.offsetTop + el.offsetHeight / 2)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el.parentElement!)
    for (const child of el.parentElement!.children) ro.observe(child)
    return () => ro.disconnect()
  }, [withVideo, e])

  const toggleSound = () => {
    const on = !sound
    setSound(on); setSoundOn(on)
    const v = videoRef.current
    if (v) { v.muted = !on; if (on) v.play().catch(() => {}) }
  }

  // кнопка появляется после основной сцены; вибрация на ударе
  useEffect(() => {
    if (!e || !vid) { setReady(false); return }
    const t1 = setTimeout(() => navigator.vibrate?.(theme.vibe), vid.url ? EMBLEM_AT * 1000 : 450)
    const t2 = setTimeout(() => setReady(true), e.rank >= 5 ? 4200 : 3600)
    return () => { clearTimeout(t1); clearTimeout(t2) }
  }, [e, vid, theme])

  if (!e) return null
  if (!vid) return <div className="fixed inset-0 z-50 bg-ink" aria-hidden />
  const unlocked = content.empire.buildings.filter((b) => b.minRank === e.rank && b.cost > 0)
  const big = e.rank >= 7

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-ink" role="dialog" aria-label="Новый титул">
      <StageImg n={e.rank} className="absolute inset-0 h-full w-full object-cover" />
      <div className="absolute inset-0" style={{ background: 'radial-gradient(90% 60% at 50% 42%, rgba(17,17,20,0.35) 0%, rgba(17,17,20,0.82) 100%)' }} />

      {/* видео-эффект: свет на чёрном фоне, режим screen убирает чёрное; кадр 9:16, центр — на эмблеме */}
      {withVideo && (
        <video
          ref={videoRef}
          src={vid.url!}
          playsInline
          muted
          preload="auto"
          onError={() => setVidFailed(true)}
          className="cer-video pointer-events-none absolute left-1/2 object-cover"
          style={{ mixBlendMode: 'screen', top: videoY ?? '40%' }}
          aria-hidden
        />
      )}

      <div className="relative z-10 flex h-full flex-col items-center justify-center px-8 text-center">
        <div ref={emblemRef} className="flex items-center justify-center">
          <RankBadge n={e.rank} size={big ? 188 : 164} className="cer-emblem drop-shadow-[0_10px_26px_rgba(0,0,0,0.65)]" />
        </div>
        <div className="cer-text mt-5 text-[12px] font-semibold uppercase tracking-[0.3em] text-gold-soft drop-shadow-[0_1px_6px_rgba(0,0,0,1)]" style={{ animationDelay: '1.4s' }}>{theme.label}</div>
        <h2 className={`cer-text mt-3 font-serif leading-[1.05] ${big ? 'text-[46px]' : 'text-[40px]'}`} style={{ animationDelay: '1.6s' }}><span className="gold-text">{e.title}</span></h2>
        <p className="cer-text mt-4 text-[16px] leading-relaxed text-parch/90" style={{ animationDelay: '2.2s' }}>
          {e.rank === 1 ? 'Твой путь начинается. Следующие титулы дают только за результат.' : 'Титул получен за реальный результат. Его не отнять.'}
        </p>
        {unlocked.length > 0 && (
          <div className="cer-text mt-4 flex flex-wrap justify-center gap-2" style={{ animationDelay: '2.4s' }}>
            <span className="w-full text-[11px] uppercase tracking-[0.2em] text-muted">Теперь доступно</span>
            {unlocked.map((b) => <span key={b.id} className="rounded-full border border-gold/50 bg-gold/10 px-3 py-1 text-[13px] text-gold-soft">{b.title}</span>)}
          </div>
        )}
      </div>
      {withVideo && <SoundButton on={sound} onClick={toggleSound} className="absolute right-3" style={{ top: 'calc(env(safe-area-inset-top) + 12px)' }} />}
      {/* Кнопка в тёмной части внизу экрана, не сдвигает остальное */}
      <div className="absolute inset-x-0 z-10 flex justify-center px-8" style={{ top: '79%' }}>
        <Button className={`w-full max-w-xs transition-opacity duration-500 ${ready ? 'opacity-100' : 'pointer-events-none opacity-0'}`} onClick={() => { clearRankUp(); setE(null) }}>Принять титул</Button>
      </div>
    </div>
  )
}

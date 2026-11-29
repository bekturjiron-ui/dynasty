import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { content } from '../content'
import { clearRankUp, onRankUp, peekRankUp, type RankUp } from '../game/events'
import { Button } from './ui'
import { RankBadge } from './RankBadge'
import { ceremonySoundOn, EMBLEM_AT, loadRankVideo, setCeremonySound, videoSync } from '../game/rankupVideo'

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
  const [sound, setSound] = useState(ceremonySoundOn)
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
    v.muted = !ceremonySoundOn()
    const start = () => v.play().catch(() => {
      // iOS не даёт звук без касания: играем без звука, кнопка звука остаётся
      v.muted = true
      setSound(false)
      v.play().catch(() => setVidFailed(true))
    })
    const t = setTimeout(start, delay * 1000)
    return () => { clearTimeout(t); v.pause() }
  }, [e, vid])

  // ролик центрирован по экрану, а эмблема выше центра: сдвигаем ролик на её середину
  const emblemRef = useRef<HTMLDivElement>(null)
  const [videoDy, setVideoDy] = useState(0)
  useLayoutEffect(() => {
    const el = emblemRef.current
    if (!el || !withVideo) return
    const measure = () => { const r = el.getBoundingClientRect(); setVideoDy(Math.round(r.top + r.height / 2 - window.innerHeight / 2)) }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [withVideo, e])

  const toggleSound = () => {
    const on = !sound
    setSound(on); setCeremonySound(on)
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

      {/* видео-эффект: свет на чёрном фоне, режим screen убирает чёрное; центр ролика — на эмблеме */}
      {withVideo && (
        <video
          ref={videoRef}
          src={vid.url!}
          playsInline
          muted
          preload="auto"
          onError={() => setVidFailed(true)}
          className="cer-video pointer-events-none absolute inset-x-0 bottom-0 w-full object-cover md:object-contain"
          style={{ mixBlendMode: 'screen', top: videoDy * 2, height: `calc(100% - ${videoDy * 2}px)` }}
          aria-hidden
        />
      )}

      <div className="relative z-10 flex h-full flex-col items-center justify-center px-8 text-center">
        <div ref={emblemRef} className="flex items-center justify-center">
          <RankBadge n={e.rank} size={big ? 188 : 164} className="cer-emblem drop-shadow-[0_10px_26px_rgba(0,0,0,0.65)]" />
        </div>
        <div className="cer-text mt-5 text-[12px] font-semibold uppercase tracking-[0.3em] text-gold-soft drop-shadow-[0_1px_6px_rgba(0,0,0,1)]" style={{ animationDelay: '1.4s' }}>{theme.label}</div>
        <h2 className={`cer-text mt-3 font-serif leading-[1.05] ${big ? 'text-[46px]' : 'text-[40px]'}`} style={{ animationDelay: '1.6s' }}><span className="gold-text">{e.title}</span></h2>
        <p className="cer-text mt-4 text-[16px] leading-relaxed text-parch/90" style={{ animationDelay: '2.2s' }}>Титул получен за реальный результат. Его не отнять.</p>
        {unlocked.length > 0 && (
          <div className="cer-text mt-4 flex flex-wrap justify-center gap-2" style={{ animationDelay: '2.4s' }}>
            <span className="w-full text-[11px] uppercase tracking-[0.2em] text-muted">Теперь доступно</span>
            {unlocked.map((b) => <span key={b.id} className="rounded-full border border-gold/50 bg-gold/10 px-3 py-1 text-[13px] text-gold-soft">{b.title}</span>)}
          </div>
        )}
      </div>
      {withVideo && (
        <button
          onClick={toggleSound}
          aria-label={sound ? 'Выключить звук' : 'Включить звук'}
          aria-pressed={sound}
          style={{ top: "calc(env(safe-area-inset-top) + 12px)" }}
          className="absolute right-3 z-20 flex h-11 w-11 items-center justify-center rounded-full border border-gold/40 bg-black/40 text-gold-soft backdrop-blur active:scale-95"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M4 10v4h4l5 4V6L8 10z" />
            {sound ? <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" /> : <path d="m17 9 5 6m0-6-5 6" />}
          </svg>
        </button>
      )}
      {/* Кнопка в тёмной части внизу экрана, не сдвигает остальное */}
      <div className="absolute inset-x-0 z-10 flex justify-center px-8" style={{ top: '79%' }}>
        <Button className={`w-full max-w-xs transition-opacity duration-500 ${ready ? 'opacity-100' : 'pointer-events-none opacity-0'}`} onClick={() => { clearRankUp(); setE(null) }}>Принять титул</Button>
      </div>
    </div>
  )
}

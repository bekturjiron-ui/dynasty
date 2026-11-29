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

type Emblem = 'seal' | 'stamp' | 'coins' | 'key' | 'scroll' | 'banners' | 'castle'
type Fx = 'embers' | 'confetti' | 'coins' | 'petals'
type Theme = {
  /** как новый мир сменяет старый */
  reveal: 'circle' | 'wipe' | 'doors' | 'burst'
  emblem: Emblem
  fx: Fx[]
  /** подпись над названием */
  label: string
  vibe: number[]
  shake: number
  rays: number
  rings: number
  /** частота фейерверка (0 — нет) */
  fireworks: number
}

/** У каждого титула своя сцена, и с ростом грейда она мощнее: печать → монеты → двери → договор → знамёна → коронация. */
const THEMES: Record<number, Theme> = {
  1: { reveal: 'circle', emblem: 'seal', fx: ['embers'], label: 'Первый шаг', vibe: [40, 60, 40], shake: 0.4, rays: 0.5, rings: 1, fireworks: 0 },
  2: { reveal: 'wipe', emblem: 'stamp', fx: ['confetti'], label: 'Печать Дома', vibe: [70, 40, 110], shake: 0.9, rays: 0.6, rings: 1, fireworks: 0 },
  3: { reveal: 'circle', emblem: 'coins', fx: ['coins', 'embers'], label: 'Дом богатеет', vibe: [30, 30, 30, 30, 30, 30, 130], shake: 0.7, rays: 0.8, rings: 2, fireworks: 0 },
  4: { reveal: 'doors', emblem: 'key', fx: ['embers'], label: 'Двери открыты', vibe: [50, 260, 90], shake: 1.1, rays: 1, rings: 1, fireworks: 0 },
  5: { reveal: 'burst', emblem: 'scroll', fx: ['confetti', 'embers'], label: 'Договор скреплён', vibe: [40, 50, 40, 50, 40, 50, 160], shake: 1.2, rays: 1.1, rings: 3, fireworks: 0.7 },
  6: { reveal: 'burst', emblem: 'banners', fx: ['embers'], label: 'Знамёна подняты', vibe: [60, 60, 60, 60, 60, 60, 200], shake: 1.4, rays: 1.3, rings: 3, fireworks: 1.2 },
  7: { reveal: 'burst', emblem: 'castle', fx: ['petals', 'embers'], label: 'Коронация', vibe: [80, 50, 80, 50, 80, 50, 80, 300], shake: 1.8, rays: 1.7, rings: 4, fireworks: 2.2 },
}

/** Детерминированные «случайные» значения: кадр одинаков при каждом показе. */
const rnd = (i: number, m: number, a = 37, b = 11) => ((i * a + b) % m) / m
const EMBERS = Array.from({ length: 26 }, (_, i) => ({ left: (i * 37 + 11) % 100, delay: 1.2 + ((i * 53) % 30) / 10, dur: 2.6 + ((i * 29) % 18) / 10, size: 3 + (i % 4) }))
const CONFETTI_COLORS = ['#e8cd72', '#d0586b', '#52b890', '#5aa9f0', '#f1ebdd', '#a77bd2']
const CONFETTI = Array.from({ length: 44 }, (_, i) => ({ left: rnd(i, 97, 41, 7) * 100, delay: 1.1 + rnd(i, 53, 17, 3) * 2.4, dur: 2.4 + rnd(i, 31, 13, 5) * 2, w: 6 + (i % 4) * 2, h: 10 + (i % 3) * 4, c: CONFETTI_COLORS[i % CONFETTI_COLORS.length] }))
const COINS = Array.from({ length: 20 }, (_, i) => ({ left: 4 + rnd(i, 89, 29, 9) * 92, delay: 1.0 + rnd(i, 43, 19, 5) * 2.2, dur: 2.2 + rnd(i, 23, 11, 3) * 1.4, s: 18 + (i % 3) * 5 }))
const PETALS = Array.from({ length: 30 }, (_, i) => ({ left: rnd(i, 83, 31, 13) * 100, delay: 1.4 + rnd(i, 47, 23, 7) * 3, dur: 4 + rnd(i, 29, 7, 3) * 3, s: 8 + (i % 4) * 3, c: i % 3 === 0 ? '#f6c1cf' : i % 3 === 1 ? '#e8cd72' : '#ffffff' }))

/** Фейерверк на canvas: вспышки по экрану, частицы с гравитацией и затуханием. */
function Fireworks({ rate }: { rate: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    c.width = c.clientWidth * dpr
    c.height = c.clientHeight * dpr
    type P = { x: number; y: number; vx: number; vy: number; life: number; color: string; size: number }
    const ps: P[] = []
    const colors = ['#ffe28c', '#ffb347', '#ff6b6b', '#8fd3ff', '#ffffff', '#c9a6ff']
    const burst = () => {
      const cx = (0.15 + Math.random() * 0.7) * c.width
      const cy = (0.1 + Math.random() * 0.42) * c.height
      const col = colors[(Math.random() * colors.length) | 0]
      const n = 46
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.2
        const sp = (1.8 + Math.random() * 3.2) * dpr
        ps.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, color: col, size: (1.5 + Math.random() * 1.5) * dpr })
      }
    }
    let raf = 0
    let last = performance.now()
    let acc = 0
    const start = last + 1500
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const dt = Math.min(50, now - last)
      last = now
      if (now > start) { acc += dt; if (acc > 720 / rate) { acc = 0; burst() } }
      ctx.globalCompositeOperation = 'destination-out'
      ctx.fillStyle = 'rgba(0,0,0,0.22)'
      ctx.fillRect(0, 0, c.width, c.height)
      ctx.globalCompositeOperation = 'lighter'
      for (let i = ps.length - 1; i >= 0; i--) {
        const p = ps[i]
        p.vy += 0.055 * dpr * (dt / 16)
        p.x += p.vx * (dt / 16)
        p.y += p.vy * (dt / 16)
        p.vx *= 0.992
        p.life -= dt / 1100
        if (p.life <= 0) { ps.splice(i, 1); continue }
        ctx.globalAlpha = p.life
        ctx.fillStyle = p.color
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [rate])
  return <canvas ref={ref} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />
}

/** Знамя для высших титулов: свисает сверху и покачивается. */
const Banner = ({ side }: { side: 'l' | 'r' }) => (
  <div className={`cer-banner pointer-events-none absolute top-0 ${side === 'l' ? 'left-5' : 'right-5'}`} style={{ animationDelay: side === 'l' ? '1.2s' : '1.4s' }}>
    <svg width="64" height="190" viewBox="0 0 64 190" aria-hidden>
      <rect x="0" y="0" width="64" height="6" fill="#c9a227" />
      <path d="M4 6h56v150l-28-24-28 24z" fill="#a8283a" stroke="#e8cd72" strokeWidth="3" />
      <g transform="translate(14 44) scale(0.3)" fill="#f6dc86"><path d="M10 70 22 20l24 30 14-40 14 40 24-30 12 50z" /><rect x="10" y="74" width="100" height="10" /></g>
    </svg>
  </div>
)

/** Церемония нового титула: у каждого грейда свой сценарий (печать, монеты, двери, договор, знамёна, коронация). */
export function RankCeremony() {
  const [e, setE] = useState<RankUp | null>(() => peekRankUp())
  const [ready, setReady] = useState(false)
  useEffect(() => { const u = peekRankUp(); if (u) setE(u); return onRankUp(setE) }, [])

  const theme = THEMES[e?.rank ?? 1] ?? THEMES[1]
  const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

  // Видео-эффект титула: ждём его не дольше 1,5 с (обычно он уже в кэше), иначе — прежняя анимация.
  // Пока ждём, вся сцена не монтируется: её CSS-анимации стартуют вместе с роликом.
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
  const fx = withVideo ? [] : theme.fx
  const unlocked = content.empire.buildings.filter((b) => b.minRank === e.rank && b.cost > 0)
  // слова не рвём посреди: каждое слово — неразрывный блок, внутри буквы появляются по очереди
  let idx = 0
  const words = e.title.split(' ').map((w) => [...w].map((ch) => ({ ch, i: idx++ })))
  const big = e.rank >= 7
  const reveal = theme.reveal === 'burst' ? 'circle' : theme.reveal

  return (
    <div className="cer fixed inset-0 z-50 overflow-hidden bg-ink" role="dialog" aria-label="Новый титул" style={{ ['--shake' as string]: theme.shake }}>
      {/* старый мир → новый мир */}
      {reveal !== 'doors' && <StageImg n={e.rank - 1} className="cer-old absolute inset-0 h-full w-full object-cover" />}
      <StageImg n={e.rank} className={`absolute inset-0 h-full w-full object-cover ${reveal === 'circle' ? 'cer-new' : reveal === 'wipe' ? 'cer-new-wipe' : 'cer-new-static'}`} />
      <div className="absolute inset-0" style={{ background: 'radial-gradient(90% 60% at 50% 42%, rgba(17,17,20,0.15) 0%, rgba(17,17,20,0.78) 100%)' }} />

      {reveal === 'wipe' && <div className="cer-wipe-line pointer-events-none absolute inset-x-0" />}
      {reveal === 'doors' && (
        <>
          <div className="cer-door cer-door-l pointer-events-none absolute inset-y-0 left-0 w-1/2" />
          <div className="cer-door cer-door-r pointer-events-none absolute inset-y-0 right-0 w-1/2" />
          <div className="cer-beam pointer-events-none absolute inset-y-0 left-1/2" />
        </>
      )}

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

      {/* вспышка на весь экран; лучи и волны привязаны к самой эмблеме ниже */}
      <div className="cer-flash pointer-events-none absolute inset-0" />

      {/* частицы */}
      {fx.includes('embers') && EMBERS.map((m, i) => <i key={`e${i}`} className="cer-ember pointer-events-none absolute top-0" style={{ left: `${m.left}%`, width: m.size, height: m.size, animationDelay: `${m.delay}s`, animationDuration: `${m.dur}s` }} />)}
      {fx.includes('confetti') && CONFETTI.map((m, i) => <i key={`c${i}`} className="cer-confetti pointer-events-none absolute top-0" style={{ left: `${m.left}%`, width: m.w, height: m.h, background: m.c, animationDelay: `${m.delay}s`, animationDuration: `${m.dur}s` }} />)}
      {fx.includes('coins') && COINS.map((m, i) => <i key={`k${i}`} className="cer-coin pointer-events-none absolute top-0" style={{ left: `${m.left}%`, width: m.s, height: m.s, animationDelay: `${m.delay}s`, animationDuration: `${m.dur}s` }} />)}
      {fx.includes('petals') && PETALS.map((m, i) => <i key={`p${i}`} className="cer-petal pointer-events-none absolute top-0" style={{ left: `${m.left}%`, width: m.s, height: m.s * 1.4, background: m.c, animationDelay: `${m.delay}s`, animationDuration: `${m.dur}s` }} />)}
      {theme.fireworks > 0 && !reduce && !withVideo && <Fireworks rate={theme.fireworks} />}
      {theme.emblem === 'banners' && <><Banner side="l" /><Banner side="r" /></>}

      <div className="relative z-10 flex h-full flex-col items-center justify-center px-8 text-center">
        <div ref={emblemRef} className="relative flex items-center justify-center">
          {!withVideo && <div className="cer-rays pointer-events-none absolute -z-10" style={{ left: '50%', top: '50%', ['--rays' as string]: theme.rays }} />}
          {!withVideo && Array.from({ length: theme.rings }, (_, i) => <div key={i} className="cer-ring pointer-events-none absolute -z-10" style={{ left: '50%', top: '50%', animationDelay: `${0.4 + i * 0.28}s` }} />)}
          <RankBadge n={e.rank} size={big ? 188 : 164} className={`${theme.emblem === 'stamp' ? 'cer-stamp' : 'cer-crown'} drop-shadow-[0_10px_26px_rgba(0,0,0,0.65)]`} />
        </div>
        <div className="cer-label mt-5 drop-shadow-[0_1px_6px_rgba(0,0,0,1)] text-[12px] font-semibold uppercase tracking-[0.3em] text-gold-soft">{theme.label}</div>
        <h2 className={`mt-3 font-serif drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)] leading-[1.05] ${big ? 'text-[46px]' : 'text-[40px]'}`} aria-label={e.title}>
          {words.map((w, wi) => (
            <span key={wi} className="inline-block whitespace-nowrap">
              {w.map(({ ch, i }) => (
                <span key={i} className="cer-letter gold-text inline-block" style={{ animationDelay: `${1.7 + i * 0.045}s` }} aria-hidden>{ch}</span>
              ))}
              {wi < words.length - 1 && ' '}
            </span>
          ))}
        </h2>
        <p className="cer-text mt-4 text-[16px] leading-relaxed text-parch/90" style={{ animationDelay: '2.9s' }}>Титул получен за реальный результат. Его не отнять.</p>
        {unlocked.length > 0 && (
          <div className="cer-text mt-4 flex flex-wrap justify-center gap-2" style={{ animationDelay: '3.1s' }}>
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

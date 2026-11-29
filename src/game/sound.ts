// Звуки игры: общий выключатель и короткие эффекты из public/sounds через Web Audio.
// iPhone разрешает звук только после касания: контекст «будится» первым же тапом,
// и дальше эффект можно запускать в нужный кадр анимации.

const SOUND_KEY = 'dynasty-ceremony-sound' // ключ с первой версии кнопки: выбор игрока не сбрасываем
export const soundOn = () => localStorage.getItem(SOUND_KEY) !== 'off'
export const setSoundOn = (on: boolean) => localStorage.setItem(SOUND_KEY, on ? 'on' : 'off')

export type Sfx = 'slash' | 'cross' | 'victory'
const BASE = import.meta.env.BASE_URL

let ctx: AudioContext | null = null
function audio(): AudioContext | null {
  if (!ctx && typeof AudioContext !== 'undefined') ctx = new AudioContext()
  return ctx
}

if (typeof window !== 'undefined') {
  const wake = () => { const c = audio(); if (c && c.state !== 'running') c.resume().catch(() => {}) }
  window.addEventListener('pointerdown', wake, { capture: true, passive: true })
  window.addEventListener('keydown', wake, { capture: true })
}

const buffers = new Map<Sfx, Promise<AudioBuffer | null>>()
export function loadSfx(name: Sfx): Promise<AudioBuffer | null> {
  let b = buffers.get(name)
  if (!b) {
    b = (async () => {
      const c = audio()
      if (!c) return null
      const res = await fetch(`${BASE}sounds/${name}.mp3`)
      if (!res.ok) return null
      return c.decodeAudioData(await res.arrayBuffer())
    })().catch(() => null)
    buffers.set(name, b)
    // неудачную загрузку не запоминаем: в следующий раз попробуем снова
    b.then((v) => { if (!v) buffers.delete(name) })
  }
  return b
}

/**
 * Сыграть эффект через delay секунд. Возвращает функцию отмены.
 * Если звук выключен, не загрузился или браузер его не разрешил — молча ничего не делает.
 */
export function playSfx(name: Sfx, delay = 0): () => void {
  let cancelled = false
  let src: AudioBufferSourceNode | null = null
  const asked = audio()?.currentTime ?? 0
  loadSfx(name).then((buf) => {
    const c = audio()
    if (cancelled || !buf || !c || c.state !== 'running' || !soundOn()) return
    // сильно опоздавший эффект не играем: он уже не совпадёт с картинкой
    if (c.currentTime - asked > delay + 0.8) return
    src = c.createBufferSource()
    src.buffer = buf
    src.connect(c.destination)
    src.start(Math.max(c.currentTime, asked + delay))
  })
  return () => { cancelled = true; try { src?.stop() } catch { /* уже остановлен */ } }
}

/** Круглая кнопка «звук вкл/выкл» для церемонии титула и победы над боссом. */
export function SoundButton({ on, onClick, className = '', style }: { on: boolean; onClick: () => void; className?: string; style?: React.CSSProperties }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={on ? 'Выключить звук' : 'Включить звук'}
      aria-pressed={on}
      style={style}
      className={`z-20 flex h-11 w-11 items-center justify-center rounded-full border border-gold/40 bg-black/40 text-gold-soft backdrop-blur active:scale-95 ${className}`}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M4 10v4h4l5 4V6L8 10z" />
        {on ? <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" /> : <path d="m17 9 5 6m0-6-5 6" />}
      </svg>
    </button>
  )
}

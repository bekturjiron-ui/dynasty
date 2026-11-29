/** Эмблема титула (public/art/ranks/rank-N.webp, делает tools/make-rank-art.mjs). */
export function RankBadge({ n, size, className = '', dim = false }: { n: number; size: number; className?: string; dim?: boolean }) {
  const k = Math.min(7, Math.max(1, Math.round(n)))
  return (
    <img
      src={`./art/ranks/rank-${k}.webp`}
      alt=""
      aria-hidden
      draggable={false}
      width={size}
      height={size}
      className={`pointer-events-none shrink-0 select-none object-contain ${dim ? 'opacity-45 grayscale-[0.6]' : ''} ${className}`}
      style={{ width: size, height: size }}
    />
  )
}

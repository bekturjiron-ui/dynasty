import { useState } from 'react'
import { content } from '../content'
import type { VaultKind, VaultPlatform } from '../db'
import { removeFromVault, saveToVault, VAULT_KINDS, VAULT_PLATFORMS, VAULT_TEXT_LIMIT } from '../game/vault'
import type { Game } from '../game/useGame'
import { Button, Label } from './ui'

/** Лимит текста объявления Telegram Ads. */
const TELEGRAM_LIMIT = 160
const KINDS = Object.keys(VAULT_KINDS) as VaultKind[]
const PLATFORMS = Object.keys(VAULT_PLATFORMS) as VaultPlatform[]

const chip = (on: boolean) => `min-h-9 shrink-0 rounded-full border px-3 text-[13px] ${on ? 'border-gold bg-gold/15 text-gold-soft' : 'border-line text-muted'}`
const sourceTitle = (id: string) => content.lessons[id]?.title ?? content.bosses[id]?.title

/** Содержимое Склада: заготовки из заданий и свои записи. Текст игрока выводится только как текст. */
export function Vault({ game }: { game: Game }) {
  const items = game.settings.vault ?? []
  const [filter, setFilter] = useState<VaultKind | 'all'>('all')
  const [where, setWhere] = useState<VaultPlatform | 'all'>('all')
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const [kind, setKind] = useState<VaultKind>('hook')
  const [platform, setPlatform] = useState<VaultPlatform | undefined>()
  const [copied, setCopied] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  const shown = items.filter((x) => (filter === 'all' || x.kind === filter) && (where === 'all' || x.platform === where))
  const len = text.trim().length

  async function copy(id: string, value: string) {
    try { await navigator.clipboard.writeText(value); setCopied(id) } catch { setCopied(null) }
  }
  async function add() {
    await saveToVault({ kind, platform, text })
    setText(''); setAdding(false); setFilter('all'); setWhere('all')
  }

  return (
    <div className="space-y-3">
      {adding ? (
        <div className="space-y-2 rounded-2xl border border-gold/40 p-3">
          <div className="flex flex-wrap gap-2">{KINDS.map((k) => <button key={k} className={chip(kind === k)} onClick={() => setKind(k)}>{VAULT_KINDS[k]}</button>)}</div>
          <div className="flex flex-wrap gap-2">{PLATFORMS.map((p) => <button key={p} className={chip(platform === p)} onClick={() => setPlatform(platform === p ? undefined : p)}>{VAULT_PLATFORMS[p]}</button>)}</div>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={VAULT_TEXT_LIMIT} placeholder="Текст заготовки" aria-label="Текст заготовки" className="w-full rounded-xl border border-line bg-ink px-4 py-3 text-[16px] leading-relaxed text-parch outline-none focus:border-gold" />
          <div className={`text-right text-[13px] tabular-nums ${platform === 'telegram' && len > TELEGRAM_LIMIT ? 'text-loss' : 'text-muted'}`}>{len}{platform === 'telegram' ? ` / ${TELEGRAM_LIMIT}` : ''} зн.</div>
          <Button full onClick={add} disabled={!len}>Положить на склад</Button>
          <Button variant="quiet" full onClick={() => setAdding(false)}>Отмена</Button>
        </div>
      ) : (
        <Button variant="ghost" full onClick={() => setAdding(true)}>Добавить свою заготовку</Button>
      )}

      {items.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <button className={chip(filter === 'all')} onClick={() => setFilter('all')}>Все</button>
            {KINDS.filter((k) => items.some((x) => x.kind === k)).map((k) => <button key={k} className={chip(filter === k)} onClick={() => setFilter(k)}>{VAULT_KINDS[k]}</button>)}
          </div>
          {items.some((x) => x.platform) && (
            <div className="flex flex-wrap gap-2">
              <button className={chip(where === 'all')} onClick={() => setWhere('all')}>Любая площадка</button>
              {PLATFORMS.map((p) => <button key={p} className={chip(where === p)} onClick={() => setWhere(p)}>{VAULT_PLATFORMS[p]}</button>)}
            </div>
          )}
        </div>
      )}

      {items.length === 0 && <p className="text-[14px] text-muted">Склад пуст. Тексты объявлений из уроков и боссов попадают сюда сами, свои хуки и идеи добавляй кнопкой выше.</p>}
      {items.length > 0 && shown.length === 0 && <p className="text-[14px] text-muted">По этому фильтру заготовок нет.</p>}

      {shown.map((x) => (
        <div key={x.id} className="rounded-xl bg-white/[0.05] p-3">
          <Label>{VAULT_KINDS[x.kind]}{x.platform ? ` · ${VAULT_PLATFORMS[x.platform]}` : ''} · {x.text.length} зн.</Label>
          <p className="mt-1.5 whitespace-pre-wrap break-words text-[15px] leading-relaxed">{x.text}</p>
          {x.source && sourceTitle(x.source) && <p className="mt-1 text-[12px] text-muted">Из задания «{sourceTitle(x.source)}»</p>}
          <div className="mt-2 flex gap-2">
            <button className={chip(copied === x.id)} onClick={() => copy(x.id, x.text)}>{copied === x.id ? 'Скопировано' : 'Копировать'}</button>
            <button className={chip(false)} onClick={() => { if (confirm === x.id) void removeFromVault(x.id); else setConfirm(x.id) }}>{confirm === x.id ? 'Точно убрать?' : 'Убрать'}</button>
          </div>
        </div>
      ))}
    </div>
  )
}

import { DEFAULT_SETTINGS } from '../defaults'
import { db, type Settings, type VaultItem, type VaultKind, type VaultPlatform } from '../db'

/** Склад заготовок: тексты из заданий и свои записи игрока. Наград не даёт. */
export const VAULT_KINDS: Record<VaultKind, string> = { ad: 'Объявление', hook: 'Хук', idea: 'Идея', audience: 'Аудитория' }
export const VAULT_PLATFORMS: Record<VaultPlatform, string> = { instagram: 'Instagram', telegram: 'Telegram' }
export const VAULT_TEXT_LIMIT = 2000

export type NewVaultItem = { kind: VaultKind; text: string; platform?: VaultPlatform; source?: string }

async function change(fn: (items: VaultItem[]) => VaultItem[] | null) {
  await db.transaction('rw', db.settings, async () => {
    const settings: Settings = (await db.settings.get('main')) ?? DEFAULT_SETTINGS
    const next = fn(settings.vault ?? [])
    if (next) await db.settings.put({ ...settings, vault: next })
  })
}

/** Кладёт заготовку наверх. Тот же текст из того же источника (или та же своя запись) второй раз не пишется. */
export async function saveToVault(item: NewVaultItem) {
  const text = item.text.trim().slice(0, VAULT_TEXT_LIMIT)
  if (!text) return
  await change((items) => items.some((x) => x.text === text && x.source === item.source)
    ? null
    : [{ ...item, text, id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, at: new Date().toISOString() }, ...items])
}

export const removeFromVault = (id: string) => change((items) => items.filter((x) => x.id !== id))

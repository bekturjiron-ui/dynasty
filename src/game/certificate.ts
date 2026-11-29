// Сертификат учебной игры: самодостаточная HTML-страница (открывается в любом браузере, печатается в PDF). Чистые функции.
import { esc } from './caseFile'

/** Номер сертификата: тот же человек и та же дата сдачи дают тот же номер. Это метка для сверки, а не защита от подделки. */
export function certNumber(name: string, passedAt: string): string {
  let h = 0x811c9dc5
  for (const ch of `${name.trim()}|${passedAt}`) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193) >>> 0
  return `Д-${h.toString(16).toUpperCase().padStart(8, '0')}`
}

export type Certificate = { name: string; houseName: string; passedAt: string; pct: number; skills: string[] }

export function renderCertificateHtml(c: Certificate): string {
  const name = c.name.trim()
  const date = new Date(c.passedAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Сертификат: ${esc(name)}</title>
<style>
@page{size:A4 landscape;margin:10mm}
*{box-sizing:border-box}
body{font:15px/1.5 Georgia,"Times New Roman",serif;color:#1c1c1f;background:#fff;margin:0;padding:16px}
.sheet{max-width:960px;margin:0 auto;border:3px double #c9a227;border-radius:6px;padding:36px 28px;text-align:center;break-inside:avoid}
.kicker{letter-spacing:.28em;text-transform:uppercase;font-size:13px;color:#8a6d0b}
h1{font-size:34px;font-weight:400;margin:6px 0 18px}
.name{font-size:30px;border-bottom:1px solid #c9a227;display:inline-block;padding:0 24px 4px;overflow-wrap:anywhere;max-width:100%}
ul{list-style:none;padding:0;margin:14px auto;display:flex;flex-wrap:wrap;gap:8px;justify-content:center;max-width:720px}
li{border:1px solid #e0d3a4;border-radius:999px;padding:3px 12px;font-size:13px}
.meta{display:flex;flex-wrap:wrap;justify-content:center;gap:8px 36px;margin-top:20px;font-variant-numeric:tabular-nums}
.meta span{display:block;font-size:12px;color:#6b6b73}
.note{margin-top:22px;font-size:12px;color:#6b6b73}
button{display:block;margin:18px auto 0;font:inherit;padding:10px 22px;border-radius:10px;border:1px solid #c9a227;background:#faf5e4;cursor:pointer}
@media print{button{display:none}body{padding:0}}
</style></head><body>
<div class="sheet">
<div class="kicker">Учебная игра «Династия»</div>
<h1>Сертификат о сдаче итогового экзамена</h1>
<div class="name">${esc(name)}</div>
<p>${esc(c.houseName)}: пройден 12-недельный курс по таргетированной рекламе в Instagram и Telegram и сдан итоговый экзамен. Проверенные темы:</p>
<ul>${c.skills.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
<div class="meta">
<div><span>Лучший результат</span>${Math.round(c.pct)}%</div>
<div><span>Дата сдачи</span>${esc(date)}</div>
<div><span>Номер</span>${esc(certNumber(name, c.passedAt))}</div>
</div>
<p class="note">Сертификат учебной игры. Не является документом об образовании или квалификации.</p>
</div>
<button onclick="window.print()">Печать или PDF</button>
</body></html>`
}

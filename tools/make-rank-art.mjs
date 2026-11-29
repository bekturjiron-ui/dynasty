// Эмблемы титулов и логотип.
// Вход (папка Models/ranks, в git не идёт):
//   sheet.jpg — лист из 7 эмблем в ряд на тёмном фоне, под каждой подпись (подписи отрезаются);
//   logo.jpg  — логотип на тёмном фоне.
// Выход:
//   public/art/ranks/rank-1..7.webp — эмблемы с прозрачным фоном (квадрат);
//   public/art/ui/logo.webp         — логотип с прозрачным фоном;
//   public/icons/*                  — иконки приложения из логотипа.
// Запуск из корня проекта: node tools/make-rank-art.mjs
import sharp from 'sharp'
import fs from 'fs'
import path from 'path'

const IN = path.resolve('Models/ranks')
const RANK_SIZE = 320
const BG_APP = { r: 14, g: 14, b: 16, alpha: 1 } // #0E0E10

/**
 * Тёмный фон → прозрачность. Фон (всё, что связано с краем кадра и не ярче почти непрозрачного)
 * пересчитывается как «картинка, наложенная на цвет фона»: сияние и мягкие края остаются полупрозрачными.
 * Тёмные места внутри эмблемы (эмаль, тени) отрезаны от края яркой оправой и остаются непрозрачными.
 */
async function cutDark(input, outW, square = true) {
  const { data, info } = await input.removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const W = info.width, H = info.height
  // цвет фона — медиана угловых пикселей
  const corners = [[2, 2], [W - 3, 2], [2, H - 3], [W - 3, H - 3]].map(([x, y]) => (y * W + x) * 3)
  const bg = [0, 1, 2].map((ch) => corners.map((i) => data[i + ch]).sort((a, b) => a - b)[1])
  const alphaOf = (p) => {
    let a = 0
    for (let ch = 0; ch < 3; ch++) a = Math.max(a, (data[p * 3 + ch] - bg[ch]) / (255 - bg[ch]))
    return a
  }
  // заливка от краёв по пикселям, которые не почти непрозрачны
  const outside = new Uint8Array(W * H)
  const stack = []
  const push = (p) => { if (!outside[p] && alphaOf(p) < 0.82) { outside[p] = 1; stack.push(p) } }
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x) }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1) }
  while (stack.length) {
    const p = stack.pop(), x = p % W, y = (p - x) / W
    if (x > 0) push(p - 1)
    if (x < W - 1) push(p + 1)
    if (y > 0) push(p - W)
    if (y < H - 1) push(p + W)
  }
  const out = Buffer.alloc(W * H * 4)
  for (let p = 0; p < W * H; p++) {
    const i = p * 3, o = p * 4
    if (!outside[p]) { out[o] = data[i]; out[o + 1] = data[i + 1]; out[o + 2] = data[i + 2]; out[o + 3] = 255; continue }
    const raw = alphaOf(p)
    const a = Math.min(1, Math.max(0, (raw - 0.035) / 0.965)) // шум JPEG на фоне → полная прозрачность
    if (a <= 0) continue
    for (let ch = 0; ch < 3; ch++) out[o + ch] = Math.min(255, Math.max(0, Math.round(bg[ch] + (data[i + ch] - bg[ch]) / Math.max(a, raw))))
    out[o + 3] = Math.round(a * 255)
  }
  const trimmed = await sharp(out, { raw: { width: W, height: H, channels: 4 } })
    .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 4 }).png().toBuffer()
  return sharp(trimmed).resize(square ? { width: outW, height: outW, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } } : { width: outW })
}

async function ranks() {
  const file = path.join(IN, 'sheet.jpg')
  const meta = await sharp(file).metadata()
  const sheet = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const { data } = sheet
  const W = meta.width, H = meta.height
  const bright = (x, y) => { const i = (y * W + x) * 3; return Math.max(data[i], data[i + 1], data[i + 2]) > 45 }
  // нижняя граница эмблем: первая пустая полоса над подписями
  let bottom = H
  const rowHas = (y) => { for (let x = 0; x < W; x++) if (bright(x, y)) return true; return false }
  let seen = false
  for (let y = 0; y < H; y++) { if (rowHas(y)) seen = true; else if (seen) { bottom = y; break } }
  // столбцы: участки с яркими пикселями выше bottom
  const runs = []
  let st = -1
  for (let x = 0; x <= W; x++) {
    let has = false
    if (x < W) for (let y = 0; y < bottom; y++) if (bright(x, y)) { has = true; break }
    if (has && st < 0) st = x
    if (!has && st >= 0) { if (x - st > 20) runs.push([st, x]); st = -1 }
  }
  if (runs.length !== 7) throw new Error(`Ожидал 7 эмблем, нашёл ${runs.length}: ${JSON.stringify(runs)}`)
  fs.mkdirSync('public/art/ranks', { recursive: true })
  for (let k = 0; k < 7; k++) {
    // поле вокруг эмблемы: половина промежутка до соседей, чтобы не потерять сияние
    const left = k === 0 ? Math.max(0, runs[0][0] - 40) : Math.round((runs[k - 1][1] + runs[k][0]) / 2)
    const right = k === 6 ? Math.min(W, runs[6][1] + 40) : Math.round((runs[k][1] + runs[k + 1][0]) / 2)
    const img = sharp(file).extract({ left, top: 0, width: right - left, height: bottom })
    const out = `public/art/ranks/rank-${k + 1}.webp`
    await (await cutDark(img, RANK_SIZE)).webp({ quality: 88, alphaQuality: 92 }).toFile(out)
    console.log('→', out)
  }
}

async function logo() {
  const file = path.join(IN, 'logo.jpg')
  const out = 'public/art/ui/logo.webp'
  await (await cutDark(sharp(file), 560, false)).webp({ quality: 84, alphaQuality: 90 }).toFile(out)
  console.log('→', out)
  // иконки: логотип по центру на фоне приложения
  const cut = await (await cutDark(sharp(file), 1024)).png().toBuffer()
  const icon = async (size, share, to) => {
    const inner = Math.round(size * share)
    const art = await sharp(cut).resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer()
    await sharp({ create: { width: size, height: size, channels: 4, background: BG_APP } })
      .composite([{ input: art, gravity: 'center' }]).png().toFile(to)
    console.log('→', to)
  }
  await icon(192, 0.9, 'public/icons/icon-192.png')
  await icon(512, 0.9, 'public/icons/icon-512.png')
  await icon(512, 0.72, 'public/icons/icon-512-maskable.png') // безопасная зона маски — круг 80%
  await icon(180, 0.86, 'public/icons/apple-touch-icon.png')
  await icon(64, 0.98, 'public/icons/favicon-64.png')
}

await ranks()
await logo()

export type LevelId = 'easy' | 'normal' | 'hard' | 'yoji'

export type Level = {
  id: LevelId
  label: string
  /** 採点モードでお手本を見せる秒数 */
  previewSeconds: number
  /** お手本（1字、または四字熟語） */
  items: string[]
}

/** お手本のむずかしさ。漢字は画数で分ける（初級 8画まで・中級 9〜13画・上級 14画以上） */
export const LEVELS: Level[] = [
  {
    id: 'easy',
    label: '初級',
    previewSeconds: 3,
    items: ['永', '大', '山', '川', '水', '火', '木', '心', '花', '空', '光', '和'],
  },
  {
    id: 'normal',
    label: '中級',
    previewSeconds: 4,
    items: ['春', '風', '海', '美', '星', '書', '夏', '桜', '雪', '道', '夢', '愛'],
  },
  {
    id: 'hard',
    label: '上級',
    previewSeconds: 5,
    items: ['静', '魂', '舞', '輝', '縁', '龍', '樹', '優', '翼', '麗', '響', '鶴'],
  },
  {
    id: 'yoji',
    label: '四字熟語',
    previewSeconds: 6,
    items: [
      '温故知新',
      '一期一会',
      '以心伝心',
      '一石二鳥',
      '有言実行',
      '七転八起',
      '日進月歩',
      '花鳥風月',
      '春夏秋冬',
      '自由自在',
      '大器晩成',
      '初志貫徹',
    ],
  },
]

/** 字を置く枠。cx・w は紙の幅、cy・h は紙の高さに対する割合。em があれば字の大きさをそろえる */
export type Slot = { char: string; cx: number; cy: number; w: number; h: number; em?: number }

/** 1字：紙の中央に、字の形に合わせて大きく */
const SINGLE_SLOT = { cx: 0.5, cy: 0.53, w: 0.74, h: 0.6 }
/** 4字：右の列の上・下、左の列の上・下の順（半紙に縦2行で書く形）。字の大きさはそろえる */
const FOUR_SLOTS = [
  { cx: 0.73, cy: 0.335, w: 0.4, h: 0.28, em: 0.44 },
  { cx: 0.73, cy: 0.69, w: 0.4, h: 0.28, em: 0.44 },
  { cx: 0.27, cy: 0.335, w: 0.4, h: 0.28, em: 0.44 },
  { cx: 0.27, cy: 0.69, w: 0.4, h: 0.28, em: 0.44 },
]

export function slotsFor(text: string): Slot[] {
  const chars = Array.from(text)
  if (chars.length === 4) return chars.map((char, i) => ({ char, ...FOUR_SLOTS[i] }))
  return [{ char: chars[0] ?? '', ...SINGLE_SLOT }]
}

const FALLBACK_FONT = "'Yu Mincho', 'Hiragino Mincho ProN', serif"

/** index.css の --font-brush（教科書体・楷書体 → 明朝体）と同じ書体でお手本を描く */
function brushFont(): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--font-brush').trim()
  return v || FALLBACK_FONT
}

/** 1字を枠に描く（字の実際の形に合わせて位置をそろえる） */
function drawGlyph(ctx: CanvasRenderingContext2D, font: string, slot: Slot): void {
  const W = ctx.canvas.width
  const H = ctx.canvas.height
  ctx.font = `700 1000px ${font}`
  const m = ctx.measureText(slot.char)
  const gw = m.actualBoundingBoxLeft + m.actualBoundingBoxRight
  const gh = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent
  let s = Math.min((W * slot.w) / gw, (H * slot.h) / gh)
  if (slot.em) s = Math.min(s, (W * slot.em) / 1000)
  const x = W * slot.cx - ((m.actualBoundingBoxRight - m.actualBoundingBoxLeft) * s) / 2
  const y = H * slot.cy + ((m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) * s) / 2
  ctx.font = `700 ${1000 * s}px ${font}`
  ctx.fillText(slot.char, x, y)
}

/** お手本（1字、または四字熟語）を紙に描く */
export function drawModel(ctx: CanvasRenderingContext2D, text: string, color: string): void {
  const font = brushFont()
  ctx.save()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = color
  for (const slot of slotsFor(text)) drawGlyph(ctx, font, slot)
  ctx.restore()
}

/** 四字熟語のとき、4つの枠の境目にうすい点線を引く（下敷きの罫線のつもり） */
export function drawGuides(ctx: CanvasRenderingContext2D, text: string, color: string): void {
  if (slotsFor(text).length !== 4) return
  const W = ctx.canvas.width
  const H = ctx.canvas.height
  const [top, bottom, left] = [FOUR_SLOTS[0], FOUR_SLOTS[1], FOUR_SLOTS[2]]
  const midX = ((top.cx + left.cx) / 2) * W
  const midY = ((top.cy + bottom.cy) / 2) * H
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = 4
  ctx.setLineDash([18, 14])
  ctx.beginPath()
  ctx.moveTo(midX, (top.cy - top.h / 2 - 0.02) * H)
  ctx.lineTo(midX, (bottom.cy + bottom.h / 2 + 0.02) * H)
  ctx.moveTo(0.05 * W, midY)
  ctx.lineTo(0.95 * W, midY)
  ctx.stroke()
  ctx.restore()
}

// ---- 採点 ----
// 書いた字とお手本を、線が「どこを」「どの向きに」通っているかで比べる。
// 墨の重なりだけで比べると、画数の多い字や四字熟語では、違う字やなぐり書きでも重なりが大きくなるため。

/** 紙を何px四方のマスに区切って比べるか */
const CELL = 12
/**
 * 線の位置のずれをどこまで許すか（1字を大きく書くときのマス数。4マスで約48px）。大きいほど甘い。
 * 並べた幅それぞれで比べて平均する。四字熟語のように字が小さいときは、字の大きさに合わせて小さくする
 */
const BLURS = [4, 8]
/** 大きさの補正はこの範囲まで（極端に小さい・大きい字は、そのぶん減点される） */
const SCALE_MIN = 0.67
const SCALE_MAX = 1.5
/** 縦と横は、全体の倍率からこの倍までは別々に合わせる（少し細長く・平たく書いた字も比べられるように） */
const ASPECT_MAX = 1.25
/** 似ている度合い（-1〜1）が SIM_ZERO 以下なら 0 点、SIM_FULL 以上なら 100 点。間は SCORE_CURVE 乗 */
const SIM_ZERO = 0.33
const SIM_FULL = 0.93
const SCORE_CURVE = 0.75

/** マスごとの墨の濃さ（そのマスのうち墨がかかっている割合 0〜1） */
type Grid = { v: Float32Array; w: number; h: number }
type Box = { x0: number; y0: number; x1: number; y1: number }
/** 墨の重心と、重心からの広がり（距離の二乗平均の平方根。rx・ry は横・縦だけの広がり） */
type Spread = { mx: number; my: number; r: number; rx: number; ry: number }

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

function toGrid(img: ImageData, isOn: (d: Uint8ClampedArray, i: number) => boolean): Grid {
  const w = Math.floor(img.width / CELL)
  const h = Math.floor(img.height / CELL)
  const v = new Float32Array(w * h)
  const unit = 1 / (CELL * CELL)
  const d = img.data
  for (let y = 0; y < h * CELL; y++) {
    const row = Math.floor(y / CELL) * w
    for (let x = 0; x < w * CELL; x++) {
      if (isOn(d, (y * img.width + x) * 4)) v[row + Math.floor(x / CELL)] += unit
    }
  }
  return { v, w, h }
}

/** 墨が 1/4 以上かかっているマスを囲む枠 */
function inkBox(g: Grid): Box | null {
  let x0 = g.w
  let y0 = g.h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      if (g.v[y * g.w + x] < 0.25) continue
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
    }
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 }
}

/** 墨がほとんどない（1マスぶん未満）なら null */
function spreadOf(g: Grid): Spread | null {
  let m = 0
  let sx = 0
  let sy = 0
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const v = g.v[y * g.w + x]
      m += v
      sx += v * x
      sy += v * y
    }
  }
  if (m < 1) return null
  const mx = sx / m
  const my = sy / m
  let sxx = 0
  let syy = 0
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const v = g.v[y * g.w + x]
      sxx += v * (x - mx) ** 2
      syy += v * (y - my) ** 2
    }
  }
  return { mx, my, r: Math.sqrt((sxx + syy) / m), rx: Math.sqrt(sxx / m), ry: Math.sqrt(syy / m) }
}

/**
 * 書いた字の位置と大きさを、お手本の字に合わせる（重心と広がりをそろえる）。
 * 字を囲む枠で合わせるより、うっかり付いた点や、となりの字からはみ出した線に振り回されにくい。
 */
function fitTo(src: Grid, from: Spread, to: Spread): Grid {
  const s = clamp(to.r / from.r, SCALE_MIN, SCALE_MAX)
  const along = (a: number, b: number) => (b > 0 ? clamp(a / b, s / ASPECT_MAX, s * ASPECT_MAX) : s)
  const kx = along(to.rx, from.rx)
  const ky = along(to.ry, from.ry)
  const out = new Float32Array(src.w * src.h)
  for (let y = 0; y < src.h; y++) {
    for (let x = 0; x < src.w; x++) {
      const sx = Math.round(from.mx + (x - to.mx) / kx)
      const sy = Math.round(from.my + (y - to.my) / ky)
      if (sx >= 0 && sy >= 0 && sx < src.w && sy < src.h) out[y * src.w + x] = src.v[sy * src.w + sx]
    }
  }
  return { v: out, w: src.w, h: src.h }
}

/** 前後左右 r マスの平均でぼかす */
function blur(v: Float32Array, w: number, h: number, r: number): Float32Array {
  const n = 2 * r + 1
  const tmp = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) s += v[y * w + k]
      tmp[y * w + x] = s / n
    }
  }
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) s += tmp[k * w + x]
      out[y * w + x] = s / n
    }
  }
  return out
}

/** 線の縁が、どこに・どの向き（4方向）で通っているかの分布を、r マスぼかして返す */
function strokeMaps(g: Grid, r: number): Float32Array[] {
  const { w, h } = g
  const v = blur(g.v, w, h, 1)
  const maps = [0, 1, 2, 3].map(() => new Float32Array(w * h))
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const gx = v[i - w + 1] + 2 * v[i + 1] + v[i + w + 1] - v[i - w - 1] - 2 * v[i - 1] - v[i + w - 1]
      const gy = v[i + w - 1] + 2 * v[i + w] + v[i + w + 1] - v[i - w - 1] - 2 * v[i - w] - v[i - w + 1]
      const mag = Math.hypot(gx, gy)
      if (mag < 1e-6) continue
      let t = Math.atan2(gy, gx)
      if (t < 0) t += Math.PI
      const f = t / (Math.PI / 4)
      const b = Math.floor(f) % 4
      const a = f - Math.floor(f)
      maps[b][i] += mag * (1 - a)
      maps[(b + 1) % 4][i] += mag * a
    }
  }
  return maps.map((m) => blur(m, w, h, r))
}

/** 2つの字の似ている度合い（-1〜1）。size は1字を大きく書くときに対する字の大きさ */
function similarity(model: Grid, written: Grid, size: number): number {
  const box = inkBox(model)
  if (!box) return 0
  const radii = BLURS.map((r) => Math.max(1, Math.round(r * size)))
  return radii.reduce((sum, r) => sum + correlation(model, written, box, r), 0) / radii.length
}

/** お手本の字のまわり（字を囲む枠に余白をつけた範囲）で、線の分布どうしの相関（-1〜1）をとる */
function correlation(model: Grid, written: Grid, box: Box, r: number): number {
  const pad = r + 1
  const x0 = Math.max(0, box.x0 - pad)
  const x1 = Math.min(model.w - 1, box.x1 + pad)
  const y0 = Math.max(0, box.y0 - pad)
  const y1 = Math.min(model.h - 1, box.y1 + pad)
  const A = strokeMaps(model, r)
  const B = strokeMaps(written, r)
  let n = 0
  let sa = 0
  let sb = 0
  for (let c = 0; c < 4; c++) {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        sa += A[c][y * model.w + x]
        sb += B[c][y * model.w + x]
        n++
      }
    }
  }
  const ma = sa / n
  const mb = sb / n
  let sab = 0
  let saa = 0
  let sbb = 0
  for (let c = 0; c < 4; c++) {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const da = A[c][y * model.w + x] - ma
        const db = B[c][y * model.w + x] - mb
        sab += da * db
        saa += da * da
        sbb += db * db
      }
    }
  }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 0
}

/** マスごとに、いちばん近い枠の番号を決める（4字なら紙を4つに分けることになる） */
function ownerOfCells(slots: Slot[], g: Grid, W: number, H: number): Uint8Array {
  const owner = new Uint8Array(g.w * g.h)
  if (slots.length === 1) return owner
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      let best = 0
      let bestD = Infinity
      slots.forEach((s, i) => {
        const d = ((x + 0.5) * CELL - s.cx * W) ** 2 + ((y + 0.5) * CELL - s.cy * H) ** 2
        if (d < bestD) {
          bestD = d
          best = i
        }
      })
      owner[y * g.w + x] = best
    }
  }
  return owner
}

function pick(g: Grid, owner: Uint8Array, k: number): Grid {
  return { v: g.v.map((v, i) => (owner[i] === k ? v : 0)), w: g.w, h: g.h }
}

export type Score = { total: number; parts: number[] }

/**
 * 書いた字をお手本と比べて 0〜100 点を返す。四字熟語は1字ずつ採点して平均する（parts が1字ずつの点）。
 */
export function scoreWriting(ink: ImageData, text: string): Score {
  const slots = slotsFor(text)
  const canvas = document.createElement('canvas')
  canvas.width = ink.width
  canvas.height = ink.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return { total: 0, parts: slots.map(() => 0) }
  drawModel(ctx, text, '#000')
  const model = toGrid(ctx.getImageData(0, 0, ink.width, ink.height), (d, i) => d[i + 3] > 128)
  const written = toGrid(ink, (d, i) => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11 < 110)
  const owner = ownerOfCells(slots, model, ink.width, ink.height)
  const parts = slots.map((slot, k) =>
    scoreGrid(pick(model, owner, k), pick(written, owner, k), slot.w / SINGLE_SLOT.w),
  )
  return { total: Math.round(parts.reduce((a, b) => a + b, 0) / parts.length), parts }
}

/** 1字ぶんの採点。位置と大きさをお手本に合わせてから（大きさは SCALE_MIN〜SCALE_MAX 倍まで）、線の分布を比べる */
function scoreGrid(model: Grid, written: Grid, size: number): number {
  const to = spreadOf(model)
  const from = spreadOf(written)
  if (!to || !from) return 0
  const sim = similarity(model, fitTo(written, from, to), size)
  return Math.round(100 * Math.pow(clamp((sim - SIM_ZERO) / (SIM_FULL - SIM_ZERO), 0, 1), SCORE_CURVE))
}

export function commentFor(score: number): string {
  if (score >= 90) return 'お見事！ 師範の腕前です'
  if (score >= 80) return '達筆です！'
  if (score >= 65) return 'よく書けました'
  if (score >= 50) return 'あと一歩！'
  return '練習あるのみ！'
}

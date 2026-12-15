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
/** 紙を何px四方のマスに区切って比べるか */
const CELL = 12
/** この数のマス（約24px）までのずれは許す */
const TOLERANCE = 2
/** 大きさの補正はこの範囲まで（極端に小さい・大きい字は、そのぶん減点される） */
const SCALE_MIN = 0.67
const SCALE_MAX = 1.5
/** 一致度（0〜1）がこれ以下なら 0 点、1 なら 100 点。間は SCORE_CURVE 乗で甘めにつける */
const SCORE_FLOOR = 0.38
const SCORE_CURVE = 0.75

type Grid = { on: Uint8Array; w: number; h: number }
type Box = { x0: number; y0: number; x1: number; y1: number }

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

/** 画像をマスに区切り、墨（またはお手本）が 1/4 以上かかっているマスを 1 にする */
function toGrid(img: ImageData, isOn: (d: Uint8ClampedArray, i: number) => boolean): Grid {
  const w = Math.floor(img.width / CELL)
  const h = Math.floor(img.height / CELL)
  const counts = new Uint16Array(w * h)
  const d = img.data
  for (let y = 0; y < h * CELL; y++) {
    const row = Math.floor(y / CELL) * w
    for (let x = 0; x < w * CELL; x++) {
      if (isOn(d, (y * img.width + x) * 4)) counts[row + Math.floor(x / CELL)]++
    }
  }
  const on = new Uint8Array(w * h)
  const min = CELL * CELL * 0.25
  for (let i = 0; i < on.length; i++) on[i] = counts[i] >= min ? 1 : 0
  return { on, w, h }
}

function bbox(g: Grid): Box | null {
  let x0 = g.w
  let y0 = g.h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      if (!g.on[y * g.w + x]) continue
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
    }
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 }
}

/** 書いた字の位置と大きさを、お手本の字に合わせる（縦横比は保ち、面積をそろえる） */
function fitTo(src: Grid, from: Box, to: Box): Grid {
  const out = new Uint8Array(src.w * src.h)
  const raw = Math.sqrt(
    ((to.x1 - to.x0 + 1) * (to.y1 - to.y0 + 1)) / ((from.x1 - from.x0 + 1) * (from.y1 - from.y0 + 1)),
  )
  const s = clamp(raw, SCALE_MIN, SCALE_MAX)
  const fcx = (from.x0 + from.x1) / 2
  const fcy = (from.y0 + from.y1) / 2
  const tcx = (to.x0 + to.x1) / 2
  const tcy = (to.y0 + to.y1) / 2
  for (let y = 0; y < src.h; y++) {
    for (let x = 0; x < src.w; x++) {
      const sx = Math.round(fcx + (x - tcx) / s)
      const sy = Math.round(fcy + (y - tcy) / s)
      if (sx >= 0 && sy >= 0 && sx < src.w && sy < src.h && src.on[sy * src.w + sx]) out[y * src.w + x] = 1
    }
  }
  return { on: out, w: src.w, h: src.h }
}

/** r マス以内に 1 があれば 1 にする（ずれを許すため） */
function dilate(g: Grid, r: number): Uint8Array {
  const { w, h, on } = g
  const tmp = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r) && !v; k++) v = on[y * w + k]
      tmp[y * w + x] = v
    }
  }
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r) && !v; k++) v = tmp[k * w + x]
      out[y * w + x] = v
    }
  }
  return out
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
  return { on: g.on.map((v, i) => (owner[i] === k ? v : 0)), w: g.w, h: g.h }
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
  const parts = slots.map((_, k) => scoreGrid(pick(model, owner, k), pick(written, owner, k)))
  return { total: Math.round(parts.reduce((a, b) => a + b, 0) / parts.length), parts }
}

/**
 * 1字ぶんの採点。位置と大きさをお手本に合わせたうえで（大きさは SCALE_MIN〜SCALE_MAX 倍まで）、
 * 「書いた墨のうちお手本に重なる割合」と「お手本のうち墨で埋まった割合」の調和平均で決める。
 */
function scoreGrid(model: Grid, written: Grid): number {
  const mb = bbox(model)
  const wb = bbox(written)
  if (!mb || !wb) return 0
  const fitted = fitTo(written, wb, mb)
  const modelNear = dilate(model, TOLERANCE)
  const writtenNear = dilate(fitted, TOLERANCE)
  let n = 0
  let nHit = 0
  let m = 0
  let mHit = 0
  for (let i = 0; i < model.on.length; i++) {
    if (fitted.on[i]) {
      n++
      if (modelNear[i]) nHit++
    }
    if (model.on[i]) {
      m++
      if (writtenNear[i]) mHit++
    }
  }
  if (n === 0 || m === 0) return 0
  const precision = nHit / n
  const recall = mHit / m
  const f = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0
  return Math.round(100 * Math.pow(clamp((f - SCORE_FLOOR) / (1 - SCORE_FLOOR), 0, 1), SCORE_CURVE))
}

export function commentFor(score: number): string {
  if (score >= 90) return 'お見事！ 師範の腕前です'
  if (score >= 80) return '達筆です！'
  if (score >= 65) return 'よく書けました'
  if (score >= 50) return 'あと一歩！'
  return '練習あるのみ！'
}

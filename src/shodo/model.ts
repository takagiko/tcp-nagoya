/** お手本の字 */
export const MODEL_CHARS = ['永', '大', '山', '川', '水', '火', '木', '心', '花', '空', '夢', '和']

const FALLBACK_FONT = "'Yu Mincho', 'Hiragino Mincho ProN', serif"

/** index.css の --font-brush（教科書体・楷書体 → 明朝体）と同じ書体でお手本を描く */
function brushFont(): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--font-brush').trim()
  return v || FALLBACK_FONT
}

/** お手本の字を、紙の中央に大きく描く（字の実際の形に合わせて大きさと位置をそろえる） */
export function drawModel(ctx: CanvasRenderingContext2D, char: string, color: string): void {
  const W = ctx.canvas.width
  const H = ctx.canvas.height
  const font = brushFont()
  ctx.save()
  ctx.font = `700 1000px ${font}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  const m = ctx.measureText(char)
  const gw = m.actualBoundingBoxLeft + m.actualBoundingBoxRight
  const gh = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent
  const s = Math.min((W * 0.74) / gw, (H * 0.6) / gh)
  const x = W / 2 - ((m.actualBoundingBoxRight - m.actualBoundingBoxLeft) * s) / 2
  const y = H * 0.53 + ((m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) * s) / 2
  ctx.font = `700 ${1000 * s}px ${font}`
  ctx.fillStyle = color
  ctx.fillText(char, x, y)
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

/**
 * 書いた字をお手本と比べて 0〜100 点を返す。
 * 位置と大きさをお手本に合わせたうえで（大きさは SCALE_MIN〜SCALE_MAX 倍まで）、
 * 「書いた墨のうちお手本に重なる割合」と「お手本のうち墨で埋まった割合」の調和平均で決める。
 */
export function scoreWriting(ink: ImageData, char: string): number {
  const canvas = document.createElement('canvas')
  canvas.width = ink.width
  canvas.height = ink.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return 0
  drawModel(ctx, char, '#000')
  const model = toGrid(ctx.getImageData(0, 0, ink.width, ink.height), (d, i) => d[i + 3] > 128)
  const written = toGrid(ink, (d, i) => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11 < 110)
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

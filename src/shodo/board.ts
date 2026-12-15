import { StrokeRenderer, type InputPoint, type StrokeData } from './brush'
import { createPaperTexture } from './paper'

/** キャンバスの解像度。半紙（242×333mm）とほぼ同じ縦横比で、表示サイズにかかわらず固定 */
export const PAPER_WIDTH = 1200
export const PAPER_HEIGHT = 1645
const BRUSH_SIZE = 40

export type BoardState = {
  isEmpty: boolean
  canUndo: boolean
}

type HistoryEntry = { type: 'stroke' } | { type: 'clear'; strokes: StrokeData[] }

type ActiveStroke = {
  pointerId: number
  data: StrokeData
  renderer: StrokeRenderer
  rect: DOMRect
  lastMoveAt: number
}

/**
 * 半紙のキャンバス。マウス・タッチ・ペンを Pointer Events でまとめて扱い、
 * 1画ずつ記録して「戻す」「書き直す」と画像の書き出しを行う。
 */
export class ShodoBoard {
  private readonly canvas: HTMLCanvasElement
  private readonly ctx: CanvasRenderingContext2D
  private readonly paper: HTMLCanvasElement
  private readonly onChange: (state: BoardState) => void
  private strokes: StrokeData[] = []
  private history: HistoryEntry[] = []
  private active: ActiveStroke | null = null
  private raf = 0

  constructor(canvas: HTMLCanvasElement, onChange: (state: BoardState) => void) {
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D is not supported')
    this.canvas = canvas
    this.ctx = ctx
    this.onChange = onChange
    canvas.width = PAPER_WIDTH
    canvas.height = PAPER_HEIGHT
    this.paper = createPaperTexture(PAPER_WIDTH, PAPER_HEIGHT)
    this.redraw()

    canvas.addEventListener('pointerdown', this.handleDown)
    canvas.addEventListener('pointermove', this.handleMove)
    canvas.addEventListener('lostpointercapture', this.handleEnd)
    canvas.addEventListener('contextmenu', this.preventMenu)
    // キャンバスの外で指やボタンを離しても、確実に1画を終わらせる
    window.addEventListener('pointerup', this.handleEnd)
    window.addEventListener('pointercancel', this.handleEnd)
    this.emit()
  }

  destroy(): void {
    cancelAnimationFrame(this.raf)
    const canvas = this.canvas
    canvas.removeEventListener('pointerdown', this.handleDown)
    canvas.removeEventListener('pointermove', this.handleMove)
    canvas.removeEventListener('lostpointercapture', this.handleEnd)
    canvas.removeEventListener('contextmenu', this.preventMenu)
    window.removeEventListener('pointerup', this.handleEnd)
    window.removeEventListener('pointercancel', this.handleEnd)
  }

  /** 最後の1画を消す。「書き直す」の直後なら消した紙を元に戻す */
  undo(): void {
    if (this.active) return
    const last = this.history.pop()
    if (!last) return
    if (last.type === 'stroke') this.strokes.pop()
    else this.strokes = last.strokes
    this.redraw()
    this.emit()
  }

  /** 新しい半紙にする（「戻す」で元に戻せる） */
  clear(): void {
    if (this.active || this.strokes.length === 0) return
    this.history.push({ type: 'clear', strokes: this.strokes })
    this.strokes = []
    this.redraw()
    this.emit()
  }

  /** 採点用に、紙の画素を取り出す */
  getImageData(): ImageData {
    return this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height)
  }

  toBlob(): Promise<Blob | null> {
    return new Promise((resolve) => this.canvas.toBlob(resolve, 'image/png'))
  }

  private redraw(): void {
    this.ctx.drawImage(this.paper, 0, 0)
    for (const stroke of this.strokes) new StrokeRenderer(this.ctx, stroke).finish()
  }

  private emit(): void {
    this.onChange({
      isEmpty: this.strokes.length === 0 && !this.active,
      canUndo: this.history.length > 0 && !this.active,
    })
  }

  private eventTime(e: PointerEvent): number {
    const now = performance.now()
    return Math.abs(e.timeStamp - now) < 10_000 ? e.timeStamp : now
  }

  private toPoint(e: PointerEvent, rect: DOMRect): InputPoint {
    const pen = e.pointerType === 'pen' && e.pressure > 0
    return {
      x: ((e.clientX - rect.left) * this.canvas.width) / rect.width,
      y: ((e.clientY - rect.top) * this.canvas.height) / rect.height,
      t: this.eventTime(e),
      p: pen ? 0.35 + e.pressure : 1,
    }
  }

  private addPoint(a: ActiveStroke, e: PointerEvent): void {
    const pts = a.data.points
    const last = pts[pts.length - 1]
    const p = this.toPoint(e, a.rect)
    if (Math.hypot(p.x - last.x, p.y - last.y) < 0.75) return
    p.t = Math.max(p.t, last.t + 0.5)
    pts.push(p)
    a.lastMoveAt = p.t
  }

  private handleDown = (e: PointerEvent): void => {
    if (this.active) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    try {
      this.canvas.setPointerCapture(e.pointerId)
    } catch {
      // キャプチャできなくても書くことはできる
    }
    const rect = this.canvas.getBoundingClientRect()
    const first = this.toPoint(e, rect)
    const data: StrokeData = {
      seed: Math.floor(Math.random() * 2 ** 32),
      size: BRUSH_SIZE,
      points: [first],
      endT: first.t,
    }
    const renderer = new StrokeRenderer(this.ctx, data)
    renderer.update()
    this.active = { pointerId: e.pointerId, data, renderer, rect, lastMoveAt: first.t }
    this.emit()
    cancelAnimationFrame(this.raf)
    this.raf = requestAnimationFrame(this.tick)
  }

  private handleMove = (e: PointerEvent): void => {
    const a = this.active
    if (!a || e.pointerId !== a.pointerId) return
    const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []
    for (const ev of coalesced.length > 0 ? coalesced : [e]) this.addPoint(a, ev)
    a.renderer.update()
  }

  private handleEnd = (e: PointerEvent): void => {
    const a = this.active
    if (!a || e.pointerId !== a.pointerId) return
    if (e.type === 'pointerup') this.addPoint(a, e)
    const pts = a.data.points
    a.data.endT = Math.max(pts[pts.length - 1].t, this.eventTime(e))
    a.renderer.finish()
    this.strokes.push(a.data)
    this.history.push({ type: 'stroke' })
    this.active = null
    cancelAnimationFrame(this.raf)
    this.emit()
  }

  /** 筆を止めている間も時間を進め、墨がたまって線が太る様子を描く */
  private tick = (): void => {
    const a = this.active
    if (!a) return
    const now = performance.now()
    const pts = a.data.points
    const last = pts[pts.length - 1]
    if (now - last.t > 30 && now - a.lastMoveAt < 900) {
      pts.push({ x: last.x, y: last.y, t: now, p: last.p })
      a.renderer.update()
    }
    this.raf = requestAnimationFrame(this.tick)
  }

  private preventMenu = (e: Event): void => {
    e.preventDefault()
  }
}

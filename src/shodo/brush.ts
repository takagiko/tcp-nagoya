import { mulberry32 } from './random'

/** 入力点。座標はキャンバスのピクセル、t はミリ秒、p は筆圧による太さの係数 */
export type InputPoint = {
  x: number
  y: number
  t: number
  p: number
}

/** 1画ぶんの記録。同じ記録からは何度でも同じ線を描き直せる（「戻す」で使う） */
export type StrokeData = {
  seed: number
  /** 筆の基本の半径（px） */
  size: number
  points: InputPoint[]
  /** 筆を離した時刻。離す直前に止めていたかどうか（とめ／はらい）の判定に使う */
  endT: number
}

/** 筆の毛1本。筆の中心からの位置・太さ・かすれやすさを持つ */
type Bristle = {
  ox: number
  oy: number
  w: number
  th: number
  f1: number
  f2: number
  ph1: number
  ph2: number
  x: number
  y: number
  on: boolean
}

const BRISTLE_COUNT = 36
const INK = 'rgb(18, 16, 15)'
/** この長さ（px）を書くと墨がほぼなくなる */
const INK_LENGTH = 2600
/** これより速く（px/ms）筆を離すと「はらい」として先を細く抜く */
const HARAI_MIN_SPEED = 0.9

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
/** 速さ → 太さの係数。ゆっくりほど太く、速いほど細い */
const widthBySpeed = (v: number) => 0.25 + 0.75 * Math.exp(-v / 2.6)
/** 速さ → かすれ具合（0 ならかすれない） */
const drynessBySpeed = (v: number) => clamp((v - 2) / 7, 0, 0.7)

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, half: number) {
  ctx.beginPath()
  ctx.arc(x, y, half, 0, Math.PI * 2)
  ctx.fill()
}

/** 太さ half の線分を描く。長さ 0 のときは点を打つ */
function line(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, half: number) {
  if (half < 0.15) return
  if (Math.abs(x1 - x0) + Math.abs(y1 - y0) < 0.01) {
    dot(ctx, x1, y1, half)
    return
  }
  ctx.lineWidth = half * 2
  ctx.beginPath()
  ctx.moveTo(x0, y0)
  ctx.lineTo(x1, y1)
  ctx.stroke()
}

/**
 * 1画を描く筆。入力点が増えるたびに update() で続きを描き、筆を離したら finish() を呼ぶ。
 * 墨の芯（core）と毛（bristle）を重ねて描き、速さと墨の残りに応じて芯が細り、
 * 毛が抜けていくことで「かすれ」を出す。
 */
export class StrokeRenderer {
  private readonly ctx: CanvasRenderingContext2D
  private readonly data: StrokeData
  private readonly bristles: Bristle[] = []
  private processed = 0
  private r: number
  private v = 0
  /** 運筆の向きによる太さの係数（横画は細め、縦画は太め） */
  private dir = 0.92
  private ink = 1
  private dist = 0
  private x = 0
  private y = 0
  private finished = false

  constructor(ctx: CanvasRenderingContext2D, data: StrokeData) {
    this.ctx = ctx
    this.data = data
    const rand = mulberry32(data.seed)
    for (let i = 0; i < BRISTLE_COUNT; i++) {
      const angle = rand() * Math.PI * 2
      const d = Math.sqrt(rand())
      this.bristles.push({
        ox: Math.cos(angle) * d,
        oy: Math.sin(angle) * d,
        w: 0.12 + rand() * 0.14,
        th: 0.08 + rand() * 0.84,
        // かすれの筋が長く続くよう、ゆっくり変わる揺らぎにする
        f1: 0.006 + rand() * 0.01,
        f2: 0.02 + rand() * 0.025,
        ph1: rand() * Math.PI * 2,
        ph2: rand() * Math.PI * 2,
        x: 0,
        y: 0,
        on: false,
      })
    }
    // 筆を置いた瞬間（起筆）はやや太め。止めていると墨がたまってさらに太くなる
    this.r = data.size * 0.85 * (data.points[0]?.p ?? 1)
  }

  /** まだ描いていない入力点を描く */
  update(): void {
    const pts = this.data.points
    if (this.finished || pts.length === 0) return
    if (this.processed === 0) {
      const p0 = pts[0]
      this.x = p0.x
      this.y = p0.y
      this.stamp(p0.x, p0.y, this.wetness())
      this.processed = 1
    }
    for (; this.processed < pts.length; this.processed++) {
      const prev = pts[this.processed - 1]
      const cur = pts[this.processed]
      const dt = Math.max(1, cur.t - prev.t)
      const dx = cur.x - prev.x
      const dy = cur.y - prev.y
      const d = Math.hypot(dx, dy)
      this.v += (d / dt - this.v) * (1 - Math.exp(-dt / 40))
      if (d > 0.5) {
        const dirTarget = 0.84 + (0.16 * Math.abs(dy)) / d
        this.dir += (dirTarget - this.dir) * (1 - Math.exp(-d / 30))
      }
      const target = this.data.size * cur.p * this.dir * widthBySpeed(this.v)
      // 入力点どうしの中点を、入力点を制御点にした2次曲線でつなぐ（角ばらないように）
      const mx = (prev.x + cur.x) / 2
      const my = (prev.y + cur.y) / 2
      const first = this.processed === 1
      const cx = first ? (this.x + mx) / 2 : prev.x
      const cy = first ? (this.y + my) / 2 : prev.y
      this.curve(cx, cy, mx, my, target, dt)
    }
  }

  /** 筆を離したときの処理。素早く離していれば「はらい」として先を細く抜く */
  finish(): void {
    this.update()
    if (this.finished) return
    this.finished = true
    const pts = this.data.points
    if (pts.length === 0) return
    const last = pts[pts.length - 1]
    if (pts.length >= 2) {
      const target = this.data.size * last.p * this.dir * widthBySpeed(this.v)
      this.curve((this.x + last.x) / 2, (this.y + last.y) / 2, last.x, last.y, target, 8)
    }

    const { vx, vy } = this.endVelocity()
    const speed = Math.hypot(vx, vy)
    if (speed < HARAI_MIN_SPEED) return
    const r0 = this.r
    // 点のような短い画では、はらいも短くする
    const length = Math.min(r0 * clamp(1.6 + speed * 0.7, 2.4, 6.5), this.dist * 0.8 + r0 * 0.8)
    const ux = vx / speed
    const uy = vy / speed
    const steps = Math.max(8, Math.ceil(length / clamp(r0 * 0.1, 0.8, 4)))
    const ds = length / steps
    const wet0 = this.ink * (1 - drynessBySpeed(speed))
    for (let k = 1; k <= steps; k++) {
      const q = k / steps
      this.r = r0 * Math.pow(1 - q, 1.15)
      this.dist += ds
      this.stamp(this.x + ux * ds, this.y + uy * ds, wet0 * Math.pow(1 - q, 0.7))
    }
  }

  private wetness(): number {
    return this.ink * (1 - drynessBySpeed(this.v))
  }

  /** 現在位置から (ex, ey) まで、(cx, cy) を制御点にした2次曲線に沿って筆を運ぶ */
  private curve(cx: number, cy: number, ex: number, ey: number, target: number, dt: number): void {
    const sx = this.x
    const sy = this.y
    const len =
      (Math.hypot(cx - sx, cy - sy) + Math.hypot(ex - cx, ey - cy) + Math.hypot(ex - sx, ey - sy)) / 2
    const spacing = clamp(this.r * 0.2, 1.2, 7)
    const n = Math.max(1, Math.ceil(len / spacing))
    for (let k = 1; k <= n; k++) {
      const t = k / n
      const u = 1 - t
      const x = u * u * sx + 2 * u * t * cx + t * t * ex
      const y = u * u * sy + 2 * u * t * cy + t * t * ey
      const ds = Math.hypot(x - this.x, y - this.y)
      // 太さは急に変えず、進んだ距離と経過時間に応じて目標へ近づける
      this.r += (target - this.r) * (1 - Math.exp(-(ds / 24 + dt / n / 110)))
      this.dist += ds
      this.ink = Math.max(0, this.ink - ds / INK_LENGTH)
      this.stamp(x, y, this.wetness())
    }
  }

  /** 筆を (x, y) へ動かし、芯と毛の跡を残す。wet が小さいほど芯が細り、毛が抜けてかすれる */
  private stamp(x: number, y: number, wet: number): void {
    const ctx = this.ctx
    const r = this.r
    ctx.lineCap = 'round'
    ctx.strokeStyle = INK
    ctx.fillStyle = INK
    const core = r * 0.9 * smoothstep(0.32, 0.62, wet)
    if (core > 0.3) line(ctx, this.x, this.y, x, y, core)
    for (const b of this.bristles) {
      const reach = r * (1 - 0.65 * b.w)
      const bx = x + b.ox * reach
      const by = y + b.oy * reach
      const noise = 0.5 * (Math.sin(this.dist * b.f1 + b.ph1) + Math.sin(this.dist * b.f2 + b.ph2))
      const on = wet + noise * 0.12 > b.th
      if (on) {
        if (b.on) line(ctx, b.x, b.y, bx, by, b.w * r)
        else line(ctx, bx, by, bx, by, b.w * r)
      }
      b.x = bx
      b.y = by
      b.on = on
    }
    this.x = x
    this.y = y
  }

  /** 筆を離す直前（約50ms）の速度。離す前に止めていたら 0 */
  private endVelocity(): { vx: number; vy: number } {
    const pts = this.data.points
    const last = pts[pts.length - 1]
    if (pts.length < 2 || this.data.endT - last.t > 70) return { vx: 0, vy: 0 }
    let k = pts.length - 2
    while (k > 0 && last.t - pts[k].t < 50) k--
    const first = pts[k]
    const dt = Math.max(8, last.t - first.t)
    return { vx: (last.x - first.x) / dt, vy: (last.y - first.y) / dt }
  }
}

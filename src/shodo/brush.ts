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
  /** 筆の中心からの距離（0〜1）。はらいでは外側の毛から紙を離れる */
  radial: number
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

const INK = 'rgb(18, 16, 15)'
const BRISTLE_COUNT = 40

// ---- 筆の調整用パラメータ（速さの単位は キャンバスpx/ms。紙の幅が 1200px） ----
/** 太さ：止めたとき 1、とても速いとき SPEED_THIN_MIN 倍まで細る */
const SPEED_THIN_MIN = 0.38
/** 太さ：この速さで、細り幅の約 63% まで細る */
const SPEED_THIN_SCALE = 2.2
/** 太くなるときの追従距離(px)。小さいほど押し付けにすぐ反応する */
const THICKEN_DIST = 14
/** 細くなるときの追従距離(px)。大きいほど起筆から本体へなだらかに細る */
const THIN_DIST = 36
/** 速さの平滑化の時定数(ms) */
const SPEED_SMOOTH_MS = 24
/** かすれ：この速さを超えるとかすれ始める */
const DRY_SPEED_START = 1.2
/** かすれ：速さがこれだけ増えると最大までかすれる */
const DRY_SPEED_RANGE = 4.5
/** かすれの最大（0〜1） */
const DRY_MAX = 0.78
/** かすれが速さに追いつくまでの距離(px)。書き始めは墨が多いので、少し進んでからかすれる */
const DRY_DIST = 70
/** この長さ(px)を書くと墨がほぼなくなる */
const INK_LENGTH = 2300
/** これより速く筆を離すと「はらい」として先を細く抜く */
const HARAI_MIN_SPEED = 0.9
/** はらいの長さ：離す速さ × この値(px)。筆の太さの HARAI_MIN_R〜HARAI_MAX_R 倍に収める */
const HARAI_PER_SPEED = 46
const HARAI_MIN_R = 2.4
const HARAI_MAX_R = 10
/** はらいの細り方。大きいほど早く細くなり、先が鋭くなる */
const HARAI_TAPER = 1.3

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
/** 速さ → 太さの係数。ゆっくりほど太く、速いほど細い */
const widthBySpeed = (v: number) => SPEED_THIN_MIN + (1 - SPEED_THIN_MIN) * Math.exp(-v / SPEED_THIN_SCALE)
/** 速さ → かすれ具合（0 ならかすれない） */
const drynessBySpeed = (v: number) => clamp((v - DRY_SPEED_START) / DRY_SPEED_RANGE, 0, 1) * DRY_MAX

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
 * 墨の芯（core）と細い毛（bristle）を重ねて描く。速さと墨の残りに応じて芯が細り、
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
  private dir = 0.9
  private ink = 1
  private dry = 0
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
        radial: d,
        w: 0.05 + rand() * 0.08,
        th: 0.06 + rand() * 0.88,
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
    // 筆を置いた瞬間（起筆）。押さえている時間が長いほど墨がたまって頭が太くなる
    this.r = data.size * 0.65 * (data.points[0]?.p ?? 1)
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
      this.v += (d / dt - this.v) * (1 - Math.exp(-dt / SPEED_SMOOTH_MS))
      if (d > 0.5) {
        const dirTarget = 0.82 + (0.18 * Math.abs(dy)) / d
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

    const { vx, vy, recent } = this.endMotion()
    const speed = Math.hypot(vx, vy)
    if (speed < HARAI_MIN_SPEED) return
    const r0 = this.r
    // 長さは離す速さで決める。ただし「はね」のような短い動きでは短く抑える
    const length = Math.min(clamp(speed * HARAI_PER_SPEED, r0 * HARAI_MIN_R, r0 * HARAI_MAX_R), recent * 0.7 + r0 * 0.8)
    const ux = vx / speed
    const uy = vy / speed
    const steps = Math.max(8, Math.ceil(length / clamp(r0 * 0.1, 1, 4)))
    const ds = length / steps
    // 速く払うほど直前までに乾いている（this.dry が大きい）ので、先がかすれる
    const wet0 = this.wetness()
    for (let k = 1; k <= steps; k++) {
      const q = k / steps
      // 毛先はまとまって細くなるが、芯よりは少し遅れて細る（筆先が割れたような抜け）
      this.r = r0 * Math.pow(1 - q, HARAI_TAPER)
      const spread = r0 * Math.pow(1 - q, HARAI_TAPER * 0.75)
      this.dist += ds
      this.stamp(this.x + ux * ds, this.y + uy * ds, wet0 * Math.pow(1 - q, 0.45), spread, q)
    }
  }

  private wetness(): number {
    return this.ink * (1 - this.dry)
  }

  /** 現在位置から (ex, ey) まで、(cx, cy) を制御点にした2次曲線に沿って筆を運ぶ */
  private curve(cx: number, cy: number, ex: number, ey: number, target: number, dt: number): void {
    const sx = this.x
    const sy = this.y
    const len =
      (Math.hypot(cx - sx, cy - sy) + Math.hypot(ex - cx, ey - cy) + Math.hypot(ex - sx, ey - sy)) / 2
    const spacing = clamp(this.r * 0.2, 1.2, 7)
    const n = Math.max(1, Math.ceil(len / spacing))
    const dtStep = dt / n
    const dryTarget = drynessBySpeed(this.v)
    for (let k = 1; k <= n; k++) {
      const t = k / n
      const u = 1 - t
      const x = u * u * sx + 2 * u * t * cx + t * t * ex
      const y = u * u * sy + 2 * u * t * cy + t * t * ey
      const ds = Math.hypot(x - this.x, y - this.y)
      // 太さは急に変えず、進んだ距離と経過時間に応じて目標へ近づける
      const follow = target > this.r ? THICKEN_DIST : THIN_DIST
      this.r += (target - this.r) * (1 - Math.exp(-(ds / follow + dtStep / 110)))
      // かすれも少しずつ。止めると筆先に墨がおりてきて、すぐ潤いが戻る
      this.dry += (dryTarget - this.dry) * (1 - Math.exp(-(ds / DRY_DIST + dtStep / 80)))
      this.dist += ds
      this.ink = Math.max(0, this.ink - ds / INK_LENGTH)
      this.stamp(x, y, this.wetness())
    }
  }

  /**
   * 筆を (x, y) へ動かし、芯と毛の跡を残す。wet が小さいほど芯が細り、毛が抜けてかすれる。
   * spread は毛の広がり（ふだんは筆の半径と同じ）、lift ははらいで筆を持ち上げた割合（0〜1）
   */
  private stamp(x: number, y: number, wet: number, spread = this.r, lift = 0): void {
    const ctx = this.ctx
    const r = this.r
    // ほとんど動いていないのに太さだけ変わると、毛の線が放射状に飛び出してでこぼこになる
    const moved = Math.hypot(x - this.x, y - this.y) > 0.5
    ctx.lineCap = 'round'
    ctx.strokeStyle = INK
    ctx.fillStyle = INK
    const core = r * 0.92 * smoothstep(0.36, 0.82, wet)
    if (core > 0.3) line(ctx, this.x, this.y, x, y, core)
    for (const b of this.bristles) {
      const reach = spread * (1 - 0.65 * b.w)
      const bx = x + b.ox * reach
      const by = y + b.oy * reach
      const noise = 0.5 * (Math.sin(this.dist * b.f1 + b.ph1) + Math.sin(this.dist * b.f2 + b.ph2))
      const on = wet + noise * 0.14 > b.th && b.radial < 1.05 - lift * 0.8
      // 止めている間は芯だけを太らせる（毛の丸い跡がでこぼこに残らないように）
      if (on && moved) {
        if (b.on) line(ctx, b.x, b.y, bx, by, b.w * r)
        else line(ctx, bx, by, bx, by, b.w * r)
      }
      b.x = bx
      b.y = by
      if (moved) b.on = on
    }
    this.x = x
    this.y = y
  }

  /**
   * 筆を離す直前の動き。vx, vy は直前約30msの速度（離す前に止めていたら 0）、
   * recent は直前60msに動いた距離
   */
  private endMotion(): { vx: number; vy: number; recent: number } {
    const pts = this.data.points
    const last = pts[pts.length - 1]
    if (pts.length < 2 || this.data.endT - last.t > 70) return { vx: 0, vy: 0, recent: 0 }
    // 向きは最後の動きに合わせる（窓が長いと、曲がり角の手前の向きに引っぱられる）
    let k = pts.length - 2
    while (k > 0 && last.t - pts[k].t < 30) k--
    const first = pts[k]
    const dt = Math.max(8, last.t - first.t)
    let recent = 0
    for (let i = pts.length - 1; i > 0 && last.t - pts[i - 1].t <= 60; i--) {
      recent += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
    }
    return { vx: (last.x - first.x) / dt, vy: (last.y - first.y) / dt, recent }
  }
}

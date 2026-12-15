import { mulberry32 } from './random'

/** 半紙の質感（生成り色、ゆるい色ムラ、細かい粒、和紙の繊維）を描いたキャンバスを作る */
export function createPaperTexture(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  const rand = mulberry32(20261215)

  ctx.fillStyle = '#f6f2e7'
  ctx.fillRect(0, 0, width, height)

  // ゆるやかな色ムラ
  for (let i = 0; i < 14; i++) {
    const x = rand() * width
    const y = rand() * height
    const r = (0.15 + rand() * 0.35) * width
    const light = rand() < 0.5
    const color = light ? '255, 255, 250' : '225, 214, 190'
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, `rgba(${color}, ${light ? 0.35 : 0.18})`)
    g.addColorStop(1, `rgba(${color}, 0)`)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, width, height)
  }

  // 細かい粒状のムラ
  const img = ctx.getImageData(0, 0, width, height)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * 9
    d[i] += n
    d[i + 1] += n
    d[i + 2] += n
  }
  ctx.putImageData(img, 0, 0)

  // 和紙の繊維
  ctx.lineCap = 'round'
  for (let i = 0; i < 1400; i++) {
    const x = rand() * width
    const y = rand() * height
    const len = 6 + rand() * 26
    const angle = rand() * Math.PI * 2
    const bend = (rand() - 0.5) * len * 0.6
    const ex = x + Math.cos(angle) * len
    const ey = y + Math.sin(angle) * len
    const mx = (x + ex) / 2 - Math.sin(angle) * bend
    const my = (y + ey) / 2 + Math.cos(angle) * bend
    ctx.strokeStyle =
      rand() < 0.7
        ? `rgba(160, 145, 120, ${0.05 + rand() * 0.08})`
        : `rgba(255, 255, 255, ${0.25 + rand() * 0.3})`
    ctx.lineWidth = 0.6 + rand() * 1.1
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.quadraticCurveTo(mx, my, ex, ey)
    ctx.stroke()
  }

  return canvas
}

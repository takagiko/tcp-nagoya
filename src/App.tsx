import { useEffect, useRef } from 'react'
import './App.css'

// 動作確認用の最小デモ：クリックした場所に花火が上がる Canvas アニメーション。
// 「ブラウザ完結・外部依存なし・即デモ可能」という当日構成の確認を兼ねています。
// 本番の開発では、このファイルを丸ごと置き換えてください。

type Particle = {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  color: string
}

const COLORS = ['#ffd166', '#ef476f', '#06d6a0', '#118ab2', '#c77dff', '#ff9f1c']

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let particles: Particle[] = []
    let raf = 0

    const resize = () => {
      canvas.width = canvas.clientWidth * window.devicePixelRatio
      canvas.height = canvas.clientHeight * window.devicePixelRatio
    }
    resize()
    window.addEventListener('resize', resize)

    const launch = (x: number, y: number) => {
      const color = COLORS[Math.floor(Math.random() * COLORS.length)]
      const count = 90
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.15
        const speed = (Math.random() * 0.6 + 0.4) * 5.2
        const maxLife = 55 + Math.random() * 35
        particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: maxLife,
          maxLife,
          color,
        })
      }
    }

    const tick = () => {
      ctx.fillStyle = 'rgba(5, 8, 20, 0.22)'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      particles = particles.filter((p) => p.life > 0)
      for (const p of particles) {
        p.x += p.vx
        p.y += p.vy
        p.vy += 0.045 // gravity
        p.vx *= 0.985
        p.vy *= 0.985
        p.life -= 1
        const alpha = Math.max(p.life / p.maxLife, 0)
        ctx.globalAlpha = alpha
        ctx.fillStyle = p.color
        ctx.beginPath()
        ctx.arc(p.x, p.y, 2.1, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    // 起動直後に1発、デモとして自動で打ち上げる
    const t = window.setTimeout(() => {
      launch(canvas.width * (0.35 + Math.random() * 0.3), canvas.height * 0.35)
    }, 500)

    const onClick = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect()
      launch(
        (e.clientX - rect.left) * window.devicePixelRatio,
        (e.clientY - rect.top) * window.devicePixelRatio,
      )
    }
    canvas.addEventListener('click', onClick)

    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(t)
      window.removeEventListener('resize', resize)
      canvas.removeEventListener('click', onClick)
    }
  }, [])

  return (
    <div className="app">
      <header className="hud">
        <h1>TCP NAGOYA Template</h1>
        <p>クリックすると花火が上がります（動作確認用デモ）</p>
      </header>
      <canvas ref={canvasRef} className="stage" />
    </div>
  )
}

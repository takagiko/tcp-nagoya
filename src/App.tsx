import { useEffect, useRef, useState } from 'react'
import { PAPER_HEIGHT, PAPER_WIDTH, ShodoBoard, type BoardState } from './shodo/board'
import './App.css'

const PAPER_RATIO = PAPER_WIDTH / PAPER_HEIGHT

function fileName(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `shodo-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.png`
}

export default function App() {
  const stageRef = useRef<HTMLElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const boardRef = useRef<ShodoBoard | null>(null)
  const [board, setBoard] = useState<BoardState>({ isEmpty: true, canUndo: false })
  const [paper, setPaper] = useState({ width: 0, height: 0 })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const b = new ShodoBoard(canvas, setBoard)
    boardRef.current = b
    return () => {
      b.destroy()
      boardRef.current = null
    }
  }, [])

  // 画面の大きさに合わせて、半紙の縦横比を保ったまま最大の大きさで表示する
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const fit = () => {
      const width = Math.floor(Math.min(stage.clientWidth, stage.clientHeight * PAPER_RATIO))
      setPaper({ width, height: Math.floor(width / PAPER_RATIO) })
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(stage)
    return () => observer.disconnect()
  }, [])

  // PC では Ctrl+Z（Mac は ⌘+Z）でも戻せる
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        boardRef.current?.undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const save = async () => {
    const blob = await boardRef.current?.toBlob()
    if (!blob) return
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName()
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  return (
    <div className="app">
      <header className="title">
        <span className="seal" aria-hidden="true">
          書
        </span>
        <h1>オンライン書道</h1>
      </header>

      <main className="stage" ref={stageRef}>
        <div className="paper" style={{ width: paper.width, height: paper.height }}>
          <canvas ref={canvasRef} className="paper-canvas" aria-label="半紙。指・マウス・ペンで書けます" />
          <div className="bunchin" aria-hidden="true" />
          {board.isEmpty && (
            <div className="hint" aria-hidden="true">
              <p className="hint-main">ここに書いてみよう</p>
              <p className="hint-sub">
                ゆっくり動かすと太く
                <br />
                すばやく払うと細く抜けます
              </p>
            </div>
          )}
        </div>
      </main>

      <nav className="toolbar">
        <button type="button" onClick={() => boardRef.current?.undo()} disabled={!board.canUndo}>
          戻す
        </button>
        <button type="button" onClick={() => boardRef.current?.clear()} disabled={board.isEmpty}>
          書き直す
        </button>
        <button type="button" className="primary" onClick={save} disabled={board.isEmpty}>
          保存
        </button>
      </nav>
    </div>
  )
}

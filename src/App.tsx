import { useEffect, useRef, useState } from 'react'
import { PAPER_HEIGHT, PAPER_WIDTH, ShodoBoard, type BoardState } from './shodo/board'
import { LEVELS, commentFor, drawGuides, drawModel, scoreWriting, slotsFor, type LevelId } from './shodo/model'
import './App.css'

const PAPER_RATIO = PAPER_WIDTH / PAPER_HEIGHT

type Mode = 'free' | 'trace' | 'test'
/** 採点モードの段階：お手本を見せる → 書く → 結果 */
type Phase = 'preview' | 'writing' | 'result'

const MODES: { id: Mode; label: string }[] = [
  { id: 'free', label: '自由' },
  { id: 'trace', label: 'なぞる' },
  { id: 'test', label: '採点' },
]

const MODEL_COLOR = {
  trace: 'rgba(40, 36, 32, 0.17)',
  preview: 'rgba(40, 36, 32, 0.38)',
  result: 'rgba(200, 40, 30, 0.33)',
}
/** 四字熟語の4つの枠を区切る点線 */
const GUIDE_COLOR = 'rgba(40, 36, 32, 0.16)'

const levelOf = (id: LevelId) => LEVELS.find((l) => l.id === id) ?? LEVELS[0]

function fileName(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `shodo-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.png`
}

export default function App() {
  const stageRef = useRef<HTMLElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const modelRef = useRef<HTMLCanvasElement>(null)
  const boardRef = useRef<ShodoBoard | null>(null)
  const [board, setBoard] = useState<BoardState>({ isEmpty: true, canUndo: false })
  const [paper, setPaper] = useState({ width: 0, height: 0 })
  const [mode, setMode] = useState<Mode>('free')
  const [levelId, setLevelId] = useState<LevelId>('easy')
  const [itemIndex, setItemIndex] = useState(0)
  const [phase, setPhase] = useState<Phase>('writing')
  const [round, setRound] = useState(0)
  const [countdown, setCountdown] = useState(0)
  const [result, setResult] = useState<{ score: number; parts: number[]; comment: string } | null>(null)
  const level = levelOf(levelId)
  const item = level.items[itemIndex % level.items.length]
  const isYoji = levelId === 'yoji'
  const previewSeconds = level.previewSeconds
  const inTest = mode === 'test'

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

  // 採点モード：お手本を数秒見せたら消して、書く段階へ
  useEffect(() => {
    if (mode !== 'test' || phase !== 'preview') return
    let left = previewSeconds
    const id = window.setInterval(() => {
      left -= 1
      if (left <= 0) {
        window.clearInterval(id)
        setPhase('writing')
      } else {
        setCountdown(left)
      }
    }, 1000)
    return () => window.clearInterval(id)
  }, [mode, phase, round, previewSeconds])

  // お手本を、墨の上に重ねたキャンバスへ描く（四字熟語は、書く枠の点線も）
  const modelColor =
    mode === 'trace' ? MODEL_COLOR.trace : inTest && phase !== 'writing' ? MODEL_COLOR[phase] : null
  const showGuides = mode !== 'free'
  useEffect(() => {
    const c = modelRef.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    ctx.clearRect(0, 0, c.width, c.height)
    if (showGuides) drawGuides(ctx, item, GUIDE_COLOR)
    if (modelColor) drawModel(ctx, item, modelColor)
  }, [modelColor, item, showGuides])

  const startPreview = (seconds = previewSeconds) => {
    setResult(null)
    setCountdown(seconds)
    setPhase('preview')
    setRound((r) => r + 1)
  }

  const changeMode = (next: Mode) => {
    if (next === mode) return
    boardRef.current?.clear()
    setMode(next)
    if (next === 'test') startPreview()
    else {
      setResult(null)
      setPhase('writing')
    }
  }

  const changeLevel = (next: LevelId) => {
    if (next === levelId) return
    boardRef.current?.clear()
    setLevelId(next)
    setItemIndex(0)
    if (inTest) startPreview(levelOf(next).previewSeconds)
  }

  const nextItem = () => {
    boardRef.current?.clear()
    setItemIndex((i) => (i + 1) % level.items.length)
    if (inTest) startPreview()
  }

  const retry = () => {
    boardRef.current?.clear()
    startPreview()
  }

  const grade = () => {
    const b = boardRef.current
    if (!b) return
    const { total, parts } = scoreWriting(b.getImageData(), item)
    setResult({ score: total, parts, comment: commentFor(total) })
    setPhase('result')
  }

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

  const hint =
    mode === 'free'
      ? { main: 'ここに書いてみよう', sub: ['ゆっくり動かすと太く', 'すばやく払うと細く抜けます'] }
      : inTest && phase === 'writing'
        ? isYoji
          ? { main: 'お手本を思い出して書こう', sub: ['右上から縦に、1ますに1字ずつ', '書けたら「採点する」を押してください'] }
          : { main: 'お手本を思い出して書こう', sub: ['書けたら「採点する」を', '押してください'] }
        : null

  return (
    <div className="app">
      <header className="title">
        <span className="seal" aria-hidden="true">
          書
        </span>
        <h1>オンライン書道</h1>
      </header>

      <div className="modes" role="tablist" aria-label="モード">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={mode === m.id}
            className={mode === m.id ? 'active' : ''}
            onClick={() => changeMode(m.id)}
          >
            {m.label}
          </button>
        ))}
        {mode !== 'free' && (
          <button
            type="button"
            className={isYoji ? 'next-char yoji' : 'next-char'}
            onClick={nextItem}
            disabled={inTest && phase === 'preview'}
          >
            <span className="next-char-glyph">{item}</span>
            {isYoji ? '次へ' : '次の字'} ▶
          </button>
        )}
      </div>

      {mode !== 'free' && (
        <div className="levels" role="tablist" aria-label="むずかしさ">
          {LEVELS.map((l) => (
            <button
              key={l.id}
              type="button"
              role="tab"
              aria-selected={levelId === l.id}
              className={levelId === l.id ? 'active' : ''}
              onClick={() => changeLevel(l.id)}
            >
              {l.label}
            </button>
          ))}
        </div>
      )}

      <main className="stage" ref={stageRef}>
        <div className="paper" style={{ width: paper.width, height: paper.height }}>
          <canvas ref={canvasRef} className="paper-canvas" aria-label="半紙。指・マウス・ペンで書けます" />
          <canvas
            ref={modelRef}
            className="model-canvas"
            width={PAPER_WIDTH}
            height={PAPER_HEIGHT}
            aria-hidden="true"
          />
          <div className="bunchin" aria-hidden="true" />
          {hint && board.isEmpty && (
            <div className="hint" aria-hidden="true">
              <p className="hint-main">{hint.main}</p>
              <p className="hint-sub">
                {hint.sub[0]}
                <br />
                {hint.sub[1]}
              </p>
            </div>
          )}
          {inTest && phase === 'preview' && (
            <div className="cover preview">
              <p className="cover-label">よく見て覚えよう</p>
              <p className="countdown">{countdown}</p>
            </div>
          )}
          {inTest && phase === 'result' && result && (
            <div className="cover result">
              <div className="score">
                <span className="score-num">{result.score}</span>
                <span className="score-unit">点</span>
              </div>
              {result.parts.length > 1 &&
                slotsFor(item).map((s, i) => (
                  <span
                    key={i}
                    className="part-score"
                    style={{ left: `${s.cx * 100}%`, top: `${(s.cy + s.h / 2) * 100}%` }}
                  >
                    {s.char} {result.parts[i]}点
                  </span>
                ))}
              <p className="score-comment">{result.comment}</p>
            </div>
          )}
        </div>
      </main>

      <nav className="toolbar">
        {inTest && phase === 'result' ? (
          <>
            <button type="button" onClick={retry}>
              もう一度
            </button>
            <button type="button" onClick={nextItem}>
              {isYoji ? '次の熟語' : '次の字'}
            </button>
            <button type="button" className="primary" onClick={save}>
              保存
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => boardRef.current?.undo()}
              disabled={!board.canUndo || (inTest && phase === 'preview')}
            >
              戻す
            </button>
            <button type="button" onClick={() => boardRef.current?.clear()} disabled={board.isEmpty}>
              書き直す
            </button>
            {inTest ? (
              <button type="button" className="primary" onClick={grade} disabled={board.isEmpty || phase !== 'writing'}>
                採点する
              </button>
            ) : (
              <button type="button" className="primary" onClick={save} disabled={board.isEmpty}>
                保存
              </button>
            )}
          </>
        )}
      </nav>
    </div>
  )
}

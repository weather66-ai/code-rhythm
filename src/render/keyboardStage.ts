import { FEEDBACK_COLOR, FEEDBACK_LABEL, FEEDBACK_TTL_MS, STAGE } from '../config'
import { charToKey, codeLabel, codeToChar } from '../input/keymap'
import type { ChartFile, Feedback, FeedbackKind, Note } from '../types'
import { noteRisePx, type ScrollSpec } from './scroll'

const FONT_STACK = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'

/** 黑绿主色。所有颜色集中在这里，方便整体调色。 */
const COLOR = {
  bg: '#050c08',
  beat: 'rgba(77, 255, 159, 0.045)',
  beatHit: 'rgba(77, 255, 159, 0.105)',
  beatBar: 'rgba(77, 255, 159, 0.18)',
  lane: 'rgba(77, 255, 159, 0.075)',
  key: '#081510',
  keyEdge: '#183425',
  keyText: '#5f8f74',
  keySub: '#2f5a43',
  keyTarget: '#0d2a1b',
  keyTargetEdge: '#4dff9f',
  keyTargetText: '#d9ffea',
  keyDown: '#4dff9f',
  keyDownText: '#03210f',
  card: 'rgba(77, 255, 159, 0.15)',
  cardNow: 'rgba(77, 255, 159, 0.3)',
  cardEdge: 'rgba(77, 255, 159, 0.7)',
  cardEdgeDim: 'rgba(77, 255, 159, 0.28)',
  shift: '#8affd6',
  cardText: '#e6fff1',
  cardTextDim: '#8ec7a8',
  landing: 'rgba(77, 255, 159, 0.5)',
} as const

/**
 * 键盘四行，顺序与真实键盘一致。只放谱面可能用到的键，
 * 不含 Tab/Caps/Shift 这些修饰键——它们不是音符，画出来只会分散注意力。
 */
const ROWS: readonly (readonly string[])[] = [
  ['Backquote', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'],
  ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'BracketLeft', 'BracketRight', 'Backslash'],
  ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote'],
  ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash'],
]

/** 最宽的一行，决定键帽宽度 */
const WIDEST_ROW = 13

interface KeyRect {
  code: string
  x: number
  y: number
  w: number
  h: number
  /** 键帽正面的字符 */
  label: string
  /** Shift 后的符号，和主标签不同才显示（字母的大小写不算换键） */
  sub: string | null
}

interface PressState {
  at: number
  held: boolean
}

interface FlashState {
  code: string
  kind: FeedbackKind
  /** 发生时的歌曲时间 */
  atMs: number
}

function subLabel(code: string): string | null {
  const shifted = codeToChar(code, true)
  if (!shifted || shifted.length !== 1) return null
  const plain = codeLabel(code)
  return shifted.toLowerCase() === plain.toLowerCase() ? null : shifted
}

/** 旋律音高 → 卡片色相：低音偏绿，高音偏青，仍留在黑绿主色里。 */
function pitchHue(midi: number | null): number {
  if (midi === null) return 150
  const t = Math.min(1, Math.max(0, (midi - 55) / 30))
  return 150 + t * 34
}

/**
 * 右侧键盘舞台：四行键帽铺在底部，字符卡片沿目标键正上方落向键帽，
 * 底边碰到键帽上沿就是该按的时刻。
 *
 * 纵向位置来自 `scroll.ts`：坐标系是"拍"，一屏固定 leadBeats 拍，
 * 所以谱面越密/越快，画面里的音符自然流得更快，落点仍旧精确。
 *
 * 渲染不参与判定，时间只来自参数 `nowMs`（歌曲时间），暂停时整体冻住。
 */
export class KeyboardStage {
  private readonly ctx: CanvasRenderingContext2D
  private chart: ChartFile | null = null
  private notes: readonly Note[] = []
  private beatMs = 500
  private leadBeats = 4
  private fallAccel = 0

  private readonly keys = new Map<string, KeyRect>()
  private readonly pressed = new Map<string, PressState>()
  private flash: FlashState | null = null
  private feedback: Feedback | null = null

  private width = 1
  private height = 1
  private keyTop = 1
  private fallTop = 8
  private travel = 1
  private cardH = 24
  private padX = 12

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('浏览器不支持 Canvas 2D')
    this.ctx = ctx
    this.resize()
    new ResizeObserver(() => this.resize()).observe(canvas)
  }

  /* ------------------------------ 关卡 ------------------------------ */

  /** 换关：只换数据，不重建画布和监听。 */
  setLevel(chart: ChartFile, notes: readonly Note[]): void {
    this.chart = chart
    this.notes = notes
    this.beatMs = 60000 / chart.bpm
    this.leadBeats = chart.music.leadBeats
    this.fallAccel = chart.music.fallAccel
    this.pressed.clear()
    this.clearFeedback()
  }

  /* ------------------------------ 尺寸 ------------------------------ */

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect()
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const width = Math.max(1, Math.round(rect.width))
    const height = Math.max(1, Math.round(rect.height))
    this.canvas.width = Math.round(width * dpr)
    this.canvas.height = Math.round(height * dpr)
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.width = width
    this.height = height
    this.layout()
  }

  private layout(): void {
    const { width, height } = this
    const gap = Math.max(4, Math.round(width * 0.008))
    const padX = Math.max(10, Math.round(width * 0.018))
    const bottomPad = Math.max(8, Math.round(height * 0.018))
    const keyH = Math.max(24, Math.min(44, Math.round(height * 0.078)))
    const rowGap = Math.max(4, Math.round(keyH * 0.18))
    const keyW = Math.max(16, Math.floor((width - padX * 2 - gap * (WIDEST_ROW - 1)) / WIDEST_ROW))

    const keyboardH = ROWS.length * keyH + (ROWS.length - 1) * rowGap
    let y = Math.round(height - bottomPad - keyboardH)

    this.padX = padX
    this.keyTop = y
    this.cardH = Math.max(18, Math.min(30, Math.round(keyW * 0.68)))
    this.fallTop = Math.max(4, Math.round(height * 0.015))
    this.travel = Math.max(24, y - this.cardH - this.fallTop)

    this.keys.clear()
    for (const row of ROWS) {
      const rowW = row.length * keyW + (row.length - 1) * gap
      let x = Math.round((width - rowW) / 2)
      for (const code of row) {
        this.keys.set(code, {
          code,
          x,
          y,
          w: keyW,
          h: keyH,
          label: codeLabel(code),
          sub: subLabel(code),
        })
        x += keyW + gap
      }
      y += keyH + rowGap
    }
  }

  /* ------------------------------ 外部状态 ------------------------------ */

  /** 物理按下：键帽立即点亮，直到松开（外加一点余辉）。 */
  press(code: string): void {
    this.pressed.set(code, { at: performance.now(), held: true })
  }

  release(code: string): void {
    if (!this.pressed.has(code)) return
    this.pressed.set(code, { at: performance.now(), held: false })
  }

  showFeedback(feedback: Feedback): void {
    this.feedback = feedback
    const spec = charToKey(feedback.char)
    if (spec) this.flash = { code: spec.code, kind: feedback.kind, atMs: feedback.atMs }
  }

  clearFeedback(): void {
    this.feedback = null
    this.flash = null
  }

  /** 重开一局时清掉上一局残留的按键发光。 */
  reset(): void {
    this.pressed.clear()
    this.clearFeedback()
  }

  /* ------------------------------ 绘制 ------------------------------ */

  private get scrollSpec(): ScrollSpec {
    return { leadBeats: this.leadBeats, travel: this.travel, fallAccel: this.fallAccel }
  }

  /**
   * @param nowMs  歌曲时间（毫秒），已扣掉校准偏移
   * @param cursor 下一个待判定音符的下标
   */
  draw(nowMs: number, cursor: number): void {
    if (this.width < 40 || this.height < 80) return

    const ctx = this.ctx
    ctx.clearRect(0, 0, this.width, this.height)
    ctx.fillStyle = COLOR.bg
    ctx.fillRect(0, 0, this.width, this.height)
    if (!this.chart) return

    const nowBeat = nowMs / this.beatMs
    const current = this.notes[cursor]
    this.drawBeatGrid(nowBeat)
    if (current) this.drawLane(current)
    this.drawKeyboard(nowMs, nowBeat, current)
    this.drawLanding(nowBeat)
    this.drawNotes(nowBeat, cursor)
    this.drawFeedback(nowMs)
  }

  /**
   * 一拍一条淡线、有鼓点的拍更亮、小节头最亮。
   * 三条线用的是同一个下落映射，所以网格线穿过判定线的瞬间就是鼓点响的瞬间。
   */
  private drawBeatGrid(nowBeat: number): void {
    const ctx = this.ctx
    const chart = this.chart
    if (!chart) return
    const spec = this.scrollSpec
    const beatsPerBar = chart.beatsPerBar
    const first = Math.floor(nowBeat)
    const last = Math.ceil(nowBeat + this.leadBeats) + 1

    ctx.lineWidth = 1
    for (let beat = first; beat <= last; beat++) {
      const rise = noteRisePx(beat - nowBeat, spec)
      const y = Math.round(this.keyTop - rise) + 0.5
      if (y < 0 || y > this.keyTop) continue
      const inBar = ((beat % beatsPerBar) + beatsPerBar) % beatsPerBar
      const isBar = inBar === 0
      const hasHit = chart.drums.kick.includes(inBar) || chart.drums.snare.includes(inBar)
      ctx.strokeStyle = isBar ? COLOR.beatBar : hasHit ? COLOR.beatHit : COLOR.beat
      ctx.beginPath()
      ctx.moveTo(this.padX, y)
      ctx.lineTo(this.width - this.padX, y)
      ctx.stroke()
    }
  }

  /** 当前音符所在键位的一道光柱，让眼睛先找到列。 */
  private drawLane(note: Note): void {
    const key = this.keys.get(note.code)
    if (!key) return
    const ctx = this.ctx
    const gradient = ctx.createLinearGradient(0, this.fallTop, 0, this.keyTop)
    gradient.addColorStop(0, 'rgba(77, 255, 159, 0)')
    gradient.addColorStop(1, COLOR.lane)
    ctx.fillStyle = gradient
    ctx.fillRect(key.x, this.fallTop, key.w, this.keyTop - this.fallTop)
  }

  private drawKeyboard(nowMs: number, nowBeat: number, current: Note | undefined): void {
    const ctx = this.ctx
    const now = performance.now()
    const pulse = 0.5 + 0.5 * Math.sin(nowBeat * Math.PI * 2)

    for (const key of this.keys.values()) {
      const press = this.pressed.get(key.code)
      const heat = press ? (press.held ? 1 : Math.max(0, 1 - (now - press.at) / 180)) : 0
      const isTarget = current?.code === key.code

      const x = Math.round(key.x) + 0.5
      const y = Math.round(key.y) + 0.5
      const w = Math.round(key.w)
      const h = Math.round(key.h)
      const radius = Math.min(8, Math.round(h * 0.2))

      ctx.beginPath()
      ctx.roundRect(x, y, w, h, radius)
      ctx.fillStyle = isTarget ? COLOR.keyTarget : COLOR.key
      ctx.fill()

      if (heat > 0) {
        ctx.globalAlpha = heat * 0.92
        ctx.fillStyle = COLOR.keyDown
        ctx.fill()
        ctx.globalAlpha = 1
      }

      const flash = this.flash
      if (flash && flash.code === key.code) {
        const t = (nowMs - flash.atMs) / FEEDBACK_TTL_MS
        if (t >= 0 && t < 1) {
          ctx.globalAlpha = (1 - t) * 0.65
          ctx.fillStyle = FEEDBACK_COLOR[flash.kind]
          ctx.fill()
          ctx.globalAlpha = 1
        }
      }

      // 边框：按下的键 -> 目标键 -> 普通键
      ctx.lineWidth = isTarget || heat > 0 ? 2 : 1
      ctx.strokeStyle =
        heat > 0.35
          ? COLOR.keyDown
          : isTarget
            ? `rgba(77, 255, 159, ${0.5 + 0.45 * pulse})`
            : COLOR.keyEdge
      ctx.stroke()

      // 键帽文字
      const hot = heat > 0.35
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = hot ? COLOR.keyDownText : isTarget ? COLOR.keyTargetText : COLOR.keyText
      ctx.font = `600 ${Math.max(11, Math.round(h * 0.4))}px ${FONT_STACK}`
      ctx.fillText(key.label, x + w / 2, y + h / 2 + (key.sub ? 3 : 0))

      if (key.sub) {
        ctx.textAlign = 'right'
        ctx.textBaseline = 'top'
        ctx.fillStyle = hot ? 'rgba(3, 33, 15, 0.7)' : isTarget ? COLOR.shift : COLOR.keySub
        ctx.font = `500 ${Math.max(8, Math.round(h * 0.24))}px ${FONT_STACK}`
        ctx.fillText(key.sub, x + w - 4, y + 4)
      }
    }
  }

  /** 判定线：每拍亮一次，肉眼能对上前进的节奏。 */
  private drawLanding(nowBeat: number): void {
    const ctx = this.ctx
    const y = Math.round(this.keyTop) - 0.5
    const beatPhase = nowBeat - Math.floor(nowBeat)
    const glow = 0.35 + 0.5 * Math.pow(1 - beatPhase, 2)

    const gradient = ctx.createLinearGradient(this.padX, 0, this.width - this.padX, 0)
    gradient.addColorStop(0, 'rgba(77, 255, 159, 0)')
    gradient.addColorStop(0.5, `rgba(77, 255, 159, ${glow.toFixed(3)})`)
    gradient.addColorStop(1, 'rgba(77, 255, 159, 0)')
    ctx.fillStyle = gradient
    ctx.fillRect(this.padX, y < 1 ? 1 : y, this.width - this.padX * 2, 1)
  }

  private drawNotes(nowBeat: number, cursor: number): void {
    const ctx = this.ctx
    const spec = this.scrollSpec
    const lead = this.leadBeats

    // 判定线以下不许画：过线的卡片淡出时不至于糊在键帽上
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, this.width, this.keyTop)
    ctx.clip()

    for (let i = cursor; i < this.notes.length; i++) {
      if (i - cursor >= STAGE.maxNotes) break
      const note = this.notes[i]
      if (!note) break

      const remaining = note.beat - nowBeat
      if (remaining > lead) break

      const key = this.keys.get(note.code)
      if (!key) continue

      const bottom = this.keyTop - noteRisePx(remaining, spec)
      const top = bottom - this.cardH
      // 过线后还没被判定的音符继续往下走一点再淡出，别像凭空消失
      const alpha = remaining < 0 ? Math.max(0, 1 + (remaining / lead) * 5) : 1
      if (alpha <= 0.02) continue

      const cardW = Math.max(16, Math.round(key.w) - 6)
      const x = Math.round(key.x + (key.w - cardW) / 2)
      const y = Math.round(top)
      const isCurrent = i === cursor
      const hue = pitchHue(note.midi)

      ctx.globalAlpha = alpha
      ctx.beginPath()
      ctx.roundRect(x, y, cardW, this.cardH, 5)
      ctx.fillStyle = isCurrent
        ? `hsla(${hue}, 100%, 72%, 0.34)`
        : `hsla(${hue}, 100%, 72%, 0.16)`
      ctx.fill()
      ctx.lineWidth = isCurrent ? 2 : 1
      ctx.strokeStyle = isCurrent
        ? `hsla(${hue}, 100%, 74%, 0.85)`
        : note.shift
          ? COLOR.shift
          : COLOR.cardEdgeDim
      ctx.stroke()

      // Shift 音符在左侧加一道竖条，一眼看出要按住 Shift
      if (note.shift) {
        ctx.fillStyle = COLOR.shift
        ctx.beginPath()
        ctx.roundRect(x + 2, y + 4, 2, this.cardH - 8, 1)
        ctx.fill()
      }

      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = isCurrent ? COLOR.cardText : COLOR.cardTextDim
      ctx.font = `700 ${Math.max(11, Math.round(this.cardH * 0.56))}px ${FONT_STACK}`
      ctx.fillText(note.char, x + cardW / 2, y + this.cardH / 2)
      ctx.globalAlpha = 1
    }
    ctx.restore()
  }

  /**
   * 判定反馈贴在舞台顶部：那是下落窗口的最远端，卡片正好落到这儿时还有一整屏要落，
   * 所以不会和"要按的那个字"抢视线。加个底色，卡片从后面经过也读得清。
   */
  private drawFeedback(nowMs: number): void {
    const feedback = this.feedback
    if (!feedback) return
    const t = (nowMs - feedback.atMs) / FEEDBACK_TTL_MS
    if (t < 0 || t > 1) return

    const ctx = this.ctx
    const alpha = 1 - t
    const label = FEEDBACK_LABEL[feedback.kind]
    const detail =
      (feedback.kind === 'perfect' || feedback.kind === 'good') && feedback.offsetMs !== 0
        ? `${feedback.offsetMs > 0 ? '+' : ''}${Math.round(feedback.offsetMs)}ms`
        : ''

    const fontPx = Math.max(15, Math.round(this.height * 0.03))
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.font = `700 ${fontPx}px ${FONT_STACK}`
    const labelW = ctx.measureText(label).width
    ctx.font = `500 ${Math.max(10, Math.round(fontPx * 0.62))}px ${FONT_STACK}`
    const detailW = detail ? ctx.measureText(detail).width + 8 : 0

    const padX = 12
    const boxW = labelW + detailW + padX * 2
    const boxH = Math.round(fontPx * 1.7)
    const boxX = Math.round((this.width - boxW) / 2)
    const boxY = Math.max(6, this.fallTop + 2)
    const radius = Math.min(9, Math.round(boxH / 2))

    ctx.beginPath()
    ctx.roundRect(boxX, boxY, boxW, boxH, radius)
    ctx.fillStyle = 'rgba(5, 12, 8, 0.82)'
    ctx.fill()
    ctx.lineWidth = 1
    ctx.strokeStyle = `${FEEDBACK_COLOR[feedback.kind]}66`
    ctx.stroke()

    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = FEEDBACK_COLOR[feedback.kind]
    ctx.font = `700 ${fontPx}px ${FONT_STACK}`
    ctx.fillText(label, boxX + padX, boxY + boxH / 2)

    if (detail) {
      ctx.globalAlpha = alpha * 0.75
      ctx.fillStyle = '#b9d8c7'
      ctx.font = `500 ${Math.max(10, Math.round(fontPx * 0.62))}px ${FONT_STACK}`
      ctx.fillText(detail, boxX + padX + labelW + 8, boxY + boxH / 2 + 1)
    }
    ctx.restore()
  }
}

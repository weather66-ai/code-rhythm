import type { NoteMark } from '../game/session'
import type { ChartFile, Note } from '../types'

interface CharState {
  span: HTMLElement
  /** 该位置对应的音符下标；空格等无音符的位置为 undefined */
  noteIndex?: number
}

/**
 * 代码面板：已输入的字变绿、当前字高亮、未来的字半透明。
 * 漏掉的字符标红，让玩家能看出自己漏了哪一处。
 */
export class CodePanel {
  private readonly lines: HTMLElement[] = []
  private readonly chars: CharState[][] = []
  private lastKey = ''
  private errorTimer: number | null = null

  constructor(
    private readonly root: HTMLElement,
    private chart: ChartFile | null = null,
    private notes: readonly Note[] = [],
  ) {
    if (chart) this.setLevel(chart, notes)
  }

  /** 换关：整块重画。行数很少，不值得做增量。 */
  setLevel(chart: ChartFile, notes: readonly Note[]): void {
    this.chart = chart
    this.notes = notes
    this.lines.length = 0
    this.chars.length = 0
    this.lastKey = ''
    this.build()
  }

  private build(): void {
    this.root.textContent = ''
    const chart = this.chart
    if (!chart) return

    const noteIndexAt = new Map<string, number>()
    for (const note of this.notes) noteIndexAt.set(`${note.line}:${note.col}`, note.index)

    chart.phrases.forEach((phrase, line) => {
      const row = document.createElement('div')
      row.className = 'code-line'

      const gutter = document.createElement('span')
      gutter.className = 'line-no'
      gutter.textContent = String(line + 1).padStart(2, '0')

      const body = document.createElement('span')
      body.className = 'line-body'

      const states: CharState[] = []
      for (let col = 0; col < phrase.code.length; col++) {
        const span = document.createElement('span')
        span.className = 'ch pending'
        span.textContent = phrase.code[col] ?? ''
        body.appendChild(span)
        const noteIndex = noteIndexAt.get(`${line}:${col}`)
        states.push(noteIndex === undefined ? { span } : { span, noteIndex })
      }

      row.append(gutter, body)
      this.root.appendChild(row)
      this.lines.push(row)
      this.chars.push(states)
    })
  }

  /** 游标或标记变化时重绘高亮；没变化直接返回。 */
  sync(cursor: number, marks: readonly NoteMark[]): void {
    const active = this.notes[cursor]
    const key = `${cursor}:${active ? active.line : -1}:${active ? active.col : -1}`
    if (key === this.lastKey) return
    this.lastKey = key

    this.chars.forEach((states, line) => {
      states.forEach((state, col) => {
        const next = this.stateOf(state, line, col, cursor, active, marks)
        if (state.span.className !== next) state.span.className = next
      })
      this.lines[line]?.classList.toggle('is-active', line === active?.line)
    })

    this.scrollToActive(active?.line ?? -1)
  }

  private stateOf(
    state: CharState,
    line: number,
    col: number,
    cursor: number,
    active: Note | undefined,
    marks: readonly NoteMark[],
  ): string {
    if (state.noteIndex === undefined) {
      // 空格等不生成音符的位置：只区分"已过"和"未到"
      return this.isPassed(line, col, active) ? 'ch done' : 'ch pending'
    }
    if (state.noteIndex === cursor) return 'ch active'
    if (state.noteIndex < cursor) return marks[state.noteIndex] === 'miss' ? 'ch miss' : 'ch done'
    return 'ch pending'
  }

  private isPassed(line: number, col: number, active: Note | undefined): boolean {
    if (!active) return true
    if (line !== active.line) return line < active.line
    return col < active.col
  }

  private scrollToActive(line: number): void {
    const row = this.lines[line]
    if (!row) return
    const top = row.offsetTop
    const bottom = top + row.offsetHeight
    const viewTop = this.root.scrollTop
    const viewBottom = viewTop + this.root.clientHeight
    if (top < viewTop + 4) this.root.scrollTop = Math.max(0, top - 12)
    else if (bottom > viewBottom - 4) this.root.scrollTop = bottom - this.root.clientHeight + 12
  }

  /** 按错键时闪一下当前字符。纯 UI 反馈，不参与判定。 */
  flashError(): void {
    const active = this.root.querySelector<HTMLElement>('.ch.active')
    if (!active) return
    active.classList.add('is-err')
    if (this.errorTimer !== null) window.clearTimeout(this.errorTimer)
    this.errorTimer = window.setTimeout(() => {
      active.classList.remove('is-err')
      this.errorTimer = null
    }, 200)
  }

  reset(): void {
    this.lastKey = ''
  }
}

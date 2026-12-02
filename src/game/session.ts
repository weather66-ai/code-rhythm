import { ACCURACY_WEIGHT, SCORE } from '../config'
import type { Feedback, FeedbackKind, GamePhase, Note } from '../types'
import { applyVerdict, createJudgeState, currentNote, judgePress, judgeUpdate } from './judge'
import type { JudgeState, KeyPress, Verdict } from './judge'
import { computeStats, createRecord, resetRecord } from './stats'
import type { NoteRecord, RunStats } from './stats'

export interface SessionCounts {
  perfect: number
  good: number
  miss: number
  typo: number
}

/** 每个音符的判定结果，供代码面板着色。 */
export type NoteMark = 'hit' | 'miss' | null

/** 最后一个音符判定完之后留一点余韵，再切到结果页。 */
const RESULT_DELAY_MS = 800

/** 校准偏移的合法范围，超出多半是测量失败或手填错误。 */
export const OFFSET_LIMIT_MS = 400

/**
 * 一局游戏的状态机与计分。
 *
 * 自身不持有时间：所有输入都是"当前歌曲毫秒数"，由调用方从 AudioClock 取。
 * 判定全部委托给 judge.ts 的纯函数，这里只负责状态迁移与记账。
 * 逐音符记录（判定、偏差、按了哪个键）留在这里，结算时交给 stats.ts 汇总。
 */
export class GameSession {
  readonly notes: Note[]
  readonly marks: NoteMark[]
  readonly counts: SessionCounts = { perfect: 0, good: 0, miss: 0, typo: 0 }
  /** 与 notes 一一对应的逐音符记录 */
  readonly records: NoteRecord[]

  phase: GamePhase = 'idle'
  score = 0
  lastFeedback: Feedback | null = null
  onFeedback: (feedback: Feedback) => void = () => {}
  onFinish: () => void = () => {}

  /**
   * 校准偏移（毫秒）。正值表示"玩家整体偏晚这么多"，
   * 判定时把时钟往前拨同样的量，见 `toSongTime`。
   */
  private offsetMs = 0

  private state: JudgeState = createJudgeState()
  private weight = 0
  private lastJudgedAt = 0

  constructor(notes: Note[]) {
    this.notes = notes
    this.marks = notes.map(() => null)
    this.records = notes.map(createRecord)
  }

  get cursor(): number {
    return this.state.pointer
  }

  get combo(): number {
    return this.state.combo
  }

  get maxCombo(): number {
    return this.state.maxCombo
  }

  get total(): number {
    return this.notes.length
  }

  get judged(): number {
    return this.state.pointer
  }

  get progress(): number {
    return this.total === 0 ? 1 : this.judged / this.total
  }

  get offset(): number {
    return this.offsetMs
  }

  /** 按"已判定音符"计算，连击过程中不会因为后面的音符还没到而掉百分比。 */
  get accuracy(): number {
    if (this.judged === 0) return 1
    return Math.min(1, this.weight / this.judged)
  }

  /** 结算用的统计快照。计算量是 O(note)，别在每帧里调。 */
  get stats(): RunStats {
    return computeStats(this.records, this.maxCombo)
  }

  setOffsetMs(ms: number): void {
    if (!Number.isFinite(ms)) return
    this.offsetMs = Math.max(-OFFSET_LIMIT_MS, Math.min(OFFSET_LIMIT_MS, Math.round(ms)))
  }

  /**
   * 把 AudioClock 的原始歌曲时间换算成"判定用的时间"。
   * 渲染也用同一个值，这样音符穿过判定线的瞬间就是该按下的瞬间。
   */
  toSongTime(rawMs: number): number {
    return rawMs - this.offsetMs
  }

  /** idle / playing / paused / result → playing，并清空上一局的记录。 */
  start(): void {
    this.clearRun()
    this.phase = 'playing'
  }

  /** 回到选关：清空上一局但不开始，让顶栏与按钮回到初始态。 */
  toIdle(): void {
    if (this.phase === 'playing' || this.phase === 'paused') return
    this.clearRun()
    this.phase = 'idle'
  }

  private clearRun(): void {
    this.state = createJudgeState()
    this.marks.fill(null)
    this.counts.perfect = 0
    this.counts.good = 0
    this.counts.miss = 0
    this.counts.typo = 0
    this.score = 0
    this.weight = 0
    this.lastJudgedAt = 0
    this.lastFeedback = null
    for (const record of this.records) resetRecord(record)
  }

  pause(): void {
    if (this.phase === 'playing') this.phase = 'paused'
  }

  resume(): void {
    if (this.phase === 'paused') this.phase = 'playing'
  }

  /** 一次按键。错键由判定引擎处理成"断连击但不消费音符"。 */
  press(nowMs: number, code: string, shift: boolean): void {
    if (this.phase !== 'playing') return
    const note = currentNote(this.notes, this.state)
    if (!note) return
    const press: KeyPress = { code, shift }
    this.apply(judgePress(nowMs, press, note), nowMs, press)
  }

  /** 每帧调用：补记漏掉的 Miss，并判断是否该切结果页。 */
  update(nowMs: number): void {
    if (this.phase !== 'playing') return

    for (;;) {
      const note = currentNote(this.notes, this.state)
      if (!note) break
      const verdict = judgeUpdate(nowMs, note)
      if (!verdict) break
      this.apply(verdict, nowMs, null)
    }

    if (this.cursor >= this.total && nowMs - this.lastJudgedAt >= RESULT_DELAY_MS) {
      this.phase = 'result'
      this.onFinish()
    }
  }

  private apply(verdict: Verdict, nowMs: number, press: KeyPress | null): void {
    const index = this.state.pointer
    const record = this.records[index]
    this.state = applyVerdict(this.state, verdict)

    let kind: FeedbackKind | null = null

    if (verdict.result === 'perfect' || verdict.result === 'good') {
      kind = verdict.result
      this.counts[kind] += 1
      this.score += SCORE[kind]
      this.weight += ACCURACY_WEIGHT[kind]
      this.marks[index] = 'hit'
      this.lastJudgedAt = nowMs
      if (record) {
        record.result = kind
        record.offsetMs = verdict.offsetMs
        record.pressCode = press?.code ?? null
        record.pressShift = press?.shift ?? null
      }
    } else if (verdict.result === 'miss') {
      kind = 'miss'
      this.counts.miss += 1
      this.marks[index] = 'miss'
      this.lastJudgedAt = nowMs
      if (record) {
        record.result = 'miss'
        record.offsetMs = verdict.offsetMs
        record.pressCode = press?.code ?? null
        record.pressShift = press?.shift ?? null
      }
    } else if (verdict.breaksCombo) {
      // 按错：断连击但音符留着等补按，所以 marks / 游标都不动；
      // 但"哪个音符上按错的"要记下来，结果页的每键错误率靠它
      kind = 'typo'
      this.counts.typo += 1
      if (record) {
        record.typos += 1
        if (verdict.reason === 'wrongShift') record.shiftTypos += 1
      }
    }

    if (!kind) return

    const feedback: Feedback = {
      kind,
      char: verdict.note?.char ?? '',
      offsetMs: verdict.offsetMs,
      atMs: nowMs,
    }
    this.lastFeedback = feedback
    this.onFeedback(feedback)
  }
}

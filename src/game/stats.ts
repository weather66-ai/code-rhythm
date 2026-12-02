/**
 * 练习反馈的统计层：纯函数，不碰 DOM、不碰音频。
 *
 * 一局结束后 `GameSession.records` 里每个音符都有一条记录（结果、偏差、按下的键），
 * 这里把记录汇总成给人看的指标。所有除法都做了分母为 0 的保护，空局不会出 NaN。
 */

import { ACCURACY_WEIGHT } from '../config'
import type { Note } from '../types'

/** 音符的最终结论。`null` 表示还没轮到它（只有打了一半时才会出现）。 */
export type NoteOutcome = 'perfect' | 'good' | 'miss'

/** 建记录只需要这些字段，测试里可以只造一半。 */
export type RecordableNote = Pick<Note, 'index' | 'timeMs' | 'char' | 'line' | 'col' | 'code' | 'shift'>

/** 单个音符的完整记录，导出 JSON 时原样写出去。 */
export interface NoteRecord {
  index: number
  /** 谱面上的目标时间（毫秒） */
  timeMs: number
  char: string
  line: number
  col: number
  /** 音符要求的键（KeyboardEvent.code） */
  code: string
  /** 音符是否要求按 Shift */
  shift: boolean
  result: NoteOutcome | null
  /** 实际按键时间 - 目标时间，负数表示抢拍。未被按下（超时）时是超时的时长。 */
  offsetMs: number | null
  /** 消费掉这个音符的那次按键；超时漏掉为 null */
  pressCode: string | null
  pressShift: boolean | null
  /** 这个音符等待期间被按错的次数（不消费音符，但断连击） */
  typos: number
  /** 其中"键对了但 Shift 不对"的次数 */
  shiftTypos: number
}

/** 从谱面音符建一条干净记录。 */
export function createRecord(note: RecordableNote): NoteRecord {
  return {
    index: note.index,
    timeMs: note.timeMs,
    char: note.char,
    line: note.line,
    col: note.col,
    code: note.code,
    shift: note.shift,
    result: null,
    offsetMs: null,
    pressCode: null,
    pressShift: null,
    typos: 0,
    shiftTypos: 0,
  }
}

/** 把记录恢复到"还没打"的状态（重开一局用）。 */
export function resetRecord(record: NoteRecord): void {
  record.result = null
  record.offsetMs = null
  record.pressCode = null
  record.pressShift = null
  record.typos = 0
  record.shiftTypos = 0
}

/** 单个按键（按 `code` + 是否 Shift 区分）的命中情况。 */
export interface KeyStat {
  /** 唯一键，形如 `Semicolon` 或 `Digit9+Shift` */
  id: string
  code: string
  shift: boolean
  /** 界面上展示的字符，取该键位上第一个音符的字符 */
  label: string
  /** 该键位上的音符总数 */
  notes: number
  /** 打中（完美 + 不错） */
  hit: number
  /** 漏掉 */
  miss: number
  /** 该键位等待期间按错的次数 */
  typo: number
  /** (miss + typo) / (notes + typo)，0~1 */
  errorRate: number
}

/** Shift 组合专项。 */
export interface ShiftStat {
  /** 需要 Shift 的音符数 */
  notes: number
  hit: number
  miss: number
  /** 键对了但 Shift 状态不对的次数（含该按 Shift 没按、不该按却按了） */
  wrongShift: number
  /** (miss + wrongShift) / (notes + wrongShift) */
  errorRate: number
}

export interface RunStats {
  /** 谱面音符总数 */
  notes: number
  /** 已经判定的音符数 */
  judged: number
  perfect: number
  good: number
  miss: number
  typo: number
  /** (perfect + 0.5 * good) / judged，与顶栏实时准确率同一口径 */
  accuracy: number
  maxCombo: number
  /** 命中音符的平均偏差（有符号，负数=整体偏早），保留一位小数 */
  avgOffsetMs: number
  /** 命中音符的平均绝对偏差，衡量稳不稳 */
  avgAbsOffsetMs: number
  /** 偏差标准差 */
  offsetStdDevMs: number
  /** 抢拍 / 拖拍的次数（按符号分） */
  early: number
  late: number
  /** 每个键位一行，按错误率降序 */
  perKey: KeyStat[]
  shift: ShiftStat
}

function ratio(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0
  // 保留三位小数：百分比显示到 0.1%，同时避免 0.30000000000000004 这种噪声
  return Math.round((numerator / denominator) * 1000) / 1000
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

/**
 * 汇总一局的记录。
 *
 * 口径说明（题面没定义的部分，见 KNOWN_ISSUES）：
 * - 准确率只按"已判定"的音符算，Miss 也进分母，按错（typo）不进——按错不消费音符，
 *   它会体现在"每键错误率"里，不会重复扣一次准确率。
 * - 平均偏差只统计命中的音符。Miss 的 offset 是"超时了多久"，混进来会把均值拉飞。
 * - 每键错误率的分母是该键的"音符数 + 按错次数"，也就是"这个键被尝试的总次数"。
 */
export function computeStats(records: readonly NoteRecord[], maxCombo: number): RunStats {
  let perfect = 0
  let good = 0
  let miss = 0
  let typo = 0
  let shiftWrong = 0

  let offsetSum = 0
  let absSum = 0
  let sqSum = 0
  let hitCount = 0
  let early = 0
  let late = 0

  const perKeyIndex = new Map<string, KeyStat>()

  for (const record of records) {
    typo += record.typos
    shiftWrong += record.shiftTypos

    const id = record.shift ? `${record.code}+Shift` : record.code
    let key = perKeyIndex.get(id)
    if (!key) {
      key = {
        id,
        code: record.code,
        shift: record.shift,
        label: record.char,
        notes: 0,
        hit: 0,
        miss: 0,
        typo: 0,
        errorRate: 0,
      }
      perKeyIndex.set(id, key)
    }
    key.notes += 1
    key.typo += record.typos

    if (record.result === 'perfect') {
      perfect += 1
      key.hit += 1
    } else if (record.result === 'good') {
      good += 1
      key.hit += 1
    } else if (record.result === 'miss') {
      miss += 1
      key.miss += 1
    }

    if ((record.result === 'perfect' || record.result === 'good') && record.offsetMs !== null) {
      const offset = record.offsetMs
      offsetSum += offset
      absSum += Math.abs(offset)
      sqSum += offset * offset
      hitCount += 1
      if (offset < 0) early += 1
      else if (offset > 0) late += 1
    }
  }

  for (const key of perKeyIndex.values()) {
    key.errorRate = ratio(key.miss + key.typo, key.notes + key.typo)
  }

  const perKey = [...perKeyIndex.values()].sort((a, b) => {
    if (b.errorRate !== a.errorRate) return b.errorRate - a.errorRate
    if (b.notes !== a.notes) return b.notes - a.notes
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })

  const shiftNotes = records.reduce((sum, record) => sum + (record.shift ? 1 : 0), 0)
  const shiftHit = records.reduce(
    (sum, record) => sum + (record.shift && (record.result === 'perfect' || record.result === 'good') ? 1 : 0),
    0,
  )
  const shiftMiss = records.reduce((sum, record) => sum + (record.shift && record.result === 'miss' ? 1 : 0), 0)

  const judged = perfect + good + miss
  const avgOffset = ratio(offsetSum, hitCount)
  const variance = hitCount > 0 ? Math.max(0, sqSum / hitCount - avgOffset * avgOffset) : 0

  return {
    notes: records.length,
    judged,
    perfect,
    good,
    miss,
    typo,
    accuracy: judged === 0 ? 1 : (perfect * ACCURACY_WEIGHT.perfect + good * ACCURACY_WEIGHT.good) / judged,
    maxCombo,
    avgOffsetMs: round1(avgOffset),
    avgAbsOffsetMs: round1(ratio(absSum, hitCount)),
    offsetStdDevMs: round1(Math.sqrt(variance)),
    early,
    late,
    perKey,
    shift: {
      notes: shiftNotes,
      hit: shiftHit,
      miss: shiftMiss,
      wrongShift: shiftWrong,
      errorRate: ratio(shiftMiss + shiftWrong, shiftNotes + shiftWrong),
    },
  }
}

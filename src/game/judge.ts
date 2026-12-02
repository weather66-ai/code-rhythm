/**
 * 判定引擎：纯函数，无计时器、无 DOM、无状态。
 *
 * 调用方（游戏循环）负责三件事：拿到"当前歌曲毫秒数"、把下一个未处理的 note 传进来、
 * 根据返回的 `consumed` 决定是否把指针前移。引擎自己不保存时间也不保存指针，
 * 因此可以直接用固定输入做单元测试。
 */

import { codeToChar } from '../input/keymap'
import type { Note } from '../types'

export type JudgeResult = 'perfect' | 'good' | 'miss' | 'ignore'

export type JudgeReason =
  /** 命中 */
  | 'hit'
  /** 抢拍：早于命中窗口，不判也不罚 */
  | 'early'
  /** 正确键但已经过了命中窗口，无法再救 */
  | 'late'
  /** 一直没人按，超时 */
  | 'timeout'
  /** 键按错了 */
  | 'wrongKey'
  /** 键对了但 Shift 状态不对 */
  | 'wrongShift'
  /** 非字符键（空格、回车、修饰键……），直接忽略 */
  | 'unmapped'
  /** 没有待判定音符 */
  | 'noNote'

/** 判定窗口（毫秒，绝对值）。 */
export const WINDOW = {
  perfectMs: 50,
  goodMs: 100,
  /** 超过 note.timeMs + lateMs 仍未按下，由 update 判 Miss */
  lateMs: 150,
} as const

/** 判定只依赖这些字段，任何带它们的对象都能直接用。 */
export type JudgeNote = Pick<Note, 'timeMs' | 'char' | 'code' | 'shift' | 'line' | 'col'>

/** 一次按键。code 是 event.code，shift 是 event.shiftKey。 */
export interface KeyPress {
  code: string
  shift: boolean
}

export interface Verdict {
  result: JudgeResult
  reason: JudgeReason
  /** 本次判定是否消费掉这个 note：true 时调用方必须把指针前移 */
  consumed: boolean
  /** 是否断连击（错键、失误） */
  breaksCombo: boolean
  /** 与 note.timeMs 的偏差，负数表示抢拍；无 note 时为 0 */
  offsetMs: number
  /** 被判定（或被忽略）的音符 */
  note: JudgeNote | null
}

function verdict(
  result: JudgeResult,
  reason: JudgeReason,
  note: JudgeNote | null,
  consumed: boolean,
  breaksCombo: boolean,
  offsetMs: number,
): Verdict {
  return { result, reason, consumed, breaksCombo, offsetMs, note }
}

/**
 * 判定一次按键。
 *
 * 判定顺序：抢拍 → 非字符键 → 键位/Shift 是否正确 → 是否迟到 → 命中。
 * 提前判定放在错键之前，是为了让"还没到窗口就按错"算抢拍而不是按错，
 * 否则前奏里手抖一下就会断连击。
 */
export function judgePress(nowMs: number, press: KeyPress, note: JudgeNote | null): Verdict {
  if (!note) return verdict('ignore', 'noNote', null, false, false, 0)

  const offsetMs = nowMs - note.timeMs

  if (offsetMs < -WINDOW.goodMs) return verdict('ignore', 'early', note, false, false, offsetMs)

  if (codeToChar(press.code, press.shift) === null) {
    return verdict('ignore', 'unmapped', note, false, false, offsetMs)
  }

  if (press.code !== note.code || press.shift !== note.shift) {
    const reason: JudgeReason = press.code === note.code ? 'wrongShift' : 'wrongKey'
    // 按错不消费音符：音符留在原地等玩家补按，但连击已经断了
    return verdict('ignore', reason, note, false, true, offsetMs)
  }

  if (offsetMs > WINDOW.goodMs) {
    // 键按对了但已经超出 Good 窗口：救不回来，当场判失误，免得它再挂到超时
    return verdict('miss', 'late', note, true, true, offsetMs)
  }

  const result: JudgeResult = Math.abs(offsetMs) <= WINDOW.perfectMs ? 'perfect' : 'good'
  return verdict(result, 'hit', note, true, false, offsetMs)
}

/**
 * 每帧调用一次（或每次按键后调用一次）：处理"没人按"的音符。
 * 没到超时时间返回 null —— 空值是"还不用管"，不是一种判定结果。
 */
export function judgeUpdate(nowMs: number, note: JudgeNote | null): Verdict | null {
  if (!note) return null
  if (nowMs > note.timeMs + WINDOW.lateMs) {
    return verdict('miss', 'timeout', note, true, true, nowMs - note.timeMs)
  }
  return null
}

/** 判定进度与连击。指针只在这里前移，重复按键不可能重复消费同一个 note。 */
export interface JudgeState {
  /** 下一个待判定音符的下标 */
  pointer: number
  combo: number
  maxCombo: number
}

export function createJudgeState(): JudgeState {
  return { pointer: 0, combo: 0, maxCombo: 0 }
}

/** 当前待判定的音符；全部处理完返回 null。 */
export function currentNote(notes: readonly JudgeNote[], state: JudgeState): JudgeNote | null {
  return notes[state.pointer] ?? null
}

/**
 * 把判定结果结算进状态，返回新状态（不改原对象）。
 *
 * "重复按键不重复消费同一个 note" 由这里保证：只有 `consumed` 为真的判定
 * 才会推进 pointer，而 pointer 一旦前进，下一次按键拿到的就是下一个 note。
 */
export function applyVerdict(state: JudgeState, result: Verdict): JudgeState {
  const pointer = result.consumed ? state.pointer + 1 : state.pointer
  const combo = result.breaksCombo ? 0 : result.consumed ? state.combo + 1 : state.combo
  const maxCombo = combo > state.maxCombo ? combo : state.maxCombo
  return { pointer, combo, maxCombo }
}

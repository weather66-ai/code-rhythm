import {
  WINDOW,
  applyVerdict,
  createJudgeState,
  currentNote,
  judgePress,
  judgeUpdate,
} from '../src/game/judge'
import type { JudgeNote, KeyPress } from '../src/game/judge'
import { eq, test } from './harness'

const KEY_A: KeyPress = { code: 'KeyA', shift: false }

/** 一个 char 为 "a"、需要 KeyA 的音符，默认落在 1000ms。 */
function makeNote(timeMs: number, overrides: Partial<JudgeNote> = {}): JudgeNote {
  return { timeMs, char: 'a', code: 'KeyA', shift: false, line: 0, col: 0, ...overrides }
}

test('窗口常量就是题面要求的值', () => {
  eq(WINDOW.perfectMs, 50, 'Perfect 窗口')
  eq(WINDOW.goodMs, 100, 'Good 窗口')
  eq(WINDOW.lateMs, 150, 'Miss 判定线')
})

test('完美：偏差在 ±50ms 内（含边界）', () => {
  const note = makeNote(1000)
  for (const offset of [-50, -49, -1, 0, 1, 49, 50]) {
    const result = judgePress(1000 + offset, KEY_A, note)
    eq(result.result, 'perfect', `偏差 ${offset}ms`)
    eq(result.reason, 'hit', `偏差 ${offset}ms 的原因`)
    eq(result.offsetMs, offset, `偏差 ${offset}ms 应原样回报`)
    eq(result.consumed, true, `偏差 ${offset}ms 应消费音符`)
    eq(result.breaksCombo, false, `偏差 ${offset}ms 不应断连击`)
  }
})

test('优秀：偏差在 50~100ms 之间（含 ±100 边界）', () => {
  const note = makeNote(1000)
  for (const offset of [-100, -99, -51, 51, 99, 100]) {
    const result = judgePress(1000 + offset, KEY_A, note)
    eq(result.result, 'good', `偏差 ${offset}ms`)
    eq(result.consumed, true, `偏差 ${offset}ms 应消费音符`)
  }
})

test('抢拍：早于 -100ms 一律忽略，不消费也不罚', () => {
  const note = makeNote(1000)
  for (const offset of [-101, -150, -500]) {
    const result = judgePress(1000 + offset, KEY_A, note)
    eq(result.result, 'ignore', `偏差 ${offset}ms`)
    eq(result.reason, 'early', `偏差 ${offset}ms 的原因`)
    eq(result.consumed, false, `偏差 ${offset}ms 不应消费音符`)
    eq(result.breaksCombo, false, `偏差 ${offset}ms 不应断连击`)
  }
})

test('迟到：按对了但超过 100ms，判 Miss 并消费', () => {
  const note = makeNote(1000)
  for (const offset of [101, 150]) {
    const result = judgePress(1000 + offset, KEY_A, note)
    eq(result.result, 'miss', `偏差 ${offset}ms`)
    eq(result.reason, 'late', `偏差 ${offset}ms 的原因`)
    eq(result.consumed, true, `偏差 ${offset}ms 应消费音符`)
    eq(result.breaksCombo, true, `偏差 ${offset}ms 应断连击`)
  }
})

test('错键：断连击但不消费，补按仍能命中', () => {
  const note = makeNote(1000)
  const wrong = judgePress(1000, { code: 'KeyS', shift: false }, note)
  eq(wrong.result, 'ignore', '错键不算命中')
  eq(wrong.reason, 'wrongKey', '错键原因')
  eq(wrong.consumed, false, '错键不能吞掉音符')
  eq(wrong.breaksCombo, true, '错键要断连击')
  eq(wrong.note, note, '错键回报的还是同一个音符')

  const retry = judgePress(1000 + 20, KEY_A, note)
  eq(retry.result, 'perfect', '同一个音符仍可被正确键命中')
})

test('Shift 组合：漏按 Shift 判错键，且不消费', () => {
  const note = makeNote(1000, { char: ':', code: 'Semicolon', shift: true })
  const noShift = judgePress(1000, { code: 'Semicolon', shift: false }, note)
  eq(noShift.result, 'ignore', '漏按 Shift 不算命中')
  eq(noShift.reason, 'wrongShift', '键位对了但 Shift 不对')
  eq(noShift.consumed, false, '漏按 Shift 不消费音符')
  eq(noShift.breaksCombo, true, '漏按 Shift 断连击')

  const withShift = judgePress(1000 + 10, { code: 'Semicolon', shift: true }, note)
  eq(withShift.result, 'perfect', '补上 Shift 后命中')
})

test('Shift 组合：多按 Shift 同样判错', () => {
  const note = makeNote(1000)
  const result = judgePress(1000, { code: 'KeyA', shift: true }, note)
  eq(result.reason, 'wrongShift', '多按 Shift 的原因')
  eq(result.consumed, false, '多按 Shift 不消费音符')
})

test('漏 note：超过 +150ms 由 update 判 Miss，150ms 本身还不算', () => {
  const note = makeNote(1000)
  eq(judgeUpdate(1000, note), null, '刚命中时间点不该判 Miss')
  eq(judgeUpdate(1149, note), null, '差 1ms 到超时')
  eq(judgeUpdate(1150, note), null, '正好 150ms 还没"超过"')
  const late = judgeUpdate(1151, note)
  eq(late?.result, 'miss', '超过 150ms 应判 Miss')
  eq(late?.reason, 'timeout', '超时原因')
  eq(late?.consumed, true, 'Miss 应消费音符')
  eq(late?.breaksCombo, true, 'Miss 应断连击')
})

test('没有待判定音符时：按键与 update 都安静返回', () => {
  const result = judgePress(1234, KEY_A, null)
  eq(result.result, 'ignore', '无音符时按键盘不判定')
  eq(result.reason, 'noNote', '无音符原因')
  eq(result.consumed, false, '无音符不消费')
  eq(judgeUpdate(99999, null), null, '无音符时 update 不做任何事')
})

test('重复按键：同一个 note 只会被消费一次', () => {
  const notes = [makeNote(1000), makeNote(1200)]
  let state = createJudgeState()
  eq(currentNote(notes, state)?.timeMs, 1000, '初始目标是第一个音符')

  const first = judgePress(1000, KEY_A, currentNote(notes, state))
  state = applyVerdict(state, first)
  eq(first.result, 'perfect', '第一次按键命中')
  eq(state.pointer, 1, '命中后指针前移')
  eq(state.combo, 1, '命中后连击 +1')

  // 同一时刻再按一次：指针已经前移，不可能再打中同一个音符
  const repeat = judgePress(1000, KEY_A, currentNote(notes, state))
  state = applyVerdict(state, repeat)
  eq(repeat.note, notes[1], '第二次按键面对的是下一个音符')
  eq(repeat.result, 'ignore', '第二音符还没到，忽略')
  eq(state.pointer, 1, '重复按键不会推进指针')
  eq(state.combo, 1, '重复按键不影响连击')
})

test('最后一个音符被消费后，没有可重复消费的目标', () => {
  const notes = [makeNote(1000)]
  let state = createJudgeState()
  state = applyVerdict(state, judgePress(1000, KEY_A, currentNote(notes, state)))
  eq(state.pointer, 1, '唯一的音符已消费')
  eq(currentNote(notes, state), null, '没有下一个音符')

  const again = judgePress(1000, KEY_A, currentNote(notes, state))
  eq(again.reason, 'noNote', '再次按键没有判定对象')
  eq(applyVerdict(state, again).pointer, 1, '指针不会越过队列末尾')
})

test('连击：命中累加、错键清零、最高连击留痕', () => {
  const notes = [makeNote(1000), makeNote(1200), makeNote(1400), makeNote(1600)]
  let state = createJudgeState()

  for (let i = 0; i < 3; i++) {
    state = applyVerdict(state, judgePress(notes[i]?.timeMs ?? 0, KEY_A, currentNote(notes, state)))
  }
  eq(state.combo, 3, '三连击')
  eq(state.maxCombo, 3, '最高连击')

  const typo = judgePress(1600, { code: 'KeyS', shift: false }, currentNote(notes, state))
  state = applyVerdict(state, typo)
  eq(typo.reason, 'wrongKey', '错键原因')
  eq(state.combo, 0, '错键清零连击')
  eq(state.maxCombo, 3, '最高连击不被清零')
  eq(state.pointer, 3, '错键不推进指针')

  state = applyVerdict(state, judgePress(1600, KEY_A, currentNote(notes, state)))
  eq(state.combo, 1, '重新起连击')
  eq(state.maxCombo, 3, '最高连击保持')
})

test('非字符键（空格等）忽略，不打断连击', () => {
  const notes = [makeNote(1000), makeNote(1200)]
  let state = createJudgeState()
  state = applyVerdict(state, judgePress(1000, KEY_A, currentNote(notes, state)))
  eq(state.combo, 1, '先建立连击')

  const space = judgePress(1100, { code: 'Space', shift: false }, currentNote(notes, state))
  eq(space.result, 'ignore', '空格不参与判定')
  eq(space.reason, 'unmapped', '空格属于非字符键')
  eq(space.breaksCombo, false, '空格不打断连击')

  state = applyVerdict(state, space)
  eq(state.combo, 1, '空格后连击保持')
  eq(state.pointer, 1, '空格不推进指针')
})

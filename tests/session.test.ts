import { GameSession } from '../src/game/session'
import type { Note } from '../src/types'
import { eq, ok, test } from './harness'

/** 造一串 600ms 间隔、全部是 KeyA 的音符。 */
function makeNotes(count: number, gapMs = 600): Note[] {
  return Array.from({ length: count }, (_, i) => ({
    timeMs: 1000 + i * gapMs,
    beat: (1000 + i * gapMs) / 600,
    midi: null,
    char: 'a',
    code: 'KeyA',
    shift: false,
    line: 0,
    col: i,
    index: i,
  }))
}

test('状态机：idle → playing ⇄ paused → result', () => {
  const session = new GameSession(makeNotes(2))
  eq(session.phase, 'idle', '初始是 idle')

  session.start()
  eq(session.phase, 'playing', 'start 后进入 playing')

  session.pause()
  eq(session.phase, 'paused', '暂停')

  session.resume()
  eq(session.phase, 'playing', '继续')

  // 暂停期间按键不该生效
  session.pause()
  const before = session.cursor
  session.press(1000, 'KeyA', false)
  eq(session.cursor, before, '暂停时按键不推进音符')
  session.resume()
})

test('全部命中：分数、连击、准确率与结算', () => {
  const notes = makeNotes(3)
  const session = new GameSession(notes)
  session.start()

  for (const note of notes) session.press(note.timeMs, 'KeyA', false)

  eq(session.cursor, 3, '三个音符都消费了')
  eq(session.counts.perfect, 3, '全是完美')
  eq(session.score, 300, '每个 100 分')
  eq(session.maxCombo, 3, '最高连击')
  eq(session.accuracy, 1, '准确率 100%')

  session.update(notes[2]?.timeMs ?? 0)
  eq(session.phase, 'playing', '刚打完还没切结果页')

  session.update((notes[2]?.timeMs ?? 0) + 900)
  eq(session.phase, 'result', '留一点余韵后进入 result')
})

test('全部漏掉：自动 Miss 并计入准确率', () => {
  const notes = makeNotes(3)
  const session = new GameSession(notes)
  session.start()

  session.update(5000)
  eq(session.counts.miss, 3, '三个音符都判了 Miss')
  eq(session.cursor, 3, '游标走到底')
  eq(session.accuracy, 0, '准确率归零')
  eq(session.marks[0], 'miss', '代码面板要能看出漏在哪')
  eq(session.marks[2], 'miss', '最后一个也标红')

  session.update(5900)
  eq(session.phase, 'result', '漏完同样会结算')
})

test('错键：断连击、不推进音符、不计入准确率', () => {
  const notes = makeNotes(2)
  const session = new GameSession(notes)
  session.start()

  session.press(notes[0]?.timeMs ?? 0, 'KeyA', false)
  eq(session.combo, 1, '先建立连击')

  session.press(notes[1]?.timeMs ?? 0, 'KeyS', false)
  eq(session.counts.typo, 1, '按错计数')
  eq(session.combo, 0, '按错断连击')
  eq(session.cursor, 1, '按错不消费音符')
  eq(session.counts.perfect, 1, '准确率不受按错影响')

  session.press(notes[1]?.timeMs ?? 0, 'KeyA', false)
  eq(session.cursor, 2, '补按仍能命中')
})

test('结束后按键无效', () => {
  const notes = makeNotes(1)
  const session = new GameSession(notes)
  session.start()
  session.press(notes[0]?.timeMs ?? 0, 'KeyA', false)
  session.update((notes[0]?.timeMs ?? 0) + 900)
  eq(session.phase, 'result', '已结算')

  session.press((notes[0]?.timeMs ?? 0) + 1000, 'KeyA', false)
  eq(session.cursor, 1, '结果页上的按键不会产生新判定')
})

test('重复开始会清空上一局', () => {
  const notes = makeNotes(2)
  const session = new GameSession(notes)
  session.start()
  session.press(notes[0]?.timeMs ?? 0, 'KeyS', false)
  ok(session.counts.typo === 1, '上一局有按错记录')

  session.start()
  eq(session.counts.typo, 0, '重开后计数清零')
  eq(session.score, 0, '重开后分数归零')
  eq(session.cursor, 0, '重开后回到第一个音符')
  eq(session.phase, 'playing', '重开直接进入 playing')
})

test('记录：每个音符都留下判定、偏差与按下的键', () => {
  const notes = makeNotes(2)
  const session = new GameSession(notes)
  session.start()

  session.press((notes[0]?.timeMs ?? 0) + 20, 'KeyA', false)
  session.update((notes[1]?.timeMs ?? 0) + 200)

  const first = session.records[0]
  eq(first?.result, 'perfect', '第一个命中')
  eq(first?.offsetMs, 20, '偏差记下来了')
  eq(first?.pressCode, 'KeyA', '记录了按键 code')
  eq(first?.pressShift, false, '记录了 shift 状态')

  const second = session.records[1]
  eq(second?.result, 'miss', '第二个超时')
  eq(second?.pressCode, null, '漏掉的音符没有按键')
  ok(second !== undefined && second.offsetMs !== null && second.offsetMs > 150, '漏掉的偏差就是超时的时长')
})

test('记录：按错算在待打音符头上，且不消费它', () => {
  const notes = makeNotes(1)
  const session = new GameSession(notes)
  session.start()

  session.press(notes[0]?.timeMs ?? 0, 'KeyS', false)
  const record = session.records[0]
  eq(record?.typos, 1, '按错记在当前音符')
  eq(record?.shiftTypos, 0, '不是 Shift 的问题')
  eq(record?.result, null, '音符还没被消费')
})

test('记录：Shift 漏按单独计数', () => {
  const notes: Note[] = [
    { timeMs: 1000, beat: 2, midi: null, char: '{', code: 'BracketLeft', shift: true, line: 0, col: 0, index: 0 },
  ]
  const session = new GameSession(notes)
  session.start()

  session.press(1000, 'BracketLeft', false)
  eq(session.records[0]?.typos, 1, '算一次按错')
  eq(session.records[0]?.shiftTypos, 1, '也算一次 Shift 错误')
  eq(session.counts.typo, 1, '总按错 +1')
})

test('统计快照与顶栏准确率同口径', () => {
  const notes = makeNotes(4)
  const session = new GameSession(notes)
  session.start()

  session.press(notes[0]?.timeMs ?? 0, 'KeyA', false)
  session.press(notes[1]?.timeMs ?? 0, 'KeyS', false)
  session.press((notes[1]?.timeMs ?? 0) + 60, 'KeyA', false)
  session.update(5000)

  eq(session.stats.accuracy, session.accuracy, '统计与顶栏用同一套口径')
  eq(session.stats.typo, session.counts.typo, '按错数一致')
  eq(session.stats.miss, 2, '后两个漏掉')
  eq(session.stats.perfect, 1, '一个完美')
  eq(session.stats.good, 1, '一个不错')
})

test('校准偏移：判定时把时钟往前拨', () => {
  const notes = makeNotes(1)
  const session = new GameSession(notes)
  session.setOffsetMs(40)

  const t = notes[0]?.timeMs ?? 0
  eq(session.toSongTime(t + 40), t, '晚 40ms 按 = 正好踩点')

  session.start()
  session.press(session.toSongTime(t + 40), 'KeyA', false)
  eq(session.records[0]?.result, 'perfect', '补偿后仍是完美')
  eq(session.records[0]?.offsetMs, 0, '偏差被补成 0')
})

test('校准偏移：超出范围会被夹住', () => {
  const session = new GameSession(makeNotes(1))
  session.setOffsetMs(9999)
  eq(session.offset, 400, '上限 400ms')
  session.setOffsetMs(Number.NaN)
  eq(session.offset, 400, '非法值不改动已有的偏移')
})

test('回到选关：清空上一局，但对局中不允许跳走', () => {
  const notes = makeNotes(2)
  const session = new GameSession(notes)

  session.start()
  session.press(notes[0]?.timeMs ?? 0, 'KeyA', false)
  eq(session.score, 100, '先打出一点分')
  ok(session.phase === 'playing', '正在对局')

  session.toIdle()
  eq(session.phase, 'playing', '对局中调用 toIdle 不生效')

  session.update((notes[1]?.timeMs ?? 0) + 500)
  session.update(4000)
  eq(session.phase, 'result', '两个音符都处理完后进结算')
  session.toIdle()
  eq(session.phase, 'idle', '回到 idle')
  eq(session.score, 0, '分数清零')
  eq(session.cursor, 0, '游标归零')
  eq(session.combo, 0, '连击归零')
  eq(session.counts.perfect, 0, '计数清零')
})

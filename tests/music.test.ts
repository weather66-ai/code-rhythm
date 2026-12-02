import demoRaw from '../charts/demo.json'
import twinkleRaw from '../charts/twinkle.json'
import { beatToMs, buildNotes, parseChart } from '../src/chart/loadChart'
import { eq, ok, test } from './harness'

const twinkle = parseChart(twinkleRaw)
const twinkleNotes = buildNotes(twinkle)
const demo = parseChart(demoRaw)
const demoNotes = buildNotes(demo)

test('小星星：每个可打音符都踩在一个旋律音上', () => {
  const beats = new Set(twinkle.music.melody.map((note) => note.beat.toFixed(4)))
  const floating = twinkleNotes.filter((note) => !beats.has(note.beat.toFixed(4)))
  eq(floating.length, 0, '脱离旋律的音符数')
  eq(twinkle.music.melody.length, twinkleNotes.length, '旋律音数 = 可打音符数')
})

test('小星星：音高就是那首曲子（C C G G A A G）', () => {
  const head = twinkle.music.melody.slice(0, 7).map((note) => note.midi)
  eq(head.join(','), '60,60,67,67,69,69,67', '开头七个音')
  const phraseEnds = twinkle.music.melody
    .filter((note) => note.durBeats >= 1.5)
    .slice(0, 6)
    .map((note) => note.midi)
  eq(phraseEnds.join(','), '67,60,62,62,67,60', '六个乐句的收尾音')
})

test('小星星：后半段整体提速一倍', () => {
  const half = Math.floor(twinkleNotes.length / 2)
  const span = (from: number, to: number): number => {
    const a = twinkleNotes[from]
    const b = twinkleNotes[to - 1]
    if (!a || !b) return 0
    return (b.timeMs - a.timeMs) / (to - from - 1)
  }
  const verseGap = span(0, half)
  const dropGap = span(half, twinkleNotes.length)
  ok(verseGap > 400, `A 段平均间隔 ${verseGap.toFixed(0)}ms 应该像四分音符`)
  ok(
    dropGap < verseGap * 0.75,
    `B 段平均间隔 ${dropGap.toFixed(0)}ms 应该明显短于 A 段 ${verseGap.toFixed(0)}ms`,
  )
  ok(Math.abs(dropGap - 234) < 40, `B 段接近 128 BPM 的八分音符（234ms），实际 ${dropGap.toFixed(0)}ms`)
})

test('小星星：音符带音高，舞台才能按音高着色', () => {
  ok(
    twinkleNotes.every((note) => note.midi !== null),
    '所有音符都应该有 midi',
  )
  const first = twinkleNotes[0]
  eq(first?.midi, 60, '第一个音符是 C4')
})

test('没有旋律的谱面用音阶点击补足落点声', () => {
  eq(demo.music.melody.length, 0, '入门关不写旋律')
  ok(demo.music.noteHits, '必须打开 noteHits，否则落点没有声音')
  ok(demo.music.noteHitScale.length > 0, '音阶不能为空')
  ok(
    demoNotes.every((note) => note.midi === null),
    '没有旋律时音符不挂音高',
  )
})

test('beat / timeMs 同源：timeMs 由拍位换算', () => {
  for (const note of twinkleNotes) {
    eq(note.timeMs, beatToMs(twinkle, note.beat), `音符 #${note.index} 的时间`)
  }
})

test('下落窗口按拍给，不按毫秒给', () => {
  ok(twinkle.music.leadBeats > 0, 'leadBeats 必须为正')
  ok(demo.music.leadBeats > 0, 'leadBeats 必须为正')
  ok(
    twinkle.music.leadBeats * beatToMs(twinkle, 1) <
      demo.music.leadBeats * beatToMs(demo, 1),
    '128 BPM 的四拍窗口应该比 100 BPM 的四拍窗口短',
  )
})

import rawChart from '../charts/demo.json'
import { ChartError, buildNotes, parseChart, totalBeatsOf } from '../src/chart/loadChart'
import { codeToChar } from '../src/input/keymap'
import type { ChartFile } from '../src/types'
import { eq, ok, test } from './harness'

const chart = parseChart(rawChart)
const notes = buildNotes(chart)

test('展开后的音符里没有空格', () => {
  const totalChars = chart.phrases.reduce((sum, phrase) => sum + phrase.code.length, 0)
  const spaces = chart.phrases.reduce(
    (sum, phrase) => sum + phrase.code.split('').filter((char) => char === ' ').length,
    0,
  )
  ok(spaces > 0, '这份谱面本来就含空格，否则这条测试没意义')
  eq(notes.length, totalChars - spaces, '音符数 = 字符数 - 空格数')
  eq(
    notes.filter((note) => note.char === ' ').length,
    0,
    '空格不应该变成音符',
  )
})

test('每个音符的 code + shift 都能还原出字符', () => {
  for (const note of notes) {
    eq(codeToChar(note.code, note.shift), note.char, `音符 #${note.index} ${JSON.stringify(note.char)}`)
  }
})

test('音符时间严格递增', () => {
  for (let i = 1; i < notes.length; i++) {
    const prev = notes[i - 1]
    const current = notes[i]
    if (!prev || !current) throw new Error(`音符 ${i} 缺失`)
    ok(current.timeMs > prev.timeMs, `音符 #${current.index} 的时间应晚于前一个`)
  }
  const first = notes[0]
  ok((first?.timeMs ?? 0) > 0, '第一个音符应该在预备拍之后')
})

test('line / col 能指回谱面里的原始字符', () => {
  for (const note of notes) {
    const phrase = chart.phrases[note.line]
    if (!phrase) throw new Error(`音符 #${note.index} 的 line ${note.line} 越界`)
    eq(phrase.code[note.col], note.char, `音符 #${note.index} 的 line/col`)
  }
})

test('总拍数覆盖最后一个音符', () => {
  const msPerBeat = 60000 / chart.bpm
  const last = notes[notes.length - 1]
  if (!last) throw new Error('谱面应至少展开出一个音符')
  ok(totalBeatsOf(chart) * msPerBeat > last.timeMs, '总时长应长于最后一个音符')
})

function mini(overrides: Partial<ChartFile> = {}): ChartFile {
  const base: ChartFile = {
    version: 3,
    id: 'mini',
    title: 'mini',
    difficulty: '测试',
    blurb: '',
    bpm: 60,
    beatsPerBar: 4,
    countInBeats: 0,
    tailBeats: 0,
    drums: { kick: [0], snare: [], hat: [] },
    music: { leadBeats: 4, fallAccel: 0, melody: [], noteHits: true, noteHitScale: [60] },
    // "a b"：a 在第 0 拍，空格不占拍，b 在第 2 拍
    phrases: [{ code: 'a b', startBeat: 0, onsets: [0, 2] }],
    ...overrides,
  }
  return base
}

test('空格不占拍：音符拍位只由 onsets 决定', () => {
  const expanded = buildNotes(mini())
  eq(expanded.length, 2, '三个字符应只展开出两个音符')
  eq(expanded[0]?.char, 'a', '第一个音符')
  eq(expanded[0]?.timeMs, 0, '第一个音符在第 0 拍')
  eq(expanded[1]?.char, 'b', '第二个音符')
  eq(expanded[1]?.timeMs, 2000, 'b 落在第 2 拍（60 BPM = 1000ms/拍），空格不影响它')
  eq(expanded[1]?.col, 2, 'col 指向谱面里的真实下标，不是音符序号')
  eq(expanded[1]?.beat, 2, 'beat 与 timeMs 同源')
})

test('onsets 数量与可打字符数不一致时直接报错', () => {
  let message = ''
  try {
    parseChart({
      bpm: 120,
      beatsPerBar: 4,
      countInBeats: 0,
      tailBeats: 0,
      drums: { kick: [], snare: [], hat: [] },
      music: { leadBeats: 4, fallAccel: 0, melody: [], noteHits: true, noteHitScale: [60] },
      phrases: [{ code: 'ab', startBeat: 0, onsets: [0] }],
    })
  } catch (error) {
    message = error instanceof ChartError ? error.message : String(error)
  }
  ok(message.includes('onsets'), `应该指出 onsets 对不上，实际：${message}`)
})

test('onsets 必须严格递增（同一拍两个字符打不出来）', () => {
  let message = ''
  try {
    parseChart({
      bpm: 120,
      beatsPerBar: 4,
      countInBeats: 0,
      tailBeats: 0,
      drums: { kick: [], snare: [], hat: [] },
      music: { leadBeats: 4, fallAccel: 0, melody: [], noteHits: true, noteHitScale: [60] },
      phrases: [{ code: 'ab', startBeat: 0, onsets: [1, 1] }],
    })
  } catch (error) {
    message = error instanceof ChartError ? error.message : String(error)
  }
  ok(message.includes('递增'), `应该指出拍位没有递增，实际：${message}`)
})

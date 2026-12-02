/**
 * 谱面校验：`npm run check` 的一部分。
 *
 * 关键点：这里不另写一套谱面解析，而是直接调用运行时模块，
 * 校验的正是"游戏实际会拿到的那份音符"——避免两套逻辑各说各话。
 *
 * 除了结构指标，最要紧的一条是**音符必须落在音乐上**：
 * 有旋律的谱面，每个可打字符都要能在 melody 里找到同一拍的音；
 * 没旋律的谱面，必须打开 noteHits 让每个音符自带落点声。
 * 落点和发声点一旦错开，"跟着鼓点敲代码"就不成立了。
 */
import demoRaw from '../charts/demo.json'
import twinkleRaw from '../charts/twinkle.json'
import { beatToMs, buildNotes, parseChart, totalBeatsOf } from '../src/chart/loadChart'
import { codeToChar } from '../src/input/keymap'
import type { ChartFile, Note } from '../src/types'

interface Spec {
  minNotes: number
  maxNotes: number
  minSec: number
  maxSec: number
  /** 相邻音符最小间隔，防止出现人类打不出来的连击 */
  minGapMs: number
  /** 任意 1 秒窗口内的音符上限 */
  maxPerSecond: number
}

const SPEC: Record<string, Spec> = {
  demo: { minNotes: 80, maxNotes: 120, minSec: 87, maxSec: 93, minGapMs: 120, maxPerSecond: 4 },
  twinkle: { minNotes: 60, maxNotes: 120, minSec: 35, maxSec: 50, minGapMs: 120, maxPerSecond: 5 },
}

const FALLBACK_SPEC: Spec = {
  minNotes: 20,
  maxNotes: 200,
  minSec: 15,
  maxSec: 180,
  minGapMs: 90,
  maxPerSecond: 6,
}

const CHARTS: Array<{ raw: unknown; spec: Spec }> = [
  { raw: demoRaw, spec: SPEC['demo'] ?? FALLBACK_SPEC },
  { raw: twinkleRaw, spec: SPEC['twinkle'] ?? FALLBACK_SPEC },
]

let failures = 0

function check(ok: boolean, label: string, detail = ''): void {
  if (ok) {
    console.log(`  ✓ ${label}`)
    return
  }
  const line = detail ? `${label} —— ${detail}` : label
  console.log(`  ✗ ${line}`)
  failures++
}

function pad(value: string | number, width: number): string {
  return String(value).padEnd(width)
}

function padStart(value: string | number, width: number): string {
  return String(value).padStart(width)
}

function validate(raw: unknown, spec: Spec): void {
  let chart: ChartFile
  try {
    chart = parseChart(raw)
  } catch (error) {
    console.error(`谱面无法解析：${error instanceof Error ? error.message : String(error)}`)
    throw error
  }

  const notes = buildNotes(chart)
  const totalBeats = totalBeatsOf(chart)
  const durationSec = (totalBeats * 60000) / chart.bpm / 1000
  const lastNote = notes[notes.length - 1]
  const playedSec = lastNote ? lastNote.timeMs / 1000 : 0
  const averageRate = playedSec > 0 ? notes.length / playedSec : 0

  console.log('')
  console.log('='.repeat(78))
  console.log(
    `谱面：${chart.title} [${chart.id}] · ${chart.difficulty} · ${chart.bpm} BPM · ${chart.phrases.length} 段 · ${notes.length} note`,
  )
  console.log(
    `下落：一屏 ${chart.music.leadBeats} 拍（${Math.round(chart.music.leadBeats * (60000 / chart.bpm))}ms）· 加速度 ${chart.music.fallAccel}`,
  )
  console.log('')
  console.log('段落：')
  console.log(
    `  ${pad('#', 3)}${padStart('起拍', 6)}${padStart('字符', 6)}${padStart('note', 6)}${padStart('起(s)', 8)}${padStart('止(s)', 8)}  代码`,
  )
  chart.phrases.forEach((phrase, line) => {
    const own = notes.filter((note) => note.line === line)
    const first = own[0]
    const last = own[own.length - 1]
    const from = first ? (first.timeMs / 1000).toFixed(2) : '-'
    const to = last ? (last.timeMs / 1000).toFixed(2) : '-'
    console.log(
      `  ${pad(line + 1, 3)}${padStart(phrase.startBeat, 6)}${padStart(phrase.code.length, 6)}${padStart(own.length, 6)}${padStart(from, 8)}${padStart(to, 8)}  ${phrase.code}`,
    )
  })
  console.log('')
  console.log('结构：')

  check(
    notes.length >= spec.minNotes && notes.length <= spec.maxNotes,
    `note 数量在 ${spec.minNotes}–${spec.maxNotes} 之间`,
    `实际 ${notes.length}`,
  )

  // 每个非空格字符都必须对应且只对应一个 note
  const expectedNotes: Array<{ line: number; col: number; char: string }> = []
  chart.phrases.forEach((phrase, line) => {
    for (let col = 0; col < phrase.code.length; col++) {
      const char = phrase.code[col] ?? ''
      if (char !== ' ') expectedNotes.push({ line, col, char })
    }
  })
  check(
    notes.length === expectedNotes.length,
    'note 数量 = 代码里非空格字符数',
    `note ${notes.length} 个，非空格字符 ${expectedNotes.length} 个`,
  )

  let mismatch = ''
  for (let i = 0; i < expectedNotes.length; i++) {
    const want = expectedNotes[i]
    const got: Note | undefined = notes[i]
    if (!want || !got) {
      mismatch = `第 ${i} 个音符缺失`
      break
    }
    if (got.line !== want.line || got.col !== want.col || got.char !== want.char) {
      mismatch = `第 ${i} 个音符应为第 ${want.line + 1} 行第 ${want.col + 1} 列 "${want.char}"，实际为第 ${got.line + 1} 行第 ${got.col + 1} 列 "${got.char}"`
      break
    }
  }
  check(mismatch === '', '每个非空格字符都生成了对应位置的音符', mismatch)

  // char 与 code/shift 映射一致
  let mappingError = ''
  for (const note of notes) {
    const back = codeToChar(note.code, note.shift)
    if (back !== note.char) {
      mappingError = `音符 #${note.index} "${note.char}" 的 ${note.shift ? 'Shift + ' : ''}${note.code} 反查得到 ${JSON.stringify(back)}`
      break
    }
  }
  check(mappingError === '', 'char 与 code/shift 双向映射一致', mappingError)

  // 时间严格递增 + 最小间隔
  let timeError = ''
  for (let i = 0; i < notes.length; i++) {
    const current = notes[i]
    const prev = notes[i - 1]
    if (!current) {
      timeError = `第 ${i} 个音符缺失`
      break
    }
    if (prev && current.timeMs <= prev.timeMs) {
      timeError = `音符 #${current.index} 时间 ${current.timeMs}ms 未严格大于前一个 ${prev.timeMs}ms`
      break
    }
    if (prev && current.timeMs - prev.timeMs < spec.minGapMs) {
      timeError = `音符 #${current.index} 与前一个只差 ${(current.timeMs - prev.timeMs).toFixed(0)}ms，低于 ${spec.minGapMs}ms`
      break
    }
  }
  check(timeError === '', `timeMs 严格递增且相邻间隔 ≥ ${spec.minGapMs}ms`, timeError)

  // 密度
  let peak = 0
  for (let i = 0; i < notes.length; i++) {
    const start = notes[i]
    if (!start) continue
    let count = 0
    for (let j = i; j < notes.length; j++) {
      const other = notes[j]
      if (!other) break
      if (other.timeMs - start.timeMs > 1000) break
      count++
    }
    if (count > peak) peak = count
  }
  check(
    peak <= spec.maxPerSecond,
    `任意 1 秒内不超过 ${spec.maxPerSecond} 个 note`,
    `最密 1 秒内有 ${peak} 个`,
  )

  // 时长
  check(
    durationSec >= spec.minSec && durationSec <= spec.maxSec,
    `总时长在 ${spec.minSec}–${spec.maxSec} 秒之间`,
    `实际 ${durationSec.toFixed(2)} 秒（${totalBeats} 拍）`,
  )

  // 段落不重叠
  let overlap = ''
  for (let i = 1; i < chart.phrases.length; i++) {
    const prev = chart.phrases[i - 1]
    const current = chart.phrases[i]
    if (!prev || !current) continue
    const prevEnd = prev.startBeat + (prev.onsets[prev.onsets.length - 1] ?? 0)
    if (current.startBeat < prevEnd) {
      overlap = `第 ${i} 段起拍 ${current.startBeat} 早于上一段最后一个音符 ${prevEnd}`
      break
    }
  }
  check(overlap === '', '段落之间不重叠', overlap)

  console.log('')
  console.log('音乐：')

  const melody = chart.music.melody
  let melodyError = ''
  for (let i = 0; i < melody.length; i++) {
    const note = melody[i]
    const prev = melody[i - 1]
    if (!note) continue
    if (prev && note.beat <= prev.beat) {
      melodyError = `第 ${i} 个旋律音（第 ${note.beat} 拍）没有晚于前一个`
      break
    }
    if (note.midi < 12 || note.midi > 120) {
      melodyError = `第 ${i} 个旋律音 midi ${note.midi} 越界`
      break
    }
  }
  check(melodyError === '', '旋律按拍位严格递增且音高合法', melodyError)

  if (melody.length > 0) {
    const melodyBeats = new Set(melody.map((note) => note.beat.toFixed(4)))
    const missing = notes.filter((note) => !melodyBeats.has(note.beat.toFixed(4)))
    check(
      missing.length === 0,
      '每个可打音符都踩在旋律音上（落点 = 发声点）',
      missing.length > 0
        ? `${missing.length} 个音符没有旋律：第一个是 #${missing[0]?.index} 第 ${missing[0]?.beat} 拍`
        : '',
    )
    const extra = melody.length - notes.length
    check(
      extra <= 8,
      '旋律没有大量玩家打不到的多余音（允许 ≤8 个过门）',
      `旋律 ${melody.length} 个音 / 可打 ${notes.length} 个`,
    )
    // 旋律音高必须逐拍对得上：抽查首尾各一个
    const first = notes[0]
    const last = notes[notes.length - 1]
    const head = first ? melody.find((note) => note.beat === first.beat) : undefined
    const tail = last ? melody.find((note) => note.beat === last.beat) : undefined
    check(
      (!first || head !== undefined) && (!last || tail !== undefined),
      '首尾音符都能在旋律里找到对应音',
      `first=${first ? head?.midi : '-'} last=${last ? tail?.midi : '-'}`,
    )
    check(
      notes.every((note) => note.midi !== null),
      '每个音符都挂上了音高（舞台按音高着色）',
    )
  } else {
    check(chart.music.noteHits, '无旋律的谱面开启了 noteHits（每个音符自带落点声）')
    check(
      chart.music.noteHitScale.length > 0,
      'noteHits 提供了音阶',
      `实际 ${chart.music.noteHitScale.length} 个音`,
    )
  }

  const bass = chart.music.bass
  if (bass) {
    check(
      bass.notes.every((midi) => midi >= 12 && midi <= 60),
      '低音写在低音区（midi 12–60）',
      `最低 ${Math.min(...bass.notes)} / 最高 ${Math.max(...bass.notes)}`,
    )
  }

  const drums = chart.drums
  const drumOffsets = [...drums.kick, ...drums.snare, ...drums.hat]
  check(
    drumOffsets.every((offset) => offset >= 0 && offset < chart.beatsPerBar),
    '鼓点拍位都落在小节内',
    drumOffsets.some((offset) => offset < 0 || offset >= chart.beatsPerBar)
      ? `有越界拍位，beatsPerBar=${chart.beatsPerBar}`
      : '',
  )

  console.log('')
  console.log(
    `规模：${notes.length} note / ${playedSec.toFixed(1)}s 可打区间 / 总时长 ${durationSec.toFixed(1)}s / 平均 ${averageRate.toFixed(2)} note/秒`,
  )
  console.log(
    `音乐：${melody.length} 个旋律音${bass ? ` · 低音 ${bass.notes.length} 小节循环` : ''} · 每拍 ${beatToMs(chart, 1).toFixed(1)}ms`,
  )

  if (melody.length === 0) {
    // 没有旋律的关卡只靠音阶点击发声，这里顺带报一下音高循环
    console.log(`落点声：音阶 ${chart.music.noteHitScale.join(' / ')} 循环`)
  }
}

for (const entry of CHARTS) validate(entry.raw, entry.spec)

console.log('')
console.log('='.repeat(78))
if (failures > 0) {
  console.log(`${failures} 项未通过。`)
  throw new Error(`谱面校验失败：${failures} 项`)
}
console.log(`${CHARTS.length} 份谱面全部通过。`)

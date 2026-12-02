import type { BassLine, ChartFile, ChartMusic, ChartPhrase, MelodyNote, Note } from '../types'
import { charToKey } from '../input/keymap'

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function asNumberArray(value: unknown, path: string): number[] {
  if (!Array.isArray(value) || !value.every(isNumber)) {
    throw new ChartError(`${path} 必须是数字数组`)
  }
  return value as number[]
}

export class ChartError extends Error {
  constructor(message: string) {
    super(`谱面错误：${message}`)
    this.name = 'ChartError'
  }
}

function asObject(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ChartError(`${path} 必须是对象`)
  }
  return value as Record<string, unknown>
}

function parseMelody(raw: unknown): MelodyNote[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) throw new ChartError('music.melody 必须是数组')
  const out: MelodyNote[] = []
  raw.forEach((item, index) => {
    const src = asObject(item, `music.melody[${index}]`)
    const beat = src['beat']
    const midi = src['midi']
    const durBeats = src['durBeats']
    if (!isNumber(beat) || beat < 0) throw new ChartError(`music.melody[${index}].beat 非法`)
    if (!isNumber(midi) || midi < 12 || midi > 120) {
      throw new ChartError(`music.melody[${index}].midi 非法`)
    }
    if (!isNumber(durBeats) || durBeats <= 0) {
      throw new ChartError(`music.melody[${index}].durBeats 非法`)
    }
    const gain = src['gain']
    out.push({
      beat,
      midi,
      durBeats,
      ...(isNumber(gain) ? { gain } : {}),
    })
  })
  return out.sort((a, b) => a.beat - b.beat)
}

function parseBass(raw: unknown): BassLine | undefined {
  if (raw === undefined) return undefined
  const src = asObject(raw, 'music.bass')
  const notes = asNumberArray(src['notes'], 'music.bass.notes')
  if (notes.length === 0) throw new ChartError('music.bass.notes 不能为空')
  const stepBeats = src['stepBeats']
  const durBeats = src['durBeats']
  if (!isNumber(stepBeats) || stepBeats <= 0) throw new ChartError('music.bass.stepBeats 非法')
  if (!isNumber(durBeats) || durBeats <= 0) throw new ChartError('music.bass.durBeats 非法')
  const gain = src['gain']
  return {
    notes,
    stepBeats,
    durBeats,
    ...(isNumber(gain) ? { gain } : {}),
  }
}

function parseMusic(raw: unknown): ChartMusic {
  const src = asObject(raw, 'music')
  const leadBeats = src['leadBeats']
  const fallAccel = src['fallAccel']
  if (!isNumber(leadBeats) || leadBeats < 1 || leadBeats > 12) {
    throw new ChartError('music.leadBeats 必须在 1–12 拍之间')
  }
  if (!isNumber(fallAccel) || fallAccel < 0 || fallAccel > 0.7) {
    throw new ChartError('music.fallAccel 必须在 0–0.7 之间')
  }
  const noteHitScale = asNumberArray(src['noteHitScale'] ?? [], 'music.noteHitScale')
  const bass = parseBass(src['bass'])
  return {
    leadBeats,
    fallAccel,
    melody: parseMelody(src['melody']),
    ...(bass ? { bass } : {}),
    noteHits: src['noteHits'] === true,
    noteHitScale,
  }
}

/**
 * 轻量运行时校验。谱面的结构性约束由 scripts/validate-chart.ts 在
 * `npm run check` 中把关，这里只防止脏数据把运行时打挂。
 */
export function parseChart(raw: unknown): ChartFile {
  if (typeof raw !== 'object' || raw === null) throw new ChartError('根节点必须是对象')
  const src = raw as Record<string, unknown>

  const bpm = src.bpm
  if (!isNumber(bpm) || bpm <= 0) throw new ChartError('bpm 必须是正数')

  const beatsPerBar = src.beatsPerBar
  if (!isNumber(beatsPerBar) || beatsPerBar < 1) throw new ChartError('beatsPerBar 非法')

  const countInBeats = src.countInBeats
  if (!isNumber(countInBeats) || countInBeats < 0) throw new ChartError('countInBeats 非法')

  const tailBeats = src.tailBeats
  if (!isNumber(tailBeats) || tailBeats < 0) throw new ChartError('tailBeats 非法')

  const drumsSrc = asObject(src.drums, 'drums')

  const phrasesRaw = src.phrases
  if (!Array.isArray(phrasesRaw) || phrasesRaw.length === 0) {
    throw new ChartError('phrases 必须是非空数组')
  }

  const phrases: ChartPhrase[] = phrasesRaw.map((item, index) => {
    const phrase = asObject(item, `phrases[${index}]`)
    const code = phrase['code']
    if (typeof code !== 'string' || code.length === 0) {
      throw new ChartError(`phrases[${index}].code 必须是非空字符串`)
    }
    const startBeat = phrase['startBeat']
    if (!isNumber(startBeat) || startBeat < 0) {
      throw new ChartError(`phrases[${index}].startBeat 非法`)
    }
    const onsets = asNumberArray(phrase['onsets'], `phrases[${index}].onsets`)
    const typed = code.replace(/ /g, '').length
    if (onsets.length !== typed) {
      throw new ChartError(
        `phrases[${index}] 有 ${typed} 个可打字符，但给了 ${onsets.length} 个 onsets`,
      )
    }
    if (onsets.some((onset) => onset < 0)) {
      throw new ChartError(`phrases[${index}].onsets 不能为负`)
    }
    for (let i = 1; i < onsets.length; i++) {
      const prev = onsets[i - 1]
      const current = onsets[i]
      if (prev !== undefined && current !== undefined && current <= prev) {
        throw new ChartError(`phrases[${index}].onsets 必须严格递增（第 ${i} 个）`)
      }
    }
    return { code, startBeat, onsets }
  })

  return {
    version: isNumber(src.version) ? src.version : 3,
    id: typeof src.id === 'string' ? src.id : 'demo',
    title: typeof src.title === 'string' ? src.title : 'Untitled',
    ...(typeof src.subtitle === 'string' ? { subtitle: src.subtitle } : {}),
    difficulty: typeof src.difficulty === 'string' ? src.difficulty : '未标注',
    blurb: typeof src.blurb === 'string' ? src.blurb : '',
    bpm,
    beatsPerBar,
    countInBeats,
    tailBeats,
    drums: {
      kick: asNumberArray(drumsSrc['kick'] ?? [], 'drums.kick'),
      snare: asNumberArray(drumsSrc['snare'] ?? [], 'drums.snare'),
      hat: asNumberArray(drumsSrc['hat'] ?? [], 'drums.hat'),
    },
    music: parseMusic(src.music),
    phrases,
  }
}

/** 拍位 → 毫秒。当前所有关卡都是恒定 BPM（变速曲需要 tempo map，见 KNOWN_ISSUES）。 */
export function beatToMs(chart: ChartFile, beat: number): number {
  return (beat * 60000) / chart.bpm
}

/** 旋律按拍位建索引，方便把音高挂到音符上。 */
function melodyIndex(chart: ChartFile): Map<number, number> {
  const index = new Map<number, number>()
  for (const note of chart.music.melody) {
    index.set(Math.round(note.beat * 1000), note.midi)
  }
  return index
}

/**
 * 把乐句展开成按时间排序的音符列表（固定谱面，无自动生成）。
 *
 * 拍位直接来自 `onsets`，所以音符总是落在音乐上；空格不占拍、不生成音符，
 * 只为读代码方便。每个乐句是一行代码，因此 line = 乐句序号，col = 行内字符下标。
 */
export function buildNotes(chart: ChartFile): Note[] {
  const notes: Note[] = []
  const melody = melodyIndex(chart)

  chart.phrases.forEach((phrase, line) => {
    let typed = 0
    for (let col = 0; col < phrase.code.length; col++) {
      const char = phrase.code[col] ?? ''
      if (char === ' ') continue

      const onset = phrase.onsets[typed]
      typed += 1
      if (onset === undefined) {
        throw new ChartError(`phrases[${line}] 缺少第 ${typed} 个字符的 onset`)
      }

      const spec = charToKey(char)
      if (!spec) {
        throw new ChartError(
          `phrases[${line}].code 第 ${col + 1} 个字符 "${char}" 无法映射到键盘按键`,
        )
      }

      const beat = phrase.startBeat + onset
      notes.push({
        index: notes.length,
        char,
        code: spec.code,
        shift: spec.shift,
        line,
        col,
        beat,
        timeMs: beatToMs(chart, beat),
        midi: melody.get(Math.round(beat * 1000)) ?? null,
      })
    }
  })

  return notes
}

/** 总拍数（含尾音），与音符列表无关，只由谱面决定。 */
export function totalBeatsOf(chart: ChartFile): number {
  let lastBeat = 0
  for (const phrase of chart.phrases) {
    const lastOnset = phrase.onsets[phrase.onsets.length - 1]
    if (lastOnset === undefined) continue
    const end = phrase.startBeat + lastOnset
    if (end > lastBeat) lastBeat = end
  }
  return lastBeat + chart.tailBeats
}

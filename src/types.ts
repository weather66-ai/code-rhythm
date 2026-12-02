/** 谱面文件的原始结构（charts/*.json 的形状）。 */
export type DrumKind = 'kick' | 'snare' | 'hat'

export interface DrumPattern {
  /** 每小节内的鼓点拍位，0 表示小节第一拍 */
  kick: number[]
  snare: number[]
  hat: number[]
}

/** 旋律里的一个音。玩家打的那个字，落在这一拍上。 */
export interface MelodyNote {
  /** 相对歌曲第 0 拍的拍位 */
  beat: number
  /** MIDI 音高，60 = C4 */
  midi: number
  /** 时值（拍） */
  durBeats: number
  gain?: number
}

/** 低音：`notes` 是逐小节的根音，按 stepBeats 在每小节里重复。 */
export interface BassLine {
  notes: number[]
  stepBeats: number
  durBeats: number
  gain?: number
}

/**
 * 谱面自带的音乐。关卡 = 代码 + 节奏 + 音色参数，
 * 换一首曲子只需要换一份 JSON，引擎不认识具体的歌。
 */
export interface ChartMusic {
  /** 音符提前多少拍出现（下落窗口长度） */
  leadBeats: number
  /** 下落加速度：0 = 匀速，越大越"砸"向判定线（落点不变） */
  fallAccel: number
  /** 旋律；空数组表示这首曲子只靠鼓点和音符点击发声 */
  melody: MelodyNote[]
  bass?: BassLine
  /** 没有旋律时，让每个打字音符自带一声拨弦，保证落点就是发声点 */
  noteHits: boolean
  /** noteHits 用的音阶（MIDI），按音符序号循环取音 */
  noteHitScale: number[]
}

/**
 * 一个代码片段 = 一行代码 = 一个乐句。
 * `onsets` 是每个非空格字符相对 startBeat 的拍位，长度必须等于非空格字符数。
 * 节奏由音乐决定，和空格无关——空格只为可读性存在，不占拍、不用敲。
 */
export interface ChartPhrase {
  code: string
  startBeat: number
  onsets: number[]
}

export interface ChartFile {
  version: number
  id: string
  title: string
  subtitle?: string
  /** 展示用的难度标签 */
  difficulty: string
  /** 关卡选择页的一句话说明 */
  blurb: string
  bpm: number
  beatsPerBar: number
  countInBeats: number
  tailBeats: number
  drums: DrumPattern
  music: ChartMusic
  phrases: ChartPhrase[]
}

/**
 * 谱面展开后的单个音符：一个必须被敲下的字符。
 * 空格只占版面、不生成音符（见 loadChart.buildNotes）。
 */
export interface Note {
  /** 相对歌曲起点（第 0 拍）的毫秒数，判定唯一时间基准 */
  timeMs: number
  /** 拍位：渲染按它排布，变速曲也能对齐 */
  beat: number
  char: string
  /** KeyboardEvent.code */
  code: string
  shift: boolean
  /** 代码行号，= 乐句序号 */
  line: number
  /** 行内字符位置（从 0 开始，含缩进与空格） */
  col: number
  /** 全曲展开顺序中的序号 */
  index: number
  /** 对应的旋律音高；没有旋律的谱面为 null */
  midi: number | null
}

/** 对局状态机：idle → playing ⇄ paused → result。 */
export type GamePhase = 'idle' | 'playing' | 'paused' | 'result'

/** 一次按键给玩家的反馈类型。 */
export type FeedbackKind = 'perfect' | 'good' | 'miss' | 'typo'

export interface Feedback {
  kind: FeedbackKind
  /** 本次按键针对的字符 */
  char: string
  /** 偏差毫秒，负数表示抢拍 */
  offsetMs: number
  /** 发生时的歌曲时间（毫秒） */
  atMs: number
}

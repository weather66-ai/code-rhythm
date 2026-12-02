import type { FeedbackKind } from './types'

/** 计分与准确率权重。Miss 不计分也不计权重。 */
export const SCORE: Record<'perfect' | 'good', number> = {
  perfect: 100,
  good: 50,
}

export const ACCURACY_WEIGHT: Record<'perfect' | 'good', number> = {
  perfect: 1,
  good: 0.5,
}

/**
 * 右侧键盘舞台的显示参数。
 *
 * 下落窗口的"提前量"不在这里：它按拍算，写在每关谱面的 `music.leadBeats` 里，
 * 这样换 BPM 不用改渲染代码，也不会随播放速率漂移。
 */
export const STAGE = {
  /** 一屏最多画几个音符，防止极端谱面把 GPU 拖死 */
  maxNotes: 24,
} as const

/** 游戏速度（播放速率）。1 = 原速，越小越慢。 */
export const SPEED = {
  min: 0.4,
  max: 1.2,
  step: 0.05,
  /** 默认比原速慢一档：第一次玩的人几乎都会觉得原速太快 */
  default: 0.75,
} as const

/** 把任意输入收成合法速率：夹到范围内并按 step 吸附。 */
export function clampRate(value: number): number {
  if (!Number.isFinite(value)) return SPEED.default
  const snapped = Math.round(value / SPEED.step) * SPEED.step
  const bounded = Math.min(SPEED.max, Math.max(SPEED.min, snapped))
  return Math.round(bounded * 100) / 100
}

/** 速率的显示文本，例如 0.75× / 1×。 */
export function formatRate(rate: number): string {
  const value = Math.round(rate * 100) / 100
  return `${Number.isInteger(value) ? String(value) : String(value).replace(/0$/, '')}×`
}

export const FEEDBACK_LABEL: Record<FeedbackKind, string> = {
  perfect: '完美',
  good: '不错',
  miss: '失误',
  typo: '按错',
}

/** 黑绿主色下的判定配色：完美亮绿、不错青柠、失误红、按错琥珀。 */
export const FEEDBACK_COLOR: Record<FeedbackKind, string> = {
  perfect: '#4dff9f',
  good: '#c6f36b',
  miss: '#ff5c5c',
  typo: '#ffb020',
}

/** 反馈文字在舞台上停留多久（毫秒） */
export const FEEDBACK_TTL_MS = 520

export const MASTER_GAIN = 0.85

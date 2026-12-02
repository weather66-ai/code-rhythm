/**
 * 校准的纯计算部分：给定"每次点击的时间"和"节拍网格"，算出玩家整体早/晚多少。
 *
 * 这里不碰 AudioContext、不碰 DOM，方便直接对时间序列做单元测试。
 */

export const CALIBRATION = {
  /** 需要点满的次数 */
  taps: 8,
  /** 正式开始计分前的预备拍（给玩家进入节奏用，不计入结果） */
  leadIn: 4,
  /** 节拍间隔（毫秒） */
  intervalMs: 500,
  /** 少于这么多次点击就认为没测准，只提示不保存 */
  minSamples: 3,
  /** 合法偏移范围（毫秒） */
  limitMs: 400,
} as const

/**
 * 把每次点击吸附到最近的节拍，返回相对该拍的偏差（毫秒，正数=晚）。
 *
 * `firstClickSec` 是第一个"计分拍"在 AudioContext 时间轴上的位置。
 * 落在计分区间之外的点击（抢在预备拍里、或者拖到结束之后）会被丢掉。
 */
export function tapOffsetsMs(
  tapTimesSec: readonly number[],
  firstClickSec: number,
  intervalSec: number,
  tapCount: number = CALIBRATION.taps,
): number[] {
  if (intervalSec <= 0) return []
  const offsets: number[] = []
  for (const tap of tapTimesSec) {
    if (!Number.isFinite(tap)) continue
    const beat = Math.round((tap - firstClickSec) / intervalSec)
    if (beat < 0 || beat >= tapCount) continue
    // 亚毫秒精度对校准没有意义，直接取整，顺便消掉浮点误差
    offsets.push(Math.round((tap - firstClickSec - beat * intervalSec) * 1000))
  }
  return offsets
}

/**
 * 汇总偏差：去掉一个最大值和一个最小值后取平均，减少手滑的影响。
 * 样本不足 4 个时不裁剪，直接平均；没有样本返回 0。
 */
export function summarizeOffsetMs(offsets: readonly number[]): number {
  if (offsets.length === 0) return 0
  const sorted = [...offsets].sort((a, b) => a - b)
  const kept = sorted.length >= 4 ? sorted.slice(1, -1) : sorted
  const sum = kept.reduce((acc, value) => acc + value, 0)
  return Math.round(sum / kept.length)
}

/** 把外部输入（手填、存储里的旧值）收拾成合法偏移。 */
export function sanitizeOffsetMs(value: number, limitMs = 400): number {
  if (!Number.isFinite(value)) return 0
  const rounded = Math.round(value)
  return Math.max(-limitMs, Math.min(limitMs, rounded))
}

/**
 * 裁剪后的极差（毫秒），用来看这次点击稳不稳。
 * 极差大说明点击忽快忽慢，平均值没什么意义，应该重测。
 */
export function offsetSpreadMs(offsets: readonly number[]): number {
  if (offsets.length === 0) return 0
  const sorted = [...offsets].sort((a, b) => a - b)
  const kept = sorted.length >= 4 ? sorted.slice(1, -1) : sorted
  const first = kept[0] ?? 0
  const last = kept[kept.length - 1] ?? 0
  return last - first
}

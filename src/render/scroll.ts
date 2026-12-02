/**
 * 下落运动的纯数学。舞台只负责画，位置全在这里算，方便单测。
 *
 * 竖轴的单位是"拍"而不是毫秒：一屏幕固定露出 leadBeats 拍，
 * 所以 BPM 快的关卡自然落得更快，鼓点、小节线和音符共用同一个坐标系。
 *
 * `fallAccel` 让音符在接近判定线时略微加速（落点是精确的，只是中段慢一点）：
 * 视觉上每个音都"砸"在自己的鼓点上，而不是匀速漂下来。
 */

export const MAX_FALL_ACCEL = 0.6

export interface ScrollSpec {
  /** 一屏露出多少拍 */
  leadBeats: number
  /** 判定线到画面顶部的像素距离 */
  travel: number
  /** 0 = 匀速，越大越接近判定线时越快 */
  fallAccel: number
}

/**
 * 剩余拍数 → 占 travel 的比例。
 * 剩余 0 拍返回 0（正落在判定线上），剩余 leadBeats 拍返回 1（画面顶部）。
 * 超过 1 的部分留给"还没进画面"的音符，夹到 1.6 防止数值发散。
 */
export function scrollRatio(remainingBeats: number, leadBeats: number, fallAccel: number): number {
  const span = leadBeats > 0 ? leadBeats : 1
  const accel = Math.min(MAX_FALL_ACCEL, Math.max(0, fallAccel))
  const raw = remainingBeats / span
  const u = raw < 0 ? 0 : raw > 1.6 ? 1.6 : raw
  return (1 - accel) * u + accel * u * u
}

/** 音符此刻离判定线多高（像素）。 */
export function noteRisePx(remainingBeats: number, spec: ScrollSpec): number {
  return spec.travel * scrollRatio(remainingBeats, spec.leadBeats, spec.fallAccel)
}

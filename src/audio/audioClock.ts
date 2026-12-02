import { MASTER_GAIN } from '../config'

/**
 * 唯一的歌曲时钟。
 *
 * 判定、渲染、进度、倒数全部只读 `getSongTimeMs()`，没有任何第二套计时。
 * 暂停用 `AudioContext.suspend()`：规范保证 `currentTime` 在挂起期间不前进，
 * 因此恢复后音频与谱面时间天然对齐，不需要手动记账。
 *
 * 练习降速靠 `rate`：歌曲时间 = (当前 - 起点) × 1000 × rate，
 * 鼓点按 `60 / bpm / rate` 排程，两边同一个系数，谱面和声音不会脱节。
 */

/** 点击开始后等这么久再响第一拍，给音频图留出建立时间。 */
const START_DELAY_SEC = 0.15
export class AudioClock {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private startAt = 0
  private started = false
  private muted = false
  private playbackRate = 1

  get context(): AudioContext | null {
    return this.ctx
  }

  /** 主输出节点，鼓点与按键音都接到这里。 */
  get output(): GainNode | null {
    return this.master
  }

  /** 第 0 拍在 AudioContext 时间轴上的位置（秒）。 */
  get startTime(): number {
    return this.startAt
  }

  get isStarted(): boolean {
    return this.started
  }

  /** 必须在用户手势里调用一次，浏览器才允许出声。 */
  async unlock(): Promise<void> {
    const ctx = this.ensure()
    if (ctx.state !== 'running') await ctx.resume()
  }

  private ensure(): AudioContext {
    if (this.ctx) return this.ctx
    const ctx = new AudioContext({ latencyHint: 'interactive' })
    const master = ctx.createGain()
    master.gain.value = this.muted ? 0 : MASTER_GAIN
    master.connect(ctx.destination)
    this.ctx = ctx
    this.master = master
    return ctx
  }

  /** 重新开始计时，返回第 0 拍的 AudioContext 时间（秒）。 */
  start(): number {
    const ctx = this.ensure()
    this.startAt = ctx.currentTime + START_DELAY_SEC
    this.started = true
    return this.startAt
  }

  /** 播放速率，1 = 原速，0.75 = 练习降速。只能在开始前改，中途改会让时间跳变。 */
  get rate(): number {
    return this.playbackRate
  }

  setRate(rate: number): void {
    if (!Number.isFinite(rate) || rate <= 0) return
    this.playbackRate = rate
  }

  /**
   * 当前歌曲时间（毫秒）。第 0 拍为 0，开始前为负（预备拍倒计时就靠这个）。
   * 暂停时 AudioContext 冻结，这里随之冻结。
   */
  getSongTimeMs(): number {
    if (!this.ctx || !this.started) return 0
    return (this.ctx.currentTime - this.startAt) * 1000 * this.playbackRate
  }

  async suspend(): Promise<void> {
    const ctx = this.ctx
    if (ctx && ctx.state === 'running') await ctx.suspend()
  }

  async resume(): Promise<boolean> {
    const ctx = this.ctx
    if (!ctx) return false
    if (ctx.state === 'suspended') await ctx.resume()
    return ctx.state === 'running'
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    const ctx = this.ctx
    const master = this.master
    if (!ctx || !master) return
    master.gain.cancelScheduledValues(ctx.currentTime)
    master.gain.setTargetAtTime(muted ? 0 : MASTER_GAIN, ctx.currentTime, 0.01)
  }
}

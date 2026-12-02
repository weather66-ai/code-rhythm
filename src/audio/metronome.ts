import type { AudioClock } from './audioClock'

export interface MetronomePlan {
  /** 第一下"计分拍"在 AudioContext 时间轴上的位置（秒） */
  firstClickSec: number
  /** 节拍间隔（秒） */
  intervalSec: number
  /** 全部点击的最后一拍位置（秒），用来判断什么时候结束 */
  lastClickSec: number
}

/**
 * 校准用的节拍器：一次把 12 下点击全部排进音频图，之后不再需要计时器。
 *
 * 只有 6 秒左右，所以不需要像鼓点那样做前瞻排程；排完就完事，
 * 判定偏移靠"点击时间 - 最近的拍"，与这里无关。
 */
export class Metronome {
  private voices: OscillatorNode[] = []

  constructor(private readonly clock: AudioClock) {}

  /** 调用前必须先 clock.unlock()，否则没有 AudioContext。 */
  start(leadIn: number, taps: number, intervalMs: number): MetronomePlan {
    const ctx = this.clock.context
    const output = this.clock.output
    if (!ctx || !output) throw new Error('音频还没解锁，不能启动节拍器')

    this.stop()
    const intervalSec = intervalMs / 1000
    // 留一点建立时间，避免第一下被调度延迟吃掉
    const startSec = ctx.currentTime + 0.35
    const total = leadIn + taps
    let last = startSec
    for (let i = 0; i < total; i++) {
      const at = startSec + i * intervalSec
      last = at
      this.click(at, i >= leadIn, output)
    }

    return {
      firstClickSec: startSec + leadIn * intervalSec,
      intervalSec,
      lastClickSec: last,
    }
  }

  /** 掐掉还没响的点击（中途取消校准用）。 */
  stop(): void {
    for (const voice of this.voices) {
      try {
        voice.stop()
        voice.disconnect()
      } catch {
        // 已经停过的节点会抛错，忽略
      }
    }
    this.voices = []
  }

  private click(at: number, accent: boolean, output: GainNode): void {
    const ctx = this.clock.context
    if (!ctx) return
    const osc = ctx.createOscillator()
    osc.type = 'square'
    osc.frequency.setValueAtTime(accent ? 1760 : 1046, at)
    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, at)
    env.gain.exponentialRampToValueAtTime(accent ? 0.16 : 0.1, at + 0.003)
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.07)
    osc.connect(env)
    env.connect(output)
    osc.start(at)
    osc.stop(at + 0.08)
    this.voices.push(osc)
  }
}

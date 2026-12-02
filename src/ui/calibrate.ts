import type { AudioClock } from '../audio/audioClock'
import type { Metronome, MetronomePlan } from '../audio/metronome'
import { CALIBRATION, offsetSpreadMs, sanitizeOffsetMs, summarizeOffsetMs, tapOffsetsMs } from '../game/calibration'

/** 浮层容器：由 main 提供，校准页自己不知道 overlay 怎么实现的。 */
export interface CalibrateHost {
  show(html: string): void
  hide(): void
}

export interface CalibrateOptions {
  /** 当前生效的偏移，进页面时显示 */
  getOffset: () => number
  /** 玩家确认保存 */
  onSave: (offsetMs: number) => void
  /** 退出（保存或取消都会走这里） */
  onClose: () => void
}

const TAP_KEYS = new Set(['Space', 'Enter', 'NumpadEnter'])

const TAP_HELP =
  '听到「嗒」就立刻按 <kbd>空格</kbd>（或点圆盘）。先 4 下预备拍，之后 8 下计入结果。'

function signed(ms: number): string {
  const rounded = Math.round(ms)
  return rounded > 0 ? `+${rounded} ms` : `${rounded} ms`
}

/**
 * 校准页：4 拍预备 + 8 拍点击，算平均偏差并存起来。
 *
 * 时间全部取自 `AudioContext.currentTime`，与判定用同一个时钟；
 * 这里的 `requestAnimationFrame` 只用来点亮节拍指示，不参与任何判定。
 */
export class CalibrateView {
  private active = false
  private state: 'intro' | 'tapping' | 'result' = 'intro'
  private plan: MetronomePlan | null = null
  /** 拍序号 → 点击时刻（秒）。同一拍重复点只算第一次。 */
  private taps = new Map<number, number>()
  private offsets: number[] = []
  private measured: number | null = null
  private lastBeat = Number.NaN
  private frame = 0

  constructor(
    private readonly clock: AudioClock,
    private readonly metronome: Metronome,
    private readonly host: CalibrateHost,
    private readonly options: CalibrateOptions,
  ) {}

  get isActive(): boolean {
    return this.active
  }

  open(): void {
    this.active = true
    this.state = 'intro'
    this.plan = null
    this.taps.clear()
    this.offsets = []
    this.measured = null
    this.host.show(this.introMarkup())
  }

  /** 浮层里的按钮。返回 true 表示这个动作归校准页处理。 */
  handleAction(action: string): boolean {
    if (!this.active) return false
    switch (action) {
      case 'cal-start':
      case 'cal-retry':
        void this.begin()
        return true
      case 'cal-save':
        this.save()
        return true
      case 'cal-manual':
        this.saveManual()
        return true
      case 'cal-cancel':
        this.close()
        return true
      default:
        return false
    }
  }

  /** 键盘事件。校准期间吞掉所有按键，避免空格被当成"开始游戏"。 */
  handleKey(event: KeyboardEvent): boolean {
    if (!this.active) return false
    if (event.code === 'Escape') {
      this.close()
      return true
    }
    if (!TAP_KEYS.has(event.code)) return true

    if (this.state === 'tapping') this.tap()
    else if (this.state === 'intro') void this.begin()
    else if (this.measured !== null) this.save()

    return true
  }

  /** 鼠标点圆盘也算一次点击。 */
  handlePointer(): boolean {
    if (!this.active || this.state !== 'tapping') return false
    this.tap()
    return true
  }

  private async begin(): Promise<void> {
    if (!this.active) return
    await this.clock.unlock()
    if (!this.active) return

    this.metronome.stop()
    this.plan = this.metronome.start(CALIBRATION.leadIn, CALIBRATION.taps, CALIBRATION.intervalMs)
    this.taps.clear()
    this.offsets = []
    this.measured = null
    this.lastBeat = Number.NaN
    this.state = 'tapping'
    this.host.show(this.tappingMarkup())
    cancelAnimationFrame(this.frame)
    this.frame = requestAnimationFrame(this.loop)
  }

  private tap(): void {
    const ctx = this.clock.context
    const plan = this.plan
    if (!ctx || !plan) return

    const now = ctx.currentTime
    const beat = Math.round((now - plan.firstClickSec) / plan.intervalSec)
    if (beat < 0 || beat >= CALIBRATION.taps) return
    if (this.taps.has(beat)) return

    this.taps.set(beat, now)
    this.paintDots()
  }

  private loop = (): void => {
    if (!this.active || this.state !== 'tapping') return
    const ctx = this.clock.context
    const plan = this.plan
    if (!ctx || !plan) return

    const t0 = plan.firstClickSec - CALIBRATION.leadIn * plan.intervalSec
    const beat = Math.floor((ctx.currentTime - t0) / plan.intervalSec)
    if (beat !== this.lastBeat) {
      this.lastBeat = beat
      this.flash()
      const hint = document.getElementById('cal-hint')
      if (hint) {
        hint.textContent =
          beat < CALIBRATION.leadIn
            ? `准备… ${CALIBRATION.leadIn - beat}`
            : `第 ${Math.min(beat - CALIBRATION.leadIn + 1, CALIBRATION.taps)} / ${CALIBRATION.taps} 拍`
      }
    }

    // 最后一拍过完再等 0.25s 收尾：给"还没点满 8 下"留出余地
    if (ctx.currentTime > plan.lastClickSec + 0.25) {
      this.finish()
      return
    }
    this.frame = requestAnimationFrame(this.loop)
  }

  private finish(): void {
    cancelAnimationFrame(this.frame)
    const plan = this.plan
    this.plan = null
    this.metronome.stop()
    this.state = 'result'

    const offsets = plan
      ? tapOffsetsMs([...this.taps.values()], plan.firstClickSec, plan.intervalSec, CALIBRATION.taps)
      : []
    this.offsets = offsets

    if (this.offsets.length < CALIBRATION.minSamples) {
      this.measured = null
      this.host.show(this.tooFewMarkup())
      return
    }

    this.measured = summarizeOffsetMs(this.offsets)
    this.host.show(this.resultMarkup())
  }

  private save(): void {
    const value = this.measured
    if (value === null) {
      this.close()
      return
    }
    this.options.onSave(value)
    this.close()
  }

  private saveManual(): void {
    const input = document.getElementById('cal-manual-input')
    if (!(input instanceof HTMLInputElement)) return
    const value = sanitizeOffsetMs(Number.parseFloat(input.value), CALIBRATION.limitMs)
    this.options.onSave(value)
    this.close()
  }

  close(): void {
    if (!this.active) return
    cancelAnimationFrame(this.frame)
    this.metronome.stop()
    this.plan = null
    this.active = false
    this.state = 'intro'
    this.host.hide()
    this.options.onClose()
  }

  /* ------------------------------ 视图 ------------------------------ */

  private paintDots(): void {
    const dots = document.querySelectorAll<HTMLElement>('.cal-dots .cal-dot')
    dots.forEach((dot, index) => {
      dot.classList.toggle('is-on', index < this.taps.size)
    })
  }

  private flash(): void {
    const ring = document.getElementById('cal-ring')
    if (!ring) return
    ring.classList.remove('is-beat')
    // 强制重排，让动画能重播
    void ring.offsetWidth
    ring.classList.add('is-beat')
  }

  private introMarkup(): string {
    const current = signed(this.options.getOffset())
    return `
      <div class="cal">
        <p class="kicker">Calibration</p>
        <h2>校准输入延迟</h2>
        <p class="lede">${TAP_HELP}</p>
        <p class="cal-now">当前偏移 <strong>${current}</strong></p>
        <button class="btn primary" type="button" data-action="cal-start">开始校准</button>
        <div class="cal-manual">
          <label for="cal-manual-input">或者手填</label>
          <input id="cal-manual-input" type="number" inputmode="numeric" step="1"
                 min="-${CALIBRATION.limitMs}" max="${CALIBRATION.limitMs}"
                 value="${this.options.getOffset()}" />
          <span class="cal-unit">ms</span>
          <button class="btn ghost" type="button" data-action="cal-manual">保存</button>
        </div>
        <p class="foot-note">正值 = 你整体偏晚（按得比鼓点慢）；负值 = 整体偏早。范围 ±${CALIBRATION.limitMs}ms。</p>
        <button class="btn ghost" type="button" data-action="cal-cancel">取消</button>
      </div>
    `
  }

  private tappingMarkup(): string {
    const dots = Array.from(
      { length: CALIBRATION.taps },
      () => '<span class="cal-dot"></span>',
    ).join('')
    return `
      <div class="cal">
        <p class="kicker">Calibration</p>
        <h2 id="cal-hint">准备…</h2>
        <div class="cal-ring" id="cal-ring" data-cal-pad="1"><span>按这里</span></div>
        <div class="cal-dots">${dots}</div>
        <p class="lede">${TAP_HELP}</p>
        <button class="btn ghost" type="button" data-action="cal-cancel">取消</button>
      </div>
    `
  }

  private resultMarkup(): string {
    const value = this.measured ?? 0
    const spread = offsetSpreadMs(this.offsets)
    const unstable =
      spread > 90
        ? `<p class="cal-warn">这次点击忽快忽慢（极差 ${spread}ms），平均值参考价值不大，建议重测。</p>`
        : ''
    const list = this.offsets
      .map((offset) => `<span class="cal-off ${offset < 0 ? 'is-early' : 'is-late'}">${signed(offset)}</span>`)
      .join('')
    return `
      <div class="cal">
        <p class="kicker">Calibration</p>
        <h2>测得偏移 <strong class="cal-value">${signed(value)}</strong></h2>
        <p class="lede">采到 ${this.offsets.length} 次有效点击，去掉最快和最慢各一次后取平均。保存后每次开局自动应用。</p>
        ${unstable}
        <div class="cal-offsets">${list}</div>
        <div class="cal-actions">
          <button class="btn primary" type="button" data-action="cal-save">保存并应用</button>
          <button class="btn ghost" type="button" data-action="cal-retry">重测</button>
          <button class="btn ghost" type="button" data-action="cal-cancel">取消</button>
        </div>
      </div>
    `
  }

  private tooFewMarkup(): string {
    return `
      <div class="cal">
        <p class="kicker">Calibration</p>
        <h2>有效点击不足</h2>
        <p class="lede">只采到 ${this.offsets.length} 次点击，至少需要 ${CALIBRATION.minSamples} 次。可能是抢在预备拍里按了，或者中途松手了。</p>
        <div class="cal-actions">
          <button class="btn primary" type="button" data-action="cal-retry">再试一次</button>
          <button class="btn ghost" type="button" data-action="cal-cancel">取消</button>
        </div>
      </div>
    `
  }
}

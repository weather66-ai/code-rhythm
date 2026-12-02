import { SPEED, formatRate } from '../config'

/** 三个常用档位，比拖动滑条更快命中"我能跟上"的速度。 */
const PRESETS = [0.5, 0.75, 1] as const

/**
 * 速度滑条的 HTML。开始页和结算页共用同一份结构，
 * 事件由 main.ts 在覆盖层上做事件委托，所以重绘面板不会丢监听。
 */
export function speedControlMarkup(rate: number): string {
  const fill = ((rate - SPEED.min) / (SPEED.max - SPEED.min)) * 100
  const presets = PRESETS.map(
    (value) => `
      <button
        class="speed-preset${value === rate ? ' is-on' : ''}"
        type="button"
        data-speed-preset="${value}"
      >${formatRate(value)}</button>
    `,
  ).join('')

  return `
    <div class="speed">
      <div class="speed-head">
        <span class="speed-label">游戏速度</span>
        <strong class="speed-value" data-speed-value>${formatRate(rate)}</strong>
      </div>
      <input
        class="speed-range"
        type="range"
        min="${SPEED.min}"
        max="${SPEED.max}"
        step="${SPEED.step}"
        value="${rate}"
        style="--fill:${fill}%"
        aria-label="游戏速度"
        data-speed
      />
      <div class="speed-scale">
        <span>${formatRate(SPEED.min)} 慢</span>
        <span>${formatRate((SPEED.min + SPEED.max) / 2)}</span>
        <span>${formatRate(SPEED.max)} 快</span>
      </div>
      <div class="speed-presets">${presets}</div>
    </div>
  `
}

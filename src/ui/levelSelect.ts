import type { Level } from '../chart/chartList'

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function seconds(level: Level): string {
  const value = Math.round(level.durationSec)
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`
}

/**
 * 关卡选择：一张卡一个关卡，点一下就换。
 * 事件由 main.ts 在覆盖层上做委托，重绘面板不会丢监听。
 */
export function levelSelectMarkup(levels: readonly Level[], selectedId: string): string {
  const cards = levels
    .map((level, index) => {
      const chart = level.chart
      const on = chart.id === selectedId
      return `
        <button
          class="level-card${on ? ' is-on' : ''}"
          type="button"
          data-level-id="${escapeHtml(chart.id)}"
          aria-pressed="${on ? 'true' : 'false'}"
        >
          <span class="level-no">${String(index + 1).padStart(2, '0')}</span>
          <span class="level-main">
            <span class="level-title">${escapeHtml(chart.title)}</span>
            <span class="level-blurb">${escapeHtml(chart.blurb)}</span>
            <span class="level-meta">${chart.bpm} BPM · ${level.notes.length} 音符 · ${seconds(level)} · ${escapeHtml(chart.difficulty)}</span>
          </span>
          <span class="level-check" aria-hidden="true">${on ? '▶' : ''}</span>
        </button>
      `
    })
    .join('')

  return `<div class="levels" role="group" aria-label="关卡选择">${cards}</div>`
}

import { formatRate } from '../config'
import type { RunStats } from '../game/stats'

export interface ResultOptions {
  chartTitle: string
  bpm: number
  /** 播放速率，1 = 原速 */
  rate: number
  /** 本局使用的校准偏移 */
  offsetMs: number
}

/** 谱面里的 `<` `>` `&` 会直接进 innerHTML，必须转义。 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function percent(rate: number): string {
  if (!Number.isFinite(rate) || rate <= 0) return '0%'
  const pct = rate * 100
  return pct < 10 ? `${pct.toFixed(1)}%` : `${Math.round(pct)}%`
}

function signed(ms: number): string {
  const rounded = Math.round(ms)
  return rounded > 0 ? `+${rounded} ms` : `${rounded} ms`
}

function offsetHint(stats: RunStats): string {
  if (stats.perfect + stats.good === 0) return '没有命中的音符'
  const shift = stats.avgOffsetMs
  const bias = Math.abs(shift) <= 8 ? '节奏很稳' : shift < 0 ? '整体偏早' : '整体偏晚'
  return `${bias} · 抢拍 ${stats.early} / 拖拍 ${stats.late}`
}

function keyRows(stats: RunStats): string {
  const rows = stats.perKey.filter((key) => key.miss > 0 || key.typo > 0).slice(0, 6)
  if (rows.length === 0) {
    return '<p class="keys-empty">没有漏打，也没有按错。</p>'
  }
  return rows
    .map((key) => {
      const width = Math.min(100, Math.round(key.errorRate * 100))
      return `
        <div class="key-row">
          <span class="key-label${key.shift ? ' is-shift' : ''}">${escapeHtml(key.label)}</span>
          <span class="key-notes">${key.notes}</span>
          <span class="key-miss">${key.miss}</span>
          <span class="key-typo">${key.typo}</span>
          <span class="key-rate"><i style="width:${width}%"></i><b>${percent(key.errorRate)}</b></span>
        </div>
      `
    })
    .join('')
}

/**
 * 结算面板：把统计摊开给人看。
 * 只露出"有错"的键位（最多 6 个），全对的键不占版面。
 *
 * `extraHtml` 用来塞速度滑条——结算页是"再来一次"的入口，
 * 玩家在这里改速度比退回首页更顺手。
 */
export function buildResultMarkup(stats: RunStats, options: ResultOptions, extraHtml = ''): string {
  const accuracy = (stats.accuracy * 100).toFixed(1)
  const speed = ` · 速度 ${formatRate(options.rate)}`
  return `
    <div class="result">
      <p class="kicker">Result · ${escapeHtml(options.chartTitle)} · ${options.bpm} BPM${speed}</p>
      <h2>${accuracy}% 准确率</h2>

      <div class="result-grid">
        <div class="result-card">
          <span class="card-label">最高连击</span>
          <strong>${stats.maxCombo}</strong>
          <em>共 ${stats.notes} 个音符</em>
        </div>
        <div class="result-card">
          <span class="card-label">平均偏差</span>
          <strong class="${Math.abs(stats.avgOffsetMs) <= 20 ? 'is-good' : 'is-warn'}">${signed(stats.avgOffsetMs)}</strong>
          <em>${offsetHint(stats)}</em>
        </div>
        <div class="result-card">
          <span class="card-label">Shift 错误率</span>
          <strong class="${stats.shift.errorRate <= 0.1 ? 'is-good' : 'is-warn'}">${percent(stats.shift.errorRate)}</strong>
          <em>${stats.shift.notes} 个组合 · 错 ${stats.shift.miss + stats.shift.wrongShift} 次</em>
        </div>
      </div>

      <div class="tally">
        <span class="good">完美 ${stats.perfect}</span>
        <span class="good">不错 ${stats.good}</span>
        <span class="bad">失误 ${stats.miss}</span>
        <span class="warn">按错 ${stats.typo}</span>
        <span>稳定度 σ ${stats.offsetStdDevMs}ms</span>
      </div>

      <div class="keys">
        <div class="key-row is-head">
          <span>按键</span><span>音符</span><span>漏</span><span>按错</span><span>错误率</span>
        </div>
        ${keyRows(stats)}
      </div>

      ${extraHtml}

      <div class="result-actions">
        <button class="btn primary" type="button" data-action="restart">再来一次 <kbd>空格</kbd></button>
        <button class="btn ghost" type="button" data-action="levels">选关</button>
        <button class="btn ghost" type="button" data-action="export">导出 JSON</button>
        <button class="btn ghost" type="button" data-action="calibrate">校准</button>
      </div>
      <p class="foot-note">校准偏移 ${signed(options.offsetMs)} · 导出的 JSON 含每个音符的判定、偏差与按键。</p>
    </div>
  `
}

/** 触发浏览器下载。生产环境没有后端，纯前端 Blob 就够了。 */
export function downloadJson(payload: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  // 立刻 revoke 会让部分浏览器拿到空文件，等一拍再释放
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

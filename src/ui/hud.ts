function pick<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id)
  if (!el) throw new Error(`缺少 DOM 节点 #${id}`)
  return el as T
}

/** 顶部计分板与开场倒数。命中/失误文字画在轨道上，不在这里。 */
export class Hud {
  private readonly scoreEl = pick('hud-score')
  private readonly comboEl = pick('hud-combo')
  private readonly accuracyEl = pick('hud-accuracy')
  private readonly progressEl = pick('hud-progress')
  private readonly countdownEl = pick('countdown')

  private lastScore = -1
  private lastCombo = -1
  private lastAccuracy = -1
  private lastProgress = -1
  private lastCountdown: string | null = null

  setScore(value: number): void {
    if (value === this.lastScore) return
    this.lastScore = value
    this.scoreEl.textContent = String(value)
  }

  setCombo(value: number): void {
    if (value === this.lastCombo) return
    this.lastCombo = value
    this.comboEl.textContent = String(value)
    this.comboEl.classList.toggle('is-hot', value >= 10)
  }

  setAccuracy(value: number): void {
    const rounded = Math.round(value * 1000) / 10
    if (rounded === this.lastAccuracy) return
    this.lastAccuracy = rounded
    this.accuracyEl.textContent = `${rounded.toFixed(1)}%`
  }

  setProgress(value: number): void {
    const rounded = Math.round(value * 500) / 500
    if (rounded === this.lastProgress) return
    this.lastProgress = rounded
    this.progressEl.style.transform = `scaleX(${rounded})`
  }

  setCountdown(text: string | null): void {
    if (text === this.lastCountdown) return
    this.lastCountdown = text
    this.countdownEl.textContent = text ?? ''
  }

  reset(): void {
    this.lastScore = -1
    this.lastCombo = -1
    this.lastAccuracy = -1
    this.lastProgress = -1
    this.lastCountdown = null
    this.setScore(0)
    this.setCombo(0)
    this.setAccuracy(1)
    this.setProgress(0)
    this.setCountdown(null)
  }
}

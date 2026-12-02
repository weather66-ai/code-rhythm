import './styles.css'
import { MusicEngine } from './audio/audioEngine'
import { AudioClock } from './audio/audioClock'
import { LEVELS, levelById, levelIndex } from './chart/chartList'
import type { Level } from './chart/chartList'
import { Metronome } from './audio/metronome'
import { SPEED, clampRate, formatRate } from './config'
import { GameSession } from './game/session'
import { loadLevelId, loadOffsetMs, loadRate, saveLevelId, saveOffsetMs, saveRate } from './game/settings'
import { KeyboardStage } from './render/keyboardStage'
import type { Feedback } from './types'
import { CalibrateView } from './ui/calibrate'
import { CodePanel } from './ui/codePanel'
import { Hud } from './ui/hud'
import { levelSelectMarkup } from './ui/levelSelect'
import { buildResultMarkup, downloadJson } from './ui/resultView'
import { speedControlMarkup } from './ui/speedControl'

function pick<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id)
  if (!el) throw new Error(`缺少 DOM 节点 #${id}`)
  return el as T
}

/* ------------------------------ 装配 ------------------------------ */

const clock = new AudioClock()
const drums = new MusicEngine(clock)
const metronome = new Metronome(clock)
const hud = new Hud()

const canvas = pick<HTMLCanvasElement>('track')
const codePanelEl = pick('code-panel')
const overlay = pick('overlay')
const overlayPanel = pick('overlay-panel')
const startBtn = pick<HTMLButtonElement>('btn-start')
const pauseBtn = pick<HTMLButtonElement>('btn-pause')
const muteBtn = pick<HTMLButtonElement>('btn-mute')
const calibrateBtn = pick<HTMLButtonElement>('btn-calibrate')
const levelsBtn = pick<HTMLButtonElement>('btn-levels')
const offsetLabel = pick('hud-offset')
const rateLabel = pick('hud-rate')

const stage = new KeyboardStage(canvas)
const panel = new CodePanel(codePanelEl)

let level: Level = levelById(loadLevelId())
let chart = level.chart
let notes = level.notes
let totalBeats = level.totalBeats
let beatMs = level.beatMs
let firstNoteMs = notes[0]?.timeMs ?? 0
let offsetMs = loadOffsetMs()
let session = createSession()

let muted = false
let starting = false
/** 游戏速度：1 = 原速。默认比原速慢一档。 */
let rate = loadRate()

function createSession(): GameSession {
  const next = new GameSession(notes)
  next.setOffsetMs(offsetMs)
  next.onFeedback = handleFeedback
  next.onFinish = handleFinish
  return next
}

function handleFeedback(feedback: Feedback): void {
  stage.showFeedback(feedback)
  drums.keyTick(feedback.kind === 'perfect')
  if (feedback.kind === 'typo') panel.flashError()
}

function handleFinish(): void {
  hud.setCountdown(null)
  stage.clearFeedback()
  showResult()
  syncButtons()
}

/* ------------------------------ 关卡 ------------------------------ */

/** 换关只换数据：会话、舞台、代码面板、顶栏一起刷新。 */
function applyLevel(next: Level): void {
  level = next
  chart = next.chart
  notes = next.notes
  totalBeats = next.totalBeats
  beatMs = next.beatMs
  firstNoteMs = notes[0]?.timeMs ?? 0

  session = createSession()
  stage.setLevel(chart, notes)
  stage.reset()
  panel.setLevel(chart, notes)
  panel.reset()
  hud.reset()

  pick('brand-title').textContent = chart.title
  pick('brand-sub').textContent = chart.subtitle ?? `${chart.bpm} BPM`
  pick('hud-bpm').textContent = String(chart.bpm)
  canvas.setAttribute('aria-label', `${chart.title} 的下落轨道`)

  panel.sync(0, session.marks)
}

/** 回到选关菜单。结算页进来时会先把这一局的记录收干净。 */
function openLevelMenu(): void {
  if (session.phase === 'playing' || session.phase === 'paused') return
  if (session.phase === 'result') {
    session.toIdle()
    hud.reset()
    panel.reset()
    stage.reset()
  }
  showOverlay(idleMarkup(), true)
  syncButtons()
}

function selectLevel(id: string): void {
  if (session.phase === 'playing' || session.phase === 'paused') return
  const next = levelById(id)
  const sameCard = next.chart.id === chart.id && session.phase === 'idle' && !overlay.hidden
  if (sameCard) return
  if (next.chart.id !== chart.id) {
    saveLevelId(next.chart.id)
    applyLevel(next)
  }
  openLevelMenu()
  syncOffsetLabel()
}

function cycleLevel(delta: number): void {
  const index = levelIndex(chart.id)
  const next = LEVELS[(index + delta + LEVELS.length) % LEVELS.length]
  if (next) selectLevel(next.chart.id)
}

/* ------------------------------ 覆盖层 ------------------------------ */

function showOverlay(html: string, wide = false): void {
  overlayPanel.innerHTML = html
  overlayPanel.classList.toggle('is-wide', wide)
  overlay.hidden = false
  syncSpeedUi()
}

function hideOverlay(): void {
  overlay.hidden = true
  overlayPanel.innerHTML = ''
  overlayPanel.classList.remove('is-wide')
}

function idleMarkup(): string {
  return `
    <div class="hero">
      <p class="kicker">选关 · ${chart.bpm} BPM · ${notes.length} 音符 · ${Math.round((totalBeats * beatMs) / 1000)} 秒</p>
      <h2>跟着鼓点敲代码</h2>
      <p class="lede">音符从顶部落向键帽，落到哪个键就按哪个键；每张卡片落地的那一下，就是谱面里那个音响起的那一下。</p>
      ${levelSelectMarkup(LEVELS, chart.id)}
      ${speedControlMarkup(rate)}
      <button class="btn primary" type="button" data-action="start">开始演奏 <kbd>空格</kbd></button>
      <p class="foot-note">← / → 切换关卡 · 1 / 2 直选 · 觉得太快就把滑条往左拖</p>
    </div>
  `
}

function pausedMarkup(): string {
  return `
    <div class="paused">
      <p class="kicker">Paused · ${chart.title}</p>
      <h2>已暂停</h2>
      <p class="lede">音频时钟和谱面时间一起冻住了，继续后从同一拍接着来。</p>
      <button class="btn primary" type="button" data-action="resume">继续 <kbd>空格</kbd></button>
    </div>
  `
}

function resultMarkup(): string {
  return buildResultMarkup(
    session.stats,
    {
      chartTitle: chart.title,
      bpm: chart.bpm,
      rate,
      offsetMs: session.offset,
    },
    speedControlMarkup(rate),
  )
}

/* ------------------------------ 速度 ------------------------------ */

/** 面板重绘后把滑条、数值、预设档、顶栏全部对齐到当前速率。 */
function syncSpeedUi(): void {
  const fill = ((rate - SPEED.min) / (SPEED.max - SPEED.min)) * 100
  for (const input of overlayPanel.querySelectorAll<HTMLInputElement>('[data-speed]')) {
    if (input.valueAsNumber !== rate) input.value = String(rate)
    input.style.setProperty('--fill', `${fill}%`)
  }
  for (const el of overlayPanel.querySelectorAll<HTMLElement>('[data-speed-value]')) {
    el.textContent = formatRate(rate)
  }
  for (const el of overlayPanel.querySelectorAll<HTMLElement>('[data-speed-preset]')) {
    el.classList.toggle('is-on', Number(el.dataset['speedPreset']) === rate)
  }
  rateLabel.textContent = formatRate(rate)
}

/**
 * 改速会整体缩放时间轴，所以只允许不在对局里改；
 * 音乐排程在开局时按当前速率重建，中途改会让音频和谱面错开。
 */
function setRate(next: number): void {
  if (session.phase === 'playing' || session.phase === 'paused') return
  const value = clampRate(next)
  if (value !== rate) {
    rate = value
    clock.setRate(rate)
    saveRate(rate)
  }
  syncSpeedUi()
}

/* ------------------------------ 校准 ------------------------------ */

let calibrationReturn: 'idle' | 'result' = 'idle'

const calibrate = new CalibrateView(
  clock,
  metronome,
  {
    show: (html) => {
      overlayPanel.innerHTML = html
      overlayPanel.classList.remove('is-wide')
      overlay.hidden = false
    },
    hide: () => hideOverlay(),
  },
  {
    getOffset: () => session.offset,
    onSave: (value) => {
      offsetMs = value
      session.setOffsetMs(offsetMs)
      saveOffsetMs(offsetMs)
      syncOffsetLabel()
      if (session.phase === 'result') showOverlay(resultMarkup(), true)
    },
    onClose: () => {
      if (session.phase === 'result' && calibrationReturn === 'result') {
        showOverlay(resultMarkup(), true)
        return
      }
      if (session.phase === 'idle') showOverlay(idleMarkup(), true)
    },
  },
)

function openCalibration(): void {
  if (session.phase === 'playing' || session.phase === 'paused') return
  calibrationReturn = session.phase === 'result' ? 'result' : 'idle'
  calibrate.open()
  syncButtons()
}

/* ------------------------------ 流程 ------------------------------ */

async function startRun(): Promise<void> {
  if (starting || calibrate.isActive) return
  starting = true
  try {
    await clock.unlock()
    hideOverlay()
    hud.reset()
    panel.reset()
    stage.reset()

    clock.setRate(rate)
    session.start()
    clock.start()
    drums.start(chart, notes, totalBeats)
    syncButtons()
  } finally {
    starting = false
  }
}

function pauseRun(): void {
  if (session.phase !== 'playing') return
  session.pause()
  void clock.suspend()
  stage.clearFeedback()
  hud.setCountdown(null)
  showOverlay(pausedMarkup())
  syncButtons()
}

async function resumeRun(): Promise<void> {
  if (session.phase !== 'paused') return
  const ok = await clock.resume()
  if (!ok) return
  session.resume()
  hideOverlay()
  syncButtons()
}

function showResult(): void {
  showOverlay(resultMarkup(), true)
}

function syncButtons(): void {
  const phase = session.phase
  const locked = phase === 'playing' || phase === 'paused'

  startBtn.textContent = phase === 'result' ? '再来一次' : '开始演奏'
  startBtn.disabled = locked

  pauseBtn.textContent = phase === 'paused' ? '继续' : '暂停'
  pauseBtn.disabled = phase !== 'playing' && phase !== 'paused'

  // 换关和校准都会让时间轴跳变，只有不在对局里时才允许
  levelsBtn.disabled = locked
  calibrateBtn.disabled = locked
}

function syncOffsetLabel(): void {
  const offset = offsetMs
  if (offset === 0) {
    offsetLabel.textContent = '校准偏移 0ms（未校准）'
    return
  }
  offsetLabel.textContent = `校准偏移 ${offset > 0 ? '+' : ''}${offset}ms`
}

/* ------------------------------ 导出 ------------------------------ */

function fileStamp(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
}

function exportRun(): void {
  const payload = {
    schema: 'syntax-sprint/run@1',
    exportedAt: new Date().toISOString(),
    chart: {
      id: chart.id,
      title: chart.title,
      difficulty: chart.difficulty,
      bpm: chart.bpm,
      beatsPerBar: chart.beatsPerBar,
      notes: notes.length,
    },
    settings: {
      rate,
      offsetMs: session.offset,
      offsetAppliedToJudge: true,
    },
    stats: session.stats,
    records: session.records,
  }
  downloadJson(payload, `syntax-sprint-${chart.id}-${fileStamp()}.json`)
}

/* ------------------------------ 主循环 ------------------------------ */

/**
 * 一帧的"歌曲时间"。idle 时给一个预览时刻，让第一批音符停在半空；
 * 其余时候扣掉校准偏移——判定和渲染用同一个值，音符落到底即该按键。
 */
function songTimeMs(): number {
  if (session.phase === 'idle') {
    return firstNoteMs - beatMs * chart.music.leadBeats * 0.5
  }
  return session.toSongTime(clock.getSongTimeMs())
}

function frame(): void {
  window.requestAnimationFrame(frame)

  const nowMs = songTimeMs()
  if (session.phase === 'playing') session.update(nowMs)

  hud.setScore(session.score)
  hud.setCombo(session.combo)
  hud.setAccuracy(session.accuracy)
  hud.setProgress(session.progress)

  panel.sync(session.cursor, session.marks)
  stage.draw(nowMs, session.cursor)
  updateCountdown(nowMs)
}

/** 预备拍倒数：4 → 3 → 2 → 1，只读 AudioClock。 */
function updateCountdown(nowMs: number): void {
  if (session.phase !== 'playing') {
    hud.setCountdown(null)
    return
  }
  const remain = firstNoteMs - nowMs
  if (remain <= 0) {
    hud.setCountdown(null)
    return
  }
  hud.setCountdown(String(Math.max(1, Math.ceil(remain / beatMs / 2))))
}

window.requestAnimationFrame(frame)

/* ------------------------------ 输入 ------------------------------ */

const START_KEYS = new Set(['Space', 'Enter', 'NumpadEnter'])

window.addEventListener('keydown', (event) => {
  if (event.repeat || event.isComposing) return

  // 校准页独占键盘：连空格和 Esc 都不往下传
  if (calibrate.isActive) {
    event.preventDefault()
    calibrate.handleKey(event)
    return
  }

  // 键帽点亮只跟物理按键有关，先于判定执行，按错也有反馈
  stage.press(event.code)

  if (event.code === 'Escape') {
    event.preventDefault()
    if (session.phase === 'paused') void resumeRun()
    else pauseRun()
    return
  }

  // 选关面板：方向键换关，数字键直选，别的键照旧
  if (session.phase === 'idle' && !overlay.hidden) {
    if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
      event.preventDefault()
      cycleLevel(event.code === 'ArrowRight' ? 1 : -1)
      return
    }
    const digit = /^Digit([1-9])$/.exec(event.code)
    const target = digit ? LEVELS[Number(digit[1]) - 1] : undefined
    if (target) {
      event.preventDefault()
      selectLevel(target.chart.id)
      return
    }
  }

  if (session.phase === 'idle' || session.phase === 'result') {
    if (START_KEYS.has(event.code)) {
      event.preventDefault()
      void startRun()
    }
    return
  }

  if (session.phase === 'paused') {
    if (START_KEYS.has(event.code)) {
      event.preventDefault()
      void resumeRun()
    }
    return
  }

  // playing：空格/回车当作暂停，其余按键交给判定引擎
  if (START_KEYS.has(event.code)) {
    event.preventDefault()
    pauseRun()
    return
  }
  if (event.code === 'Tab') return

  event.preventDefault()
  session.press(songTimeMs(), event.code, event.shiftKey)
})

window.addEventListener('keyup', (event) => {
  stage.release(event.code)
})

window.addEventListener('blur', () => {
  stage.reset()
})

/* ------------------------------ 覆盖层交互 ------------------------------ */

overlayPanel.addEventListener('pointerdown', (event) => {
  const pad = (event.target as HTMLElement).closest('[data-cal-pad]')
  if (!pad) return
  if (calibrate.handlePointer()) event.preventDefault()
})

overlayPanel.addEventListener('input', (event) => {
  const input = (event.target as HTMLElement).closest<HTMLInputElement>('[data-speed]')
  if (!input) return
  setRate(input.valueAsNumber)
})

overlayPanel.addEventListener('click', (event) => {
  const card = (event.target as HTMLElement).closest<HTMLElement>('[data-level-id]')
  if (card) {
    const id = card.dataset['levelId']
    if (id) selectLevel(id)
    return
  }

  const preset = (event.target as HTMLElement).closest<HTMLElement>('[data-speed-preset]')
  if (preset) {
    setRate(Number(preset.dataset['speedPreset']))
    return
  }

  const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action]')
  if (!target) return
  const action = target.dataset['action'] ?? ''
  if (calibrate.handleAction(action)) return

  switch (action) {
    case 'start':
    case 'restart':
      void startRun()
      break
    case 'resume':
      void resumeRun()
      break
    case 'levels':
      openLevelMenu()
      break
    case 'export':
      exportRun()
      break
    case 'calibrate':
      openCalibration()
      break
    default:
      break
  }
})

startBtn.addEventListener('click', () => {
  void startRun()
})

pauseBtn.addEventListener('click', () => {
  if (session.phase === 'paused') void resumeRun()
  else pauseRun()
})

levelsBtn.addEventListener('click', () => {
  openLevelMenu()
})

calibrateBtn.addEventListener('click', () => {
  openCalibration()
})

muteBtn.addEventListener('click', () => {
  muted = !muted
  clock.setMuted(muted)
  drums.setMuted(muted)
  muteBtn.textContent = muted ? '声音：关' : '声音：开'
  muteBtn.classList.toggle('is-off', muted)
})

document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseRun()
})

/* ------------------------------ 启动 ------------------------------ */

applyLevel(level)
showOverlay(idleMarkup(), true)
syncButtons()
syncOffsetLabel()
clock.setRate(rate)

/**
 * 仅开发模式暴露的只读句柄，供自动化测试按音符时间戳打点。
 * 生产构建里 import.meta.env.DEV 为 false，整段会被摇掉。
 */
if (import.meta.env.DEV) {
  Object.assign(window, {
    __rhythm: {
      songTime: () => clock.getSongTimeMs(),
      /** 只读快照：换关后会指向新的音符表 */
      get notes() {
        return notes
      },
      levels: () =>
        LEVELS.map((entry) => ({
          id: entry.chart.id,
          title: entry.chart.title,
          bpm: entry.chart.bpm,
          notes: entry.notes.length,
          seconds: entry.durationSec,
          leadBeats: entry.chart.music.leadBeats,
        })),
      selectLevel: (id: string) => selectLevel(id),
      state: () => ({
        phase: session.phase,
        level: chart.id,
        score: session.score,
        combo: session.combo,
        maxCombo: session.maxCombo,
        accuracy: session.accuracy,
        cursor: session.cursor,
        total: session.total,
        counts: { ...session.counts },
        offsetMs: session.offset,
        rate,
      }),
      chart: () => ({
        id: chart.id,
        bpm: chart.bpm,
        leadBeats: chart.music.leadBeats,
        fallAccel: chart.music.fallAccel,
        melody: chart.music.melody.length,
        notes: notes.length,
      }),
      stats: () => session.stats,
      records: () => session.records,
      calibrate: () => calibrate.isActive,
      setRate: (value: number) => setRate(value),
      exportPayload: () => ({
        schema: 'syntax-sprint/run@1',
        chart: { id: chart.id, title: chart.title, bpm: chart.bpm, notes: notes.length },
        settings: { rate, offsetMs: session.offset },
        stats: session.stats,
        records: session.records,
      }),
    },
  })
}

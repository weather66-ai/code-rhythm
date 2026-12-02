import type { ChartFile, DrumKind, Note } from '../types'
import type { AudioClock } from './audioClock'

/** 排程前瞻（秒）。只用于提前创建音频节点，不参与判定。 */
const LOOKAHEAD = 0.2
const TICK_MS = 20

/** 除鼓之外的发声体：旋律、低音、音符点击。 */
type VoiceKind = DrumKind | 'lead' | 'bass' | 'hit'

interface MusicEvent {
  /** AudioContext 时间轴（秒） */
  time: number
  kind: VoiceKind
  gain: number
  midi: number
  /** 仅旋律/低音用，秒 */
  dur: number
}

const VOICE_GAIN: Record<DrumKind, number> = {
  kick: 0.9,
  snare: 0.42,
  hat: 0.16,
}

const LEAD_GAIN = 0.2
const BASS_GAIN = 0.3
const HIT_GAIN = 0.13

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

function createNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 1)
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1
  return buffer
}

/**
 * 整首曲子的发声器：鼓 + 旋律 + 低音 + 每个音符的落点声。
 *
 * 只负责"什么时候响"：所有事件在开局时按谱面一次性算好，
 * 时间基准是 `AudioClock.startTime`，按播放速率缩放，自己不认识歌曲时间。
 * 换关卡只是换事件表，引擎不知道也不关心是哪首曲子。
 */
export class MusicEngine {
  private bus: GainNode | null = null
  private delaySend: DelayNode | null = null
  private noise: AudioBuffer | null = null
  private events: MusicEvent[] = []
  private cursor = 0
  private timer: number | null = null
  private running = false
  private muted = false

  constructor(private readonly clock: AudioClock) {}

  /** 从第 0 拍开始排程整首曲子。调用前必须先 clock.start()。 */
  start(chart: ChartFile, notes: readonly Note[], totalBeats: number): void {
    const ctx = this.clock.context
    const output = this.clock.output
    if (!ctx || !output) throw new Error('音频还没解锁，不能开始排程')

    this.stop()
    this.noise ??= createNoiseBuffer(ctx)
    // 秒/拍按播放速率放大：0.75 倍速时每拍占 1.333 倍真实时间，与 AudioClock 的换算一致
    const secondsPerBeat = 60 / chart.bpm / this.clock.rate
    this.bus = this.openBus(ctx, output)
    this.delaySend = this.openDelay(ctx, this.bus, secondsPerBeat)
    this.events = buildMusicEvents(
      chart,
      notes,
      totalBeats,
      secondsPerBeat,
      this.clock.startTime,
      this.clock.rate,
    )
    this.cursor = 0
    this.running = true
    this.pump()
    this.timer = window.setInterval(() => this.pump(), TICK_MS)
  }

  stop(): void {
    this.clearTimer()
    if (this.delaySend) {
      this.delaySend.disconnect()
      this.delaySend = null
    }
    if (this.bus) {
      this.bus.disconnect()
      this.bus = null
    }
    this.running = false
    this.events = []
    this.cursor = 0
  }

  setMuted(muted: boolean): void {
    this.muted = muted
  }

  /** 击中反馈的轻微点击声（不是鼓点，谱面不依赖它）。 */
  keyTick(strong: boolean): void {
    const ctx = this.clock.context
    const out = this.bus
    if (!ctx || !out || !this.noise || this.muted) return
    const at = ctx.currentTime
    const noise = ctx.createBufferSource()
    noise.buffer = this.noise
    const high = ctx.createBiquadFilter()
    high.type = 'highpass'
    high.frequency.value = strong ? 3200 : 2200
    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, at)
    env.gain.exponentialRampToValueAtTime(strong ? 0.1 : 0.06, at + 0.002)
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.032)
    noise.connect(high)
    high.connect(env)
    env.connect(out)
    noise.start(at)
    noise.stop(at + 0.05)
  }

  private openBus(ctx: AudioContext, output: GainNode): GainNode {
    // 每次重开换一条总线，旧节点整体断开，避免叠音
    const bus = ctx.createGain()
    bus.gain.value = 1
    bus.connect(output)
    return bus
  }

  /** 附点八分延迟，给旋律一点电子的空间感。 */
  private openDelay(ctx: AudioContext, bus: GainNode, secondsPerBeat: number): DelayNode {
    const delay = ctx.createDelay(1)
    delay.delayTime.value = Math.min(0.5, secondsPerBeat * 0.75)
    const feedback = ctx.createGain()
    feedback.gain.value = 0.28
    const wet = ctx.createGain()
    wet.gain.value = 0.3
    const damp = ctx.createBiquadFilter()
    damp.type = 'lowpass'
    damp.frequency.value = 2600

    delay.connect(damp)
    damp.connect(feedback)
    feedback.connect(delay)
    damp.connect(wet)
    wet.connect(bus)
    return delay
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer)
      this.timer = null
    }
  }

  /** 把前瞻窗口内的事件提前排进音频图。 */
  private pump(): void {
    const ctx = this.clock.context
    if (!ctx || !this.running) return
    const horizon = ctx.currentTime + LOOKAHEAD
    while (this.cursor < this.events.length) {
      const event = this.events[this.cursor]
      if (!event || event.time > horizon) break
      this.cursor++
      if (event.time < ctx.currentTime - 0.05) continue
      this.fire(event)
    }
    if (this.cursor >= this.events.length) this.clearTimer()
  }

  private fire(event: MusicEvent): void {
    switch (event.kind) {
      case 'kick':
        this.kick(event.time, event.gain)
        break
      case 'snare':
        this.snare(event.time, event.gain)
        break
      case 'hat':
        this.hat(event.time, event.gain)
        break
      case 'lead':
        this.lead(event.time, event.midi, event.dur, event.gain)
        break
      case 'bass':
        this.bass(event.time, event.midi, event.dur, event.gain)
        break
      case 'hit':
        this.hit(event.time, event.midi, event.gain)
        break
    }
  }

  private kick(at: number, gain: number): void {
    const ctx = this.clock.context
    const out = this.bus
    if (!ctx || !out) return
    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(150, at)
    osc.frequency.exponentialRampToValueAtTime(46, at + 0.085)
    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, at)
    env.gain.exponentialRampToValueAtTime(gain, at + 0.006)
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.34)
    osc.connect(env)
    env.connect(out)
    osc.start(at)
    osc.stop(at + 0.36)
  }

  private snare(at: number, gain: number): void {
    const ctx = this.clock.context
    const out = this.bus
    if (!ctx || !out || !this.noise) return

    const noise = ctx.createBufferSource()
    noise.buffer = this.noise
    const band = ctx.createBiquadFilter()
    band.type = 'bandpass'
    band.frequency.value = 1900
    band.Q.value = 0.9
    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, at)
    env.gain.exponentialRampToValueAtTime(gain, at + 0.004)
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.16)
    noise.connect(band)
    band.connect(env)
    env.connect(out)
    noise.start(at)
    noise.stop(at + 0.2)

    const body = ctx.createOscillator()
    body.type = 'triangle'
    body.frequency.setValueAtTime(205, at)
    body.frequency.exponentialRampToValueAtTime(150, at + 0.09)
    const bodyEnv = ctx.createGain()
    bodyEnv.gain.setValueAtTime(gain * 0.5, at)
    bodyEnv.gain.exponentialRampToValueAtTime(0.0001, at + 0.1)
    body.connect(bodyEnv)
    bodyEnv.connect(out)
    body.start(at)
    body.stop(at + 0.12)
  }

  private hat(at: number, gain: number): void {
    const ctx = this.clock.context
    const out = this.bus
    if (!ctx || !out || !this.noise) return
    const noise = ctx.createBufferSource()
    noise.buffer = this.noise
    const high = ctx.createBiquadFilter()
    high.type = 'highpass'
    high.frequency.value = 7600
    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, at)
    env.gain.exponentialRampToValueAtTime(gain, at + 0.002)
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.05)
    noise.connect(high)
    high.connect(env)
    env.connect(out)
    noise.start(at)
    noise.stop(at + 0.06)
  }

  /** 旋律：两把轻微失谐的锯齿波 + 低通，走一点延迟。 */
  private lead(at: number, midi: number, dur: number, gain: number): void {
    const ctx = this.clock.context
    const out = this.bus
    if (!ctx || !out) return
    const freq = midiToFreq(midi)
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(Math.min(5200, freq * 7), at)
    filter.frequency.exponentialRampToValueAtTime(Math.max(700, freq * 2.4), at + Math.max(0.12, dur))
    filter.Q.value = 1.4

    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, at)
    env.gain.exponentialRampToValueAtTime(gain, at + 0.008)
    env.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.18, dur * 0.95))

    filter.connect(env)
    env.connect(out)
    if (this.delaySend) env.connect(this.delaySend)

    for (const detune of [-7, 7]) {
      const osc = ctx.createOscillator()
      osc.type = 'sawtooth'
      osc.frequency.value = freq
      osc.detune.value = detune
      osc.connect(filter)
      osc.start(at)
      osc.stop(at + Math.max(0.2, dur * 0.95) + 0.02)
    }
  }

  /** 低音：正弦铺底，和底鼓错开听感。 */
  private bass(at: number, midi: number, dur: number, gain: number): void {
    const ctx = this.clock.context
    const out = this.bus
    if (!ctx || !out) return
    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.value = midiToFreq(midi)
    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, at)
    env.gain.exponentialRampToValueAtTime(gain, at + 0.012)
    env.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.1, dur))
    osc.connect(env)
    env.connect(out)
    osc.start(at)
    osc.stop(at + Math.max(0.12, dur) + 0.02)
  }

  /** 每个打字音符的落点声：短促的拨弦，保证"落下的字"就是"响的音"。 */
  private hit(at: number, midi: number, gain: number): void {
    const ctx = this.clock.context
    const out = this.bus
    if (!ctx || !out) return
    const freq = midiToFreq(midi)
    const osc = ctx.createOscillator()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(freq * 2, at)
    osc.frequency.exponentialRampToValueAtTime(freq, at + 0.04)
    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, at)
    env.gain.exponentialRampToValueAtTime(gain, at + 0.003)
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.11)
    osc.connect(env)
    env.connect(out)
    if (this.delaySend) env.connect(this.delaySend)
    osc.start(at)
    osc.stop(at + 0.13)
  }
}

/**
 * 把谱面 + 音符展开成一条按时间排序的事件表。
 *
 * 四路声源：鼓（每小节循环的 pattern）、旋律（谱面写死的音）、
 * 低音（逐小节根音）、音符点击（没有旋律的谱面用它保证落点有声）。
 */
function buildMusicEvents(
  chart: ChartFile,
  notes: readonly Note[],
  totalBeats: number,
  secondsPerBeat: number,
  startAt: number,
  rate: number,
): MusicEvent[] {
  const events: MusicEvent[] = []
  const at = (beat: number): number => startAt + beat * secondsPerBeat

  const bars = Math.ceil(totalBeats / chart.beatsPerBar)
  const voices: DrumKind[] = ['kick', 'snare', 'hat']
  for (let bar = 0; bar < bars; bar++) {
    for (const voice of voices) {
      for (const offset of chart.drums[voice]) {
        const beat = bar * chart.beatsPerBar + offset
        if (beat >= totalBeats) continue
        events.push({ time: at(beat), kind: voice, gain: VOICE_GAIN[voice], midi: 0, dur: 0 })
      }
    }
  }

  for (const note of chart.music.melody) {
    events.push({
      time: at(note.beat),
      kind: 'lead',
      gain: note.gain ?? LEAD_GAIN,
      midi: note.midi,
      dur: note.durBeats * secondsPerBeat,
    })
  }

  const bass = chart.music.bass
  if (bass && bass.notes.length > 0) {
    for (let bar = 0; bar < bars; bar++) {
      const root = bass.notes[bar % bass.notes.length]
      if (root === undefined) continue
      for (let offset = 0; offset < chart.beatsPerBar; offset += bass.stepBeats) {
        const beat = bar * chart.beatsPerBar + offset
        if (beat >= totalBeats) break
        events.push({
          time: at(beat),
          kind: 'bass',
          gain: bass.gain ?? BASS_GAIN,
          midi: root,
          dur: bass.durBeats * secondsPerBeat,
        })
      }
    }
  }

  const scale = chart.music.noteHitScale
  if (chart.music.noteHits && chart.music.melody.length === 0 && scale.length > 0) {
    for (const note of notes) {
      const pitch = scale[note.index % scale.length]
      events.push({
        time: startAt + note.timeMs / 1000 / rate,
        kind: 'hit',
        gain: HIT_GAIN,
        midi: pitch ?? 60,
        dur: 0,
      })
    }
  }

  events.sort((a, b) => a.time - b.time)
  return events
}

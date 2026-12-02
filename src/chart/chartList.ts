import demoRaw from '../../charts/demo.json'
import twinkleRaw from '../../charts/twinkle.json'
import type { ChartFile, Note } from '../types'
import { buildNotes, parseChart, totalBeatsOf } from './loadChart'

/** 一个可选关卡：谱面 + 展开好的音符 + 展示用的派生数据。 */
export interface Level {
  chart: ChartFile
  notes: Note[]
  totalBeats: number
  durationSec: number
  /** 每拍毫秒数，倒数和进度条都用它 */
  beatMs: number
}

function makeLevel(raw: unknown): Level {
  const chart = parseChart(raw)
  const notes = buildNotes(chart)
  const totalBeats = totalBeatsOf(chart)
  const beatMs = 60000 / chart.bpm
  return { chart, notes, totalBeats, beatMs, durationSec: (totalBeats * beatMs) / 1000 }
}

/**
 * 关卡列表。新增一首曲子 = 加一份 charts/*.json + 在这里 import 一次，
 * 引擎、校验脚本、关卡选择页都会自动带上它。
 */
export const LEVELS: Level[] = [makeLevel(demoRaw), makeLevel(twinkleRaw)]

const FALLBACK: Level = (() => {
  const first = LEVELS[0]
  if (!first) throw new Error('至少需要一个关卡')
  return first
})()

export const DEFAULT_LEVEL_ID = FALLBACK.chart.id

/** 未知 id（比如 localStorage 里存的是已经被删掉的关卡）回落到第一关。 */
export function levelById(id: string | null | undefined): Level {
  if (!id) return FALLBACK
  return LEVELS.find((level) => level.chart.id === id) ?? FALLBACK
}

export function levelIndex(id: string): number {
  const index = LEVELS.findIndex((level) => level.chart.id === id)
  return index < 0 ? 0 : index
}

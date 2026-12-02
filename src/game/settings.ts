/**
 * 本地偏好存储。用 localStorage 而不是 cookie：不需要随请求发送，容量也够。
 * 所有读写都做异常保护——隐私模式或禁用存储时不应该让游戏挂掉。
 */

import { SPEED, clampRate } from '../config'
import { sanitizeOffsetMs } from './calibration'

const OFFSET_KEY = 'syntax-sprint:offset-ms'
const RATE_KEY = 'syntax-sprint:rate'
const LEVEL_KEY = 'syntax-sprint:level'
/** 上一版只有"练习 0.75×"开关，读一下以便老用户的速度不被重置。 */
const LEGACY_RATE_KEY = 'syntax-sprint:practice-rate'

function storage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null
    return window.localStorage
  } catch {
    return null
  }
}

export function loadOffsetMs(): number {
  const store = storage()
  if (!store) return 0
  try {
    const raw = store.getItem(OFFSET_KEY)
    if (raw === null) return 0
    const parsed = Number.parseInt(raw, 10)
    return Number.isFinite(parsed) ? sanitizeOffsetMs(parsed) : 0
  } catch {
    return 0
  }
}

export function saveOffsetMs(ms: number): void {
  const store = storage()
  if (!store) return
  try {
    store.setItem(OFFSET_KEY, String(sanitizeOffsetMs(ms)))
  } catch {
    // 存不进去就算了，本局仍然用内存里的值
  }
}

/** 游戏速度，1 = 原速。范围与吸附由配置决定。 */
export function loadRate(): number {
  const store = storage()
  if (!store) return SPEED.default
  try {
    const raw = store.getItem(RATE_KEY) ?? store.getItem(LEGACY_RATE_KEY)
    if (raw === null) return SPEED.default
    const parsed = Number.parseFloat(raw)
    return Number.isFinite(parsed) ? clampRate(parsed) : SPEED.default
  } catch {
    return SPEED.default
  }
}

export function saveRate(rate: number): void {
  const store = storage()
  if (!store) return
  try {
    store.setItem(RATE_KEY, String(clampRate(rate)))
  } catch {
    // 同上
  }
}

/** 上次选的关卡 id。找不到对应关卡时由 chartList 回落到第一关。 */
export function loadLevelId(): string | null {
  const store = storage()
  if (!store) return null
  try {
    return store.getItem(LEVEL_KEY)
  } catch {
    return null
  }
}

export function saveLevelId(id: string): void {
  const store = storage()
  if (!store) return
  try {
    store.setItem(LEVEL_KEY, id)
  } catch {
    // 存不进去只影响下次默认选哪关
  }
}

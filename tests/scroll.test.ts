import { MAX_FALL_ACCEL, noteRisePx, scrollRatio } from '../src/render/scroll'
import { eq, ok, test } from './harness'

test('落在判定线上时高度为 0（落点精确）', () => {
  for (const accel of [0, 0.25, 0.4, MAX_FALL_ACCEL]) {
    eq(scrollRatio(0, 4, accel), 0, `accel=${accel}`)
  }
})

test('正好在一屏之外时高度等于一整屏', () => {
  for (const accel of [0, 0.4]) {
    eq(scrollRatio(4, 4, accel), 1, `accel=${accel}`)
  }
})

test('剩余拍数越多，离判定线越高（单调）', () => {
  let prev = -1
  for (let remaining = 0; remaining <= 4; remaining += 0.1) {
    const value = scrollRatio(remaining, 4, 0.4)
    ok(value > prev, `剩余 ${remaining.toFixed(1)} 拍时应更高`)
    prev = value
  }
})

test('加速度让音符在接近判定线时更快（落点不变）', () => {
  const half = 2
  const linear = scrollRatio(half, 4, 0)
  const accel = scrollRatio(half, 4, 0.4)
  ok(accel < linear, '中途的高度应低于匀速，说明后半程走得更快')
  // 最靠近判定线的那一段，速度（斜率）要大过起步那一段
  const startSlope = scrollRatio(0.1, 4, 0.4) - scrollRatio(0, 4, 0.4)
  const endSlope = scrollRatio(4, 4, 0.4) - scrollRatio(3.9, 4, 0.4)
  ok(endSlope > startSlope * 1.5, '落地前的速度应明显快于起步')
})

test('已经过线的音符给 0，飞得太远的夹在 1.6 屏', () => {
  eq(scrollRatio(-1, 4, 0.4), 0, '过线')
  eq(scrollRatio(100, 4, 0.4), scrollRatio(6.4, 4, 0.4), '超出一屏的音符被夹住')
  ok(scrollRatio(100, 4, 0.4) <= 2, '不会无限放大')
})

test('加速度越界会被夹到合法范围', () => {
  eq(scrollRatio(2, 4, -3), scrollRatio(2, 4, 0), '负值当 0')
  eq(scrollRatio(2, 4, 99), scrollRatio(2, 4, MAX_FALL_ACCEL), '过大夹到上限')
})

test('像素高度 = 整屏高度 × 比例', () => {
  const spec = { leadBeats: 4, travel: 600, fallAccel: 0.4 }
  eq(noteRisePx(0, spec), 0, '落点')
  eq(noteRisePx(4, spec), 600, '顶部')
  eq(noteRisePx(2, spec), 600 * scrollRatio(2, 4, 0.4), '中途')
})

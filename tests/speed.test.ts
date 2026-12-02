import { SPEED, clampRate, formatRate } from '../src/config'
import { eq, test } from './harness'

test('速度：合法值原样返回', () => {
  eq(clampRate(0.75), 0.75, '0.75 是 0.05 的整数倍')
  eq(clampRate(1), 1, '原速保持 1')
  eq(clampRate(0.4), 0.4, '下界保持')
  eq(clampRate(1.2), 1.2, '上界保持')
})

test('速度：越界会被夹到范围内', () => {
  eq(clampRate(0), SPEED.min, '0 太慢，夹到 0.4')
  eq(clampRate(-3), SPEED.min, '负数夹到 0.4')
  eq(clampRate(9), SPEED.max, '9 太快，夹到 1.2')
})

test('速度：非法输入退回默认值', () => {
  eq(clampRate(Number.NaN), SPEED.default, 'NaN 用默认值')
  eq(clampRate(Number.POSITIVE_INFINITY), SPEED.default, 'Infinity 用默认值')
})

test('速度：按 0.05 吸附，不会留下浮点尾巴', () => {
  eq(clampRate(0.63), 0.65, '0.63 吸附到 0.65')
  eq(clampRate(0.62), 0.6, '0.62 吸附到 0.6')
  eq(clampRate(0.75 + 1e-12), 0.75, '浮点误差不会变成 0.76')
})

test('速度：显示文本带 × 且去掉多余的零', () => {
  eq(formatRate(1), '1×', '整数不显示小数')
  eq(formatRate(0.75), '0.75×', '两位小数原样输出')
  eq(formatRate(0.7), '0.7×', '一位小数不补零')
  eq(formatRate(1.2), '1.2×', '大于原速也能显示')
})

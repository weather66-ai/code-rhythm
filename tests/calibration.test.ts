import { offsetSpreadMs, sanitizeOffsetMs, summarizeOffsetMs, tapOffsetsMs } from '../src/game/calibration'
import { eq, ok, test } from './harness'

/** 一拍 0.5 秒，第一个计分拍在 10 秒处。 */
const FIRST = 10
const INTERVAL = 0.5

test('校准：正好落在拍上时偏差为 0', () => {
  const offsets = tapOffsetsMs([FIRST, FIRST + INTERVAL, FIRST + INTERVAL * 2], FIRST, INTERVAL, 8)
  eq(offsets.length, 3, '三次都在计分区间内')
  eq(offsets[0], 0, '第一拍 0')
  eq(offsets[1], 0, '第二拍 0')
  eq(offsets[2], 0, '第三拍 0')
})

test('校准：整体偏晚会被如实测出', () => {
  const taps = [FIRST + 0.04, FIRST + INTERVAL + 0.04, FIRST + INTERVAL * 2 + 0.04]
  const offsets = tapOffsetsMs(taps, FIRST, INTERVAL, 8)
  eq(offsets[0], 40, '晚 40ms')
  eq(offsets[1], 40, '晚 40ms')
  eq(offsets[2], 40, '晚 40ms')
  eq(summarizeOffsetMs(offsets), 40, '汇总也是 40ms')
})

test('校准：点击会吸附到最近的拍，不会越吸越偏', () => {
  // 落在第一拍和第二拍之间的 96% 位置，应该归到第二拍，得到 -20ms
  const offsets = tapOffsetsMs([FIRST + INTERVAL * 0.96], FIRST, INTERVAL, 8)
  eq(offsets.length, 1, '保留一次')
  eq(offsets[0], -20, '吸附到下一拍 → 早 20ms')
})

test('校准：计分区间之外的点击被丢掉', () => {
  // 9.6 秒 = 第一拍前 0.4 秒，吸附到 -1 拍，属于预备拍，不算
  eq(tapOffsetsMs([9.6], FIRST, INTERVAL, 8).length, 0, '预备拍里的点击丢掉')
  // 超过 8 拍之后的点击也不算
  eq(tapOffsetsMs([FIRST + INTERVAL * 9], FIRST, INTERVAL, 8).length, 0, '超范围的点击丢掉')
  // 恰好第 8 拍算数（下标 7）
  eq(tapOffsetsMs([FIRST + INTERVAL * 7], FIRST, INTERVAL, 8).length, 1, '最后一拍算数')
})

test('校准：去掉最快和最慢各一次再平均', () => {
  const offsets = [10, 10, 10, 10, 10, 10, 10, 120]
  eq(summarizeOffsetMs(offsets), 10, '离群值被裁掉')
  eq(summarizeOffsetMs([-40, -30, -20, -10]), -25, '裁剪后取中间两数的平均')
})

test('校准：样本不足 4 个时不裁剪', () => {
  eq(summarizeOffsetMs([0, 100]), 50, '两个样本直接平均')
  eq(summarizeOffsetMs([12]), 12, '单个样本就是它自己')
  eq(summarizeOffsetMs([]), 0, '没有样本返回 0')
})

test('校准：手填偏移会被收进合法范围', () => {
  eq(sanitizeOffsetMs(999), 400, '超过上限被夹住')
  eq(sanitizeOffsetMs(-999), -400, '低于下限被夹住')
  eq(sanitizeOffsetMs(Number.NaN), 0, '非数字当 0')
  eq(sanitizeOffsetMs(Number.POSITIVE_INFINITY), 0, '无穷大当 0')
  eq(sanitizeOffsetMs(12.6), 13, '四舍五入到整毫秒')
  eq(sanitizeOffsetMs(-12.6), -13, '负数同样四舍五入')
})

test('校准：间隔非法时不做除法', () => {
  ok(tapOffsetsMs([FIRST], FIRST, 0, 8).length === 0, '间隔为 0 时返回空')
})

test('校准：极差能看出点击稳不稳', () => {
  eq(offsetSpreadMs([30, 31, 30, 31, 30, 31]), 1, '稳定的 8 次极差只有 1ms')
  eq(offsetSpreadMs([10, 10, 10, 10, 10, 10, 10, 120]), 0, '离群值被裁掉后极差回归 0')
  eq(offsetSpreadMs([0, 10, 20, 200]), 10, '裁剪后只剩 10 和 20')
  eq(offsetSpreadMs([]), 0, '没有样本时极差 0')
})

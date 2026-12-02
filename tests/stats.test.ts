import { computeStats, createRecord } from '../src/game/stats'
import type { NoteOutcome, NoteRecord } from '../src/game/stats'
import { eq, ok, test } from './harness'

/** 造一条记录：result/offset 是判定结论，extra 用来补按错次数等。 */
function rec(
  code: string,
  shift: boolean,
  result: NoteOutcome | null,
  offset: number | null,
  extra: Partial<NoteRecord> = {},
): NoteRecord {
  const base = createRecord({
    index: 0,
    timeMs: 1000,
    char: shift ? '(' : 'a',
    code,
    shift,
    line: 0,
    col: 0,
  })
  return { ...base, result, offsetMs: offset, ...extra }
}

test('统计：空局不会出 NaN', () => {
  const stats = computeStats([], 0)
  eq(stats.notes, 0, '音符数为 0')
  eq(stats.judged, 0, '判定数为 0')
  eq(stats.accuracy, 1, '没打过的局准确率按 100% 处理')
  eq(stats.avgOffsetMs, 0, '平均偏差为 0')
  eq(stats.avgAbsOffsetMs, 0, '平均绝对偏差为 0')
  eq(stats.perKey.length, 0, '没有键位统计')
  eq(stats.shift.errorRate, 0, 'Shift 错误率不会变成 NaN')
})

test('统计：全 Perfect 时准确率 100%、偏差 0、错误率 0', () => {
  const records = [rec('KeyA', false, 'perfect', 0), rec('Semicolon', false, 'perfect', 0)]
  const stats = computeStats(records, 2)
  eq(stats.perfect, 2, '两个完美')
  eq(stats.accuracy, 1, '准确率 100%')
  eq(stats.avgOffsetMs, 0, '偏差 0')
  eq(stats.maxCombo, 2, '最大连击透传')
  eq(stats.perKey.length, 2, '两个键位各一行')
  eq(stats.perKey[0]?.errorRate, 0, '没有错误率')
})

test('统计：准确率按已判定音符算，Good 记半分', () => {
  const records = [
    rec('KeyA', false, 'perfect', 0),
    rec('KeyA', false, 'perfect', 0),
    rec('KeyA', false, 'perfect', 0),
    rec('KeyA', false, 'good', 60),
    rec('KeyA', false, 'miss', 200),
  ]
  const stats = computeStats(records, 3)
  eq(stats.judged, 5, '五个都判定过')
  eq(stats.accuracy, 0.7, '(3 + 0.5) / 5 = 0.7')
  eq(stats.miss, 1, '一个失误')
})

test('统计：平均偏差只统计命中的音符', () => {
  const records = [
    rec('KeyA', false, 'perfect', 10),
    rec('KeyA', false, 'good', 20),
    // Miss 的 offset 是"超时了多久"，不能混进平均值
    rec('KeyA', false, 'miss', 400),
  ]
  const stats = computeStats(records, 2)
  eq(stats.avgOffsetMs, 15, '(10 + 20) / 2')
  eq(stats.avgAbsOffsetMs, 15, '绝对值平均同样是 15')
  eq(stats.early, 0, '没有抢拍')
  eq(stats.late, 2, '两次拖拍')
})

test('统计：抢拍/拖拍与标准差', () => {
  const records = [rec('KeyA', false, 'perfect', -30), rec('KeyA', false, 'perfect', 10)]
  const stats = computeStats(records, 2)
  eq(stats.avgOffsetMs, -10, '平均 -10')
  eq(stats.early, 1, '一次抢拍')
  eq(stats.late, 1, '一次拖拍')
  eq(stats.offsetStdDevMs, 20, '偏差 ±20')
})

test('统计：每键错误率 =（漏 + 按错）/（音符 + 按错）', () => {
  const records = [
    rec('Semicolon', false, 'perfect', 0, { char: ';' }),
    rec('Semicolon', false, 'good', 0, { typos: 2 }),
    rec('Semicolon', false, 'miss', 200),
    rec('Semicolon', false, 'perfect', 0),
  ]
  const stats = computeStats(records, 3)
  const key = stats.perKey[0]
  ok(key !== undefined, '应该有一行键位统计')
  eq(key.label, ';', '标签用音符上的字符')
  eq(key.notes, 4, '四个音符')
  eq(key.hit, 3, '三个命中')
  eq(key.miss, 1, '一个漏')
  eq(key.typo, 2, '两次按错')
  eq(key.errorRate, 0.5, '(1 + 2) / (4 + 2) = 0.5')
  eq(stats.typo, 2, '总按错次数')
})

test('统计：同一个物理键按 Shift 与否分成两行', () => {
  const records = [
    rec('Digit9', false, 'perfect', 0),
    rec('Digit9', false, 'miss', 200),
    rec('Digit9', true, 'perfect', 0),
  ]
  const stats = computeStats(records, 1)
  eq(stats.perKey.length, 2, '9 和 ( 分开统计')

  const plain = stats.perKey.find((key) => !key.shift)
  const shifted = stats.perKey.find((key) => key.shift)
  ok(plain !== undefined && shifted !== undefined, '两行都在')
  eq(plain.notes, 2, '不按 Shift 的两个')
  eq(plain.errorRate, 0.5, '一个漏 → 50%')
  eq(shifted.notes, 1, 'Shift 组合一个')
  eq(shifted.id, 'Digit9+Shift', 'id 里带 Shift 标记')
})

test('统计：Shift 组合错误率把"该按没按"和"漏掉"一起算', () => {
  const records = [
    rec('BracketLeft', true, 'perfect', 0),
    rec('BracketLeft', true, 'good', 0),
    rec('BracketLeft', true, 'miss', 200),
    rec('BracketLeft', true, 'miss', 200, { shiftTypos: 1 }),
    rec('KeyA', false, 'perfect', 0, { shiftTypos: 1 }),
  ]
  const stats = computeStats(records, 2)
  eq(stats.shift.notes, 4, '四个音符需要 Shift')
  eq(stats.shift.hit, 2, '两个命中')
  eq(stats.shift.miss, 2, '两个漏')
  eq(stats.shift.wrongShift, 2, '两次 Shift 状态不对（含多按 Shift）')
  eq(stats.shift.errorRate, 0.667, '(2 + 2) / (4 + 2) = 0.666… 保留三位')
})

test('统计：每键按错误率降序，同率按音符数降序', () => {
  const records = [
    rec('KeyA', false, 'perfect', 0),
    rec('KeyB', false, 'miss', 200),
    rec('KeyC', false, 'miss', 200),
    rec('KeyC', false, 'perfect', 0),
    rec('KeyD', false, 'perfect', 0, { typos: 1 }),
  ]
  const stats = computeStats(records, 2)
  const order = stats.perKey.map((key) => key.id)
  eq(order[0], 'KeyB', '错误率 100% 排最前')
  eq(order[1], 'KeyC', '50% 第二')
  eq(order[2], 'KeyD', '33% 第三')
  eq(order[3], 'KeyA', '0% 排最后')
})

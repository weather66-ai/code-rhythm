import { charToKey, codeLabel, codeToChar, keyHint } from '../src/input/keymap'
import { eq, test } from './harness'

/**
 * 期望映射的独立副本（故意不引用实现里的表）：
 * [event.code, 不按 Shift, 按住 Shift]。
 * 用标准 US 键盘逐行手写，实现里漏一个键或错一个符号都会被抓到。
 */
const LAYOUT: ReadonlyArray<readonly [string, string, string | null]> = [
  ['Backquote', '`', '~'],
  ['Digit1', '1', '!'],
  ['Digit2', '2', '@'],
  ['Digit3', '3', '#'],
  ['Digit4', '4', '$'],
  ['Digit5', '5', '%'],
  ['Digit6', '6', '^'],
  ['Digit7', '7', '&'],
  ['Digit8', '8', '*'],
  ['Digit9', '9', '('],
  ['Digit0', '0', ')'],
  ['Minus', '-', '_'],
  ['Equal', '=', '+'],
  ['KeyQ', 'q', 'Q'],
  ['KeyW', 'w', 'W'],
  ['KeyE', 'e', 'E'],
  ['KeyR', 'r', 'R'],
  ['KeyT', 't', 'T'],
  ['KeyY', 'y', 'Y'],
  ['KeyU', 'u', 'U'],
  ['KeyI', 'i', 'I'],
  ['KeyO', 'o', 'O'],
  ['KeyP', 'p', 'P'],
  ['BracketLeft', '[', '{'],
  ['BracketRight', ']', '}'],
  ['Backslash', '\\', '|'],
  ['KeyA', 'a', 'A'],
  ['KeyS', 's', 'S'],
  ['KeyD', 'd', 'D'],
  ['KeyF', 'f', 'F'],
  ['KeyG', 'g', 'G'],
  ['KeyH', 'h', 'H'],
  ['KeyJ', 'j', 'J'],
  ['KeyK', 'k', 'K'],
  ['KeyL', 'l', 'L'],
  ['Semicolon', ';', ':'],
  ['Quote', "'", '"'],
  ['KeyZ', 'z', 'Z'],
  ['KeyX', 'x', 'X'],
  ['KeyC', 'c', 'C'],
  ['KeyV', 'v', 'V'],
  ['KeyB', 'b', 'B'],
  ['KeyN', 'n', 'N'],
  ['KeyM', 'm', 'M'],
  ['Comma', ',', '<'],
  ['Period', '.', '>'],
  ['Slash', '/', '?'],
]

/** 题面点名的 21 个 Shift 符号，单独列一份，防止只测到"表里有的"。 */
const SHIFT_SYMBOLS = ':<>?|{}_+~"()!@#$%^&*'

function mustKey(char: string): { code: string; shift: boolean } {
  const spec = charToKey(char)
  if (!spec) throw new Error(`字符 ${JSON.stringify(char)} 没有映射到任何按键`)
  return spec
}

test('a-z / 0-9 / 标点：不按 Shift 时逐键正确', () => {
  for (const [code, plain] of LAYOUT) {
    eq(codeToChar(code, false), plain, `${code} 不按 Shift`)
  }
})

test('a-z / 0-9 / 标点：按住 Shift 时逐键正确', () => {
  for (const [code, , shifted] of LAYOUT) {
    eq(codeToChar(code, true), shifted, `${code} 按住 Shift`)
  }
})

test('21 个 Shift 符号齐全', () => {
  eq(SHIFT_SYMBOLS.length, 21, 'Shift 符号清单本身应为 21 个')
  for (const char of SHIFT_SYMBOLS) {
    const spec = mustKey(char)
    eq(spec.shift, true, `${JSON.stringify(char)} 必须按住 Shift`)
    eq(codeToChar(spec.code, true), char, `${JSON.stringify(char)} 反向映射`)
  }
})

test('94 个可打印字符全部可双向映射', () => {
  const chars = new Set<string>()
  for (const [, plain, shifted] of LAYOUT) {
    chars.add(plain)
    if (shifted) chars.add(shifted)
  }
  eq(chars.size, 94, 'US 键盘可打印字符应为 94 个（不含空格）')

  for (const char of chars) {
    const spec = mustKey(char)
    eq(codeToChar(spec.code, spec.shift), char, `${JSON.stringify(char)} 往返`)
  }
})

test('同一字母的大小写对应同一个物理键、不同 shift', () => {
  const lower = mustKey('k')
  const upper = mustKey('K')
  eq(lower.code, 'KeyK', '小写 k 的键位')
  eq(upper.code, 'KeyK', '大写 K 的键位')
  eq(lower.shift, false, '小写 k 不需要 Shift')
  eq(upper.shift, true, '大写 K 需要 Shift')
})

test('空格与非字符键不参与映射', () => {
  eq(charToKey(' '), null, '空格不生成音符')
  eq(codeToChar('Space', false), null, 'Space 不产生字符')
  eq(codeToChar('Space', true), null, 'Shift + Space 不产生字符')

  for (const code of ['Enter', 'Tab', 'Escape', 'Backspace', 'ShiftLeft', 'ControlLeft', 'F1', 'Numpad1', 'ArrowLeft']) {
    eq(codeToChar(code, false), null, `${code} 不应映射出字符`)
  }
})

test('按键提示可读', () => {
  eq(codeLabel('KeyA'), 'A', '字母显示为大写')
  eq(codeLabel('Digit9'), '9', '数字原样显示')
  eq(codeLabel('Semicolon'), ';', '分号原样显示')
  eq(keyHint({ code: 'Digit9', shift: true }), 'Shift + 9', 'Shift + 数字的提示')
  eq(keyHint({ code: 'KeyA', shift: false }), 'A', '普通字母的提示')
})

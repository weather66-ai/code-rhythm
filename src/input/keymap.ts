/**
 * 物理键 → 字符映射（US 布局假设）。
 *
 * 判定只允许使用 `KeyboardEvent.code` + `event.shiftKey`，`event.key` 仅用于显示：
 * 前者绑的是物理键位，不受大小写、输入法、CapsLock 影响。
 */

/** 不按 Shift 时的字符，按键盘物理位置排列。 */
const PLAIN: Record<string, string> = {
  // 数字行
  Backquote: '`',
  Digit1: '1',
  Digit2: '2',
  Digit3: '3',
  Digit4: '4',
  Digit5: '5',
  Digit6: '6',
  Digit7: '7',
  Digit8: '8',
  Digit9: '9',
  Digit0: '0',
  Minus: '-',
  Equal: '=',
  // 上排字母
  KeyQ: 'q',
  KeyW: 'w',
  KeyE: 'e',
  KeyR: 'r',
  KeyT: 't',
  KeyY: 'y',
  KeyU: 'u',
  KeyI: 'i',
  KeyO: 'o',
  KeyP: 'p',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  // 中排字母
  KeyA: 'a',
  KeyS: 's',
  KeyD: 'd',
  KeyF: 'f',
  KeyG: 'g',
  KeyH: 'h',
  KeyJ: 'j',
  KeyK: 'k',
  KeyL: 'l',
  Semicolon: ';',
  Quote: "'",
  // 下排字母
  KeyZ: 'z',
  KeyX: 'x',
  KeyC: 'c',
  KeyV: 'v',
  KeyB: 'b',
  KeyN: 'n',
  KeyM: 'm',
  Comma: ',',
  Period: '.',
  Slash: '/',
}

/** 按住 Shift 时的字符。字母的大写形式在下面统一生成。 */
const SHIFTED: Record<string, string> = {
  Digit1: '!',
  Digit2: '@',
  Digit3: '#',
  Digit4: '$',
  Digit5: '%',
  Digit6: '^',
  Digit7: '&',
  Digit8: '*',
  Digit9: '(',
  Digit0: ')',
  Minus: '_',
  Equal: '+',
  BracketLeft: '{',
  BracketRight: '}',
  Backslash: '|',
  Semicolon: ':',
  Quote: '"',
  Comma: '<',
  Period: '>',
  Slash: '?',
  Backquote: '~',
}

for (const [code, char] of Object.entries(PLAIN)) {
  if (char.length === 1 && char >= 'a' && char <= 'z') SHIFTED[code] = char.toUpperCase()
}

/** 字符 → 按键。同一个字符只对应一个物理键，反向表在模块加载时建好。 */
const CHAR_TO_KEY = new Map<string, KeySpec>()

for (const [code, char] of Object.entries(PLAIN)) {
  CHAR_TO_KEY.set(char, { code, shift: false })
}
for (const [code, char] of Object.entries(SHIFTED)) {
  CHAR_TO_KEY.set(char, { code, shift: true })
}

export interface KeySpec {
  /** KeyboardEvent.code */
  code: string
  shift: boolean
}

/**
 * `event.code` + `event.shiftKey` → 字符。
 * 非字符键（空格、回车、Tab、方向键、单独修饰键、小键盘）返回 null。
 * 空格被刻意排除：谱面不生成空格音符，它也不该参与判定。
 */
export function codeToChar(code: string, shift: boolean): string | null {
  const table = shift ? SHIFTED : PLAIN
  return table[code] ?? null
}

/** 字符 → 按键；无法映射（含空格）返回 null。谱面展开时用它。 */
export function charToKey(char: string): KeySpec | null {
  return CHAR_TO_KEY.get(char) ?? null
}

/** 按键的显示名，例如 KeyA → "A"、Semicolon → ";"。 */
export function codeLabel(code: string): string {
  const plain = PLAIN[code]
  if (plain === undefined) return code
  return plain.length === 1 && plain >= 'a' && plain <= 'z' ? plain.toUpperCase() : plain
}

/** 给玩家看的按键提示，例如 "Shift + 9"。 */
export function keyHint(spec: KeySpec): string {
  const label = codeLabel(spec.code)
  return spec.shift ? `Shift + ${label}` : label
}

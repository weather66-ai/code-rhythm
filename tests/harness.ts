/**
 * 极小测试骨架：不引依赖，不依赖 Node 类型声明。
 *
 * 用例在模块加载时注册，`run()` 统一执行；失败只抛异常，由外层脚本决定退出码。
 */

interface TestCase {
  name: string
  fn: () => void
}

const cases: TestCase[] = []

export function test(name: string, fn: () => void): void {
  cases.push({ name, fn })
}

/** 断言两个值严格相等（用 Object.is，能区分 0 和 -0、NaN 和 NaN）。 */
export function eq<T>(actual: T, expected: T, message: string): void {
  if (!Object.is(actual, expected)) {
    throw new Error(`${message}\n      期望 ${format(expected)}，实际 ${format(actual)}`)
  }
}

/** 断言为真。写成 `asserts` 之后，`ok(x !== undefined)` 能顺带收窄类型。 */
export function ok(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}

function format(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value)
  if (value === null) return 'null'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

/** 执行全部用例。任何失败都会汇总后抛错，让进程以非 0 退出。 */
export function run(): void {
  const failures: string[] = []

  for (const item of cases) {
    try {
      item.fn()
      console.log(`  \u2713 ${item.name}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.log(`  \u2717 ${item.name}`)
      console.log(`      ${message.split('\n').join('\n      ')}`)
      failures.push(item.name)
    }
  }

  console.log('')
  if (failures.length > 0) {
    throw new Error(`${failures.length} / ${cases.length} 个测试失败：${failures.join('、')}`)
  }
  console.log(`全部通过：${cases.length} 个测试`)
}

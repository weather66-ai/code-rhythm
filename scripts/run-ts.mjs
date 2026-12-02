/**
 * 通用 TS 脚本运行器：用 Vite 自带的 esbuild 把入口打成一个 .mjs，再用当前 Node 执行。
 * 这样仓库里可以写 TypeScript 脚本（校验、测试），而不引入 ts-node / tsx 这类依赖。
 *
 * 用法：node scripts/run-ts.mjs <入口.ts>
 */
import { build } from 'esbuild'
import { spawnSync } from 'node:child_process'
import { basename, dirname, resolve } from 'node:path'
import { mkdirSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const entry = process.argv[2]
if (!entry) {
  console.error('用法: node scripts/run-ts.mjs <入口.ts>')
  process.exit(1)
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const entryPath = resolve(root, entry)
const outfile = resolve(root, '.tmp/run', `${basename(entry, '.ts')}.mjs`)

rmSync(dirname(outfile), { recursive: true, force: true })
mkdirSync(dirname(outfile), { recursive: true })

await build({
  entryPoints: [entryPath],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node18',
  logLevel: 'warning',
})

const result = spawnSync(process.execPath, [outfile], { stdio: 'inherit' })
if (result.error) {
  console.error(result.error)
  process.exit(1)
}
process.exit(result.status ?? 1)

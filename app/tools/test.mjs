// VS Code 터미널처럼 드라이브가 소문자(c:)로 열리면 vitest가 두 번 로드되어 모든 시험이 실패한다. 대문자로 맞춰 실행한다.
import { spawnSync } from 'node:child_process'

const cwd = process.cwd().replace(/^[a-z]:/, drive => drive.toUpperCase())
const run = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', ...process.argv.slice(2)], { cwd, stdio: 'inherit' })
process.exit(run.status ?? 1)

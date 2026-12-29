import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { cp } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

const v1 = (name: string) => fileURLToPath(new URL(`../src/${name}.js`, import.meta.url))

// V1 소스를 복사하거나 고치지 않고 모듈로 감싼다. 원본은 루트 src/ 한 곳에만 있다.
function v1Module(): Plugin {
  return {
    name: 'waypoint-v1',
    resolveId: id => (id === 'virtual:v1' ? '\0virtual:v1' : undefined),
    load(id) {
      if (id !== '\0virtual:v1') return
      const [core, view] = ['core', 'view'].map(name => {
        this.addWatchFile(v1(name))
        return readFileSync(v1(name), 'utf8')
      })
      return `${core}
export { jets, jobs, regions, newPilot, launch, tick };
export function mountV1View(element) {
const document = { querySelector: () => element };
${view}
return { resize, scenery, plane, size: () => ({ w, h }) };
}`
    },
  }
}

/** Cesium이 실행 중에 주소로 불러오는 정적 파일을 배포 폴더에 둔다. 개발 서버는 node_modules를 그대로 제공한다. */
function cesiumAssets(): Plugin {
  return {
    name: 'waypoint-cesium',
    apply: 'build',
    // cpSync는 한글이 든 경로에서 Node 22가 비정상 종료하므로 비동기 cp를 쓴다.
    async writeBundle({ dir }) {
      for (const name of ['Assets', 'ThirdParty', 'Workers']) await cp(`node_modules/@cesium/engine/Build/${name}`, `${dir}/cesium/${name}`, { recursive: true })
      await cp('node_modules/@cesium/engine/LICENSE.md', `${dir}/cesium/LICENSE.md`)
    },
  }
}

/** 버전과 소스 내용으로 만든 식별자. 같은 소스는 언제 빌드해도 같은 값이 나온다. */
function buildId() {
  const root = fileURLToPath(new URL('.', import.meta.url)), hash = createHash('sha256')
  const sources = readdirSync(`${root}src`, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => `${f.parentPath}/${f.name}`).sort()
  for (const file of [...sources, `${root}package-lock.json`, `${root}index.html`, v1('core'), v1('view')]) hash.update(readFileSync(file))
  return `${JSON.parse(readFileSync(`${root}package.json`, 'utf8')).version} (${hash.digest('hex').slice(0, 8)})`
}

// V1 서버(node serve.cjs)와 같은 주소를 써서 기존 localStorage 기록을 그대로 찾는다.
const address = { host: '127.0.0.1', port: 4173, strictPort: true }

export default defineConfig({
  plugins: [react(), v1Module(), cesiumAssets()],
  define: { __BUILD__: JSON.stringify(buildId()) },
  // Cesium은 비행 화면을 열 때만 내려받는다.
  build: { chunkSizeWarningLimit: 6000 },
  server: { ...address, fs: { allow: ['..'] } },
  preview: address,
  // 한 편을 통째로 계산하는 시험이 많아 바쁜 PC에서도 끝나게 기본 5초보다 늘린다.
  test: { include: ['test/**/*.test.ts'], setupFiles: ['test/setup.ts'], testTimeout: 30_000 },
  // 비행 계산 Worker도 구역 자료를 나눠 받는다.
  worker: { format: 'es' },
})

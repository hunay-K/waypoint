import { defineConfig } from '@playwright/test'

/** 이미 켜 둔 서버로 시험하려면 BASE_URL을 준다. 없으면 배포 빌드를 새로 만들어 연다. */
const url = process.env.BASE_URL ?? 'http://127.0.0.1:4199'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 6,
  timeout: 150_000,
  reporter: [['list']],
  // 사용자가 플레이하는 4173과 저장소가 섞이지 않게 별도 포트를 쓴다.
  use: { baseURL: url, viewport: { width: 1366, height: 768 }, actionTimeout: 10_000, trace: 'retain-on-failure' },
  // 평소에는 설치된 Edge만 쓴다. 나머지는 출시 검수 때 인수 시험(Q01~Q08)에 쓰고, Firefox와 WebKit은 npx playwright install로 받는다.
  projects: [
    { name: 'edge', use: { channel: 'msedge' } }, { name: 'chrome', use: { channel: 'chrome' } },
    // 가상 시계를 앞당기는 시험은 두 브라우저에서 두 배쯤 걸린다.
    { name: 'firefox', timeout: 300_000, use: { browserName: 'firefox' } }, { name: 'webkit', timeout: 300_000, use: { browserName: 'webkit' } },
    // 성능 측정은 다른 작업과 겹치지 않게 npm run bench로 따로 한다.
    { name: 'bench', testDir: 'bench', fullyParallel: false, use: { channel: 'msedge', viewport: { width: 1920, height: 1080 }, trace: 'off' } },
  ],
  webServer: process.env.BASE_URL ? undefined : { command: 'npx vite build && npx vite preview --port 4199 --bypass-lock', url, reuseExistingServer: false, timeout: 180_000 },
})

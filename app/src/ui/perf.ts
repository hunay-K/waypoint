/** 간격(ms)을 오름차순으로 정렬해 구한다. 하위 1% FPS는 가장 긴 1% 간격의 평균으로 1000을 나눈 값이다. */
export function summarize(intervalsMs: readonly number[]) {
  const s = intervalsMs.toSorted((a, b) => a - b), n = s.length
  if (!n) return { medianMs: null, p95Ms: null, low1Fps: null }
  const worst = s.slice(-Math.max(1, Math.round(n / 100)))
  return { medianMs: (s[(n - 1) >> 1] + s[n >> 1]) / 2, p95Ms: s[Math.ceil(n * 0.95) - 1], low1Fps: 1000 * worst.length / worst.reduce((a, b) => a + b, 0) }
}

import { useEffect, useState } from 'react'
import { balance, money } from '../domain/pilot'
import type { JournalEntry } from '../storage/career'
import type { Screen } from './parts'
import { duration, routeText } from './text'

const DAY = 86_400_000
const LIMIT = 20

export function Logbook({ career, save, onBoard }: Screen & { onBoard(): void }) {
  const [entries, setEntries] = useState<JournalEntry[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [spec, setSpec] = useState('all')
  const [days, setDays] = useState(0)
  useEffect(() => { career.journal(save.pilot.id).then(setEntries, () => setFailed(true)) }, [career, save])

  if (failed) return <article className="sheet"><h1>비행 일지</h1><p>일지를 읽지 못했습니다. 페이지를 새로 고침하세요.</p></article>
  if (!entries) return <article className="sheet"><h1>비행 일지</h1><p>기록을 읽는 중입니다.</p></article>
  if (!entries.length) {
    return <article className="sheet"><h1>비행 일지</h1><p>아직 기록이 없습니다. 첫 의뢰를 마치면 여기에 남습니다.</p><button className="primary" onClick={onBoard}>첫 의뢰 보기</button></article>
  }
  const paid = entries.filter(e => e.receipt)
  const total = (e: JournalEntry) => e.receipt ? e.receipt.baseCR + e.receipt.qualityCR + e.receipt.ownedCR : e.legacy?.feeCR ?? 0
  const shown = entries.filter(e =>
    (spec === 'all' || balance.jobs[e.jobIndex].spec === spec) && (!days || (e.endedMs !== null && e.endedMs > Date.now() - days * DAY)))
  return (
    <article className="sheet wide">
      <h1>비행 일지</h1>
      <p>본편에서 {paid.length}구간을 완료해 {money(paid.reduce((sum, e) => sum + total(e), 0))}을 받았습니다. 자유비행은 기록하지 않습니다.</p>
      <div className="filters">
        <label>기종<select value={spec} onChange={e => setSpec(e.target.value)}><option value="all">전체</option>{balance.aircraft.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label>기간<select value={days} onChange={e => setDays(+e.target.value)}><option value={0}>전체</option><option value={7}>최근 7일</option><option value={30}>최근 30일</option></select></label>
      </div>
      <table>
        <thead><tr><th>날짜</th><th>의뢰</th><th>노선</th><th>기체</th><th>비행 시간</th><th>결과</th><th>지급</th></tr></thead>
        <tbody>
          {shown.slice(0, LIMIT).map(e => (
            <tr key={e.id}>
              <td>{e.endedMs ? new Date(e.endedMs).toLocaleDateString('ko-KR') : '시제품 기록'}</td>
              <td>{balance.jobs[e.jobIndex].name}</td>
              <td>{routeText([e.from, e.to])}</td>
              <td>{balance.aircraft.find(a => a.id === balance.jobs[e.jobIndex].spec)!.name}</td>
              <td>{duration(e.seconds)}</td>
              <td>{e.note ?? (e.receipt?.qualityCR ? '우수 운항' : '완료')}</td>
              <td className="fee">{money(total(e))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!shown.length && <p>조건에 맞는 기록이 없습니다.</p>}
      {shown.length > LIMIT && <p className="hint">최근 {LIMIT}건을 표시합니다.</p>}
    </article>
  )
}

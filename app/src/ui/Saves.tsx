import { useEffect, useState } from 'react'
import { level, money } from '../domain/pilot'
import type { PilotRecord } from '../domain/types'
import { parseSaveFile } from '../storage/saveFile'
import { download, Facts, Modal, type Screen } from './parts'

/** 시제품이 같은 주소에 남긴 기록. 읽기만 하고 고치거나 지우지 않는다. */
export function readPrototype(): string | null {
  try { return localStorage.getItem('waypoint.pilot.v1') } catch { return null }
}

export function prototypeSummary(text: string): string | null {
  try {
    const { version, value } = parseSaveFile(text)
    if (version !== 1) return null
    return `레벨 ${level(value.xp)}, ${value.xp} XP, 평판 ${value.rep}, 잔액 ${money(value.credits)}, 기체 ${value.owned.length}대`
  } catch { return null }
}

export const MIGRATION_NOTE = '이관한 기체는 거점에 두고 연료를 초기 상태로 채웠습니다. 시제품 일지는 참고용으로만 옮겼고 보상을 다시 지급하지 않습니다. 원래 저장은 그대로 남아 있습니다.'

export function Saves({ career, save, busy, run, switchPilot, onClose, onNotice }: Screen & { onClose(): void; onNotice(text: string): void }) {
  const [pilots, setPilots] = useState<PilotRecord[]>([])
  useEffect(() => { career.pilots().then(setPilots, () => {}) }, [career, save])
  const prototype = readPrototype()
  /** 저장 공간이 모자랄 때 브라우저가 이 기록을 지우지 않기로 했는지. 모르면 null이다. */
  const [kept, setKept] = useState<boolean | 'refused' | null>(null)
  useEffect(() => { navigator.storage?.persisted?.().then(setKept, () => {}) }, [])

  const importText = async (text: string) => {
    const done = await switchPilot(() => career.importSave(text))
    if (done) onNotice(done.fromPrototype ? MIGRATION_NOTE : '저장 파일을 새 조종사로 가져왔습니다.')
    onClose()
  }
  return (
    <Modal title="저장 관리" onClose={onClose}>
      <p>기록은 이 브라우저에만 저장됩니다. 브라우저를 바꾸거나 저장소를 지우기 전에 파일로 내보내세요.</p>
      <div className="actions">
        <button disabled={busy} onClick={async () => {
          const text = await run(() => career.exportSave(save.pilot.id))
          if (text) download('waypoint-save.json', text)
        }}>파일로 내보내기</button>
        <label className="button">파일 가져오기
          <input type="file" accept="application/json,.json" disabled={busy} onChange={async e => {
            const file = e.target.files?.[0]
            if (file) await importText(await file.text())
          }} />
        </label>
        {prototype && <button disabled={busy} onClick={() => importText(prototype)}>시제품 기록 가져오기</button>}
      </div>
      <p className="hint">가져온 기록은 새 조종사로 추가합니다. 지금 기록과 합치거나 덮어쓰지 않습니다. 비행 위치는 파일에 담기지 않아, 비행 중이던 구간은 출발지에서 다시 시작합니다. 파일로 열어 플레이한 시제품은 <a href={`${import.meta.env.BASE_URL}v1-export.html`} target="_blank">내보내기 도구</a>로 먼저 저장하세요.</p>
      {kept !== null && <p className="hint" role="status">{kept === true ? '저장 공간이 모자라도 브라우저가 이 기록을 지우지 않습니다.' : kept === 'refused' ? '브라우저가 허용하지 않았습니다. 기록을 파일로 내보내 두세요.' : <>
        저장 공간이 모자라면 브라우저가 이 기록을 지울 수 있습니다. <button onClick={() => navigator.storage.persist().then(ok => setKept(ok || 'refused'), () => setKept('refused'))}>지우지 않게 하기</button></>}</p>}
      <h3>조종사</h3>
      <Facts rows={pilots.map(p => [
        `${new Date(p.createdMs).toLocaleString('ko-KR')} 시작`,
        <span key={p.id}>{money(p.credits)}, {p.xp} XP{p.activeContractId && ', 운항 진행 중'}{' '}
          {p.id === save.pilot.id ? '(현재)' : <button disabled={busy} onClick={async () => { await switchPilot(() => career.activate(p.id)); onClose() }}>선택</button>}
        </span>,
      ])} />
      <div className="actions">
        <button disabled={busy} onClick={async () => { await switchPilot(() => career.createPilot()); onClose() }}>새 조종사로 시작</button>
        <button onClick={onClose}>닫기</button>
      </div>
    </Modal>
  )
}

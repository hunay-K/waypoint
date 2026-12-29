import { useState } from 'react'
import type { Save } from '../domain/types'
import type { Arrival, Career } from '../storage/career'
import { CancelLoss } from './Operation'
import { download, Modal } from './parts'

// 단축 운항과 실지형 비행이 함께 쓰는 저장, 중단, 조종 잠금 창

export function SaveFailed({ career, pilotId, ended, unsaved, onRetry, onContinue }: {
  career: Career; pilotId: string; ended: boolean; unsaved?: Arrival; onRetry(): void; onContinue(): void
}) {
  const [exportFailed, setExportFailed] = useState(false)
  return (
    <Modal title="저장하지 못했습니다" onClose={() => {}}>
      <p>{ended
        ? '비행은 끝났지만 결과를 기록하지 못했습니다. 저장 공간을 확보한 뒤 다시 시도하세요. 창을 닫으면 결과가 사라집니다.'
        : '비행 지점을 기록하지 못해 비행을 멈췄습니다. 저장 공간을 확보한 뒤 다시 시도하세요. 복구 파일로 옮기면 이 구간은 출발지에서 다시 시작합니다.'}</p>
      {exportFailed && <p className="callout" role="alert">복구 파일을 만들지 못했습니다. 창을 닫지 말고 저장 공간을 확보한 뒤 ‘다시 저장’을 누르세요.</p>}
      <div className="actions">
        <button className="primary" onClick={onRetry}>다시 저장</button>
        <button onClick={async () => {
          const text = await career.exportSave(pilotId, unsaved).catch(() => null)
          if (text) download('waypoint-recovery.json', text)
          setExportFailed(!text)
        }}>복구 파일 내보내기</button>
        {!ended && <button onClick={onContinue}>저장하지 않고 계속</button>}
      </div>
    </Modal>
  )
}

export function Cancelling({ save, onClose, onConfirm }: { save: Save; onClose(): void; onConfirm(): void }) {
  return (
    <Modal title="운항을 중단할까요?" onClose={onClose}>
      <CancelLoss save={save} contract={save.contract!} />
      <div className="actions">
        <button onClick={onClose}>취소</button>
        <button className="primary" onClick={onConfirm}>운항 중단</button>
      </div>
    </Modal>
  )
}

export function Lost({ onExit }: { onExit(): void }) {
  return (
    <Modal title="다른 창에서 조종하고 있습니다" onClose={onExit}>
      <p>이 창의 조종을 잠갔습니다. 여기서 진행한 내용은 저장하지 않습니다.</p>
      <div className="actions"><button className="primary" onClick={onExit}>게시판으로</button></div>
    </Modal>
  )
}

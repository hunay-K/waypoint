import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { aircraft } from '../domain/pilot'
import type { AircraftId, Save } from '../domain/types'
import type { Career } from '../storage/career'

export interface Screen {
  career: Career
  save: Save
  busy: boolean
  /** 요청을 실행하고 최신 기록을 다시 읽는다. 거절과 저장 실패는 알림으로 표시하고 undefined를 돌려준다. */
  run<T>(task: () => Promise<T>): Promise<T | undefined>
  /** 조종사를 바꾸는 요청. 성공하면 이 창이 새로 선택된 조종사로 전환한다. */
  switchPilot<T>(task: () => Promise<T>): Promise<T | undefined>
}

export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    // 화면에서 빠지기 전에 닫아야 브라우저가 연 버튼으로 초점을 돌려준다.
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} aria-labelledby="modal-title"
      // 창이 열리기 전부터 누르고 있던 키가 초점을 받은 버튼을 누르지 않게 한다.
      onKeyDown={e => { if (e.repeat && e.target instanceof HTMLButtonElement && (e.key === ' ' || e.key === 'Enter')) e.preventDefault() }}
      // 파일 선택 취소도 cancel로 올라오므로 창 자신의 사건만 받는다.
      onCancel={e => { if (e.target === e.currentTarget) { e.preventDefault(); onClose() } }}
      // Esc를 거듭 누르면 브라우저가 preventDefault를 무시하고 닫는다. 아직 필요한 창이면 다시 연다.
      onClose={e => { if (e.target === ref.current && !ref.current.open) ref.current.showModal() }}>
      <h2 id="modal-title">{title}</h2>
      {children}
    </dialog>
  )
}

/** 되돌릴 수 없는 선택. 취소를 먼저 두어 최초 초점을 받게 한다. */
export function Confirm({ title, action, children, busy, onConfirm, onClose }: {
  title: string; action: string; children: ReactNode; busy: boolean; onConfirm(): void; onClose(): void
}) {
  return (
    <Modal title={title} onClose={onClose}>
      {children}
      <div className="actions">
        <button onClick={onClose}>취소</button>
        <button className="primary" disabled={busy} onClick={onConfirm}>{action}</button>
      </div>
    </Modal>
  )
}

export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="facts">{rows.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
}

/** 1440px 미만에서는 미리보기와 상세를 한 자리에 탭으로 묶는다. 목록은 그대로 남는다. */
export function Split({ list, preview, detail, view = '기체 보기' }: { list: ReactNode; preview: ReactNode; detail: ReactNode; view?: string }) {
  const [pane, setPane] = useState('detail')
  return (
    <div className="split" data-pane={pane}>
      <section className="list">{list}</section>
      <div className="pane-tabs">
        <button aria-pressed={pane === 'detail'} onClick={() => setPane('detail')}>상세</button>
        <button aria-pressed={pane === 'preview'} onClick={() => setPane('preview')}>{view}</button>
      </div>
      <section className="preview">{preview}</section>
      <section className="detail">{detail}</section>
    </div>
  )
}

/** 게임과 같은 장면에서 찍은 사진. 모델을 고치면 npm run pictures로 다시 찍는다. */
export function Apron({ id }: { id: AircraftId }) {
  const { name } = aircraft(id)
  return (
    <figure>
      <img src={`${import.meta.env.BASE_URL}hangar/${id}.webp`} alt={`${name} 외형`} />
      <figcaption>{name}<small>가상의 기체와 합성 비행장입니다. 실제 장소가 아닙니다.</small></figcaption>
    </figure>
  )
}

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  Object.assign(document.createElement('a'), { href: url, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

import { Component, type ReactNode } from 'react'
import type { Career } from '../storage/career'
import { download } from './parts'

/** 화면을 그리다 난 오류로 빈 화면이 남지 않게 한다. 저장된 기록은 건드리지 않는다. */
export class Crash extends Component<{ career: Career; children: ReactNode }, { failed: boolean; exported?: string }> {
  state: { failed: boolean; exported?: string } = { failed: false }
  static getDerivedStateFromError = () => ({ failed: true })
  componentDidCatch(e: unknown) { console.error('화면을 그리지 못했습니다.', e) }
  render() {
    if (!this.state.failed) return this.props.children
    const { career } = this.props
    return (
      <main className="start">
        <article className="sheet">
          <h1>화면에 문제가 생겼습니다</h1>
          <p>저장된 경력은 그대로 있습니다. 비행 중이었다면 마지막 저장 지점에서 이어집니다. 새로 고침해도 같은 문제가 생기면 기록을 파일로 내보내 두세요.</p>
          <div className="actions">
            <button className="primary" autoFocus onClick={() => location.reload()}>새로 고침</button>
            <button onClick={async () => {
              const text = await career.load().then(save => save && career.exportSave(save.pilot.id)).catch(() => null)
              if (text) download('waypoint-save.json', text)
              this.setState({ exported: text ? '기록을 파일로 저장했습니다.' : '기록을 읽지 못했습니다. 새로 고침한 뒤 다시 시도하세요.' })
            }}>기록 파일로 내보내기</button>
          </div>
          <p role="status">{this.state.exported}</p>
        </article>
      </main>
    )
  }
}

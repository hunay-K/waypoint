import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createCareer } from './storage/career'
import { openDb } from './storage/db'
import { App } from './ui/App'
import { announce } from './ui/channel'
import { Crash } from './ui/Crash'
import './ui/styles.css'

document.documentElement.dataset.build = __BUILD__
const root = createRoot(document.getElementById('root')!)

openDb().then(
  db => {
    const career = createCareer(db, announce)
    root.render(<StrictMode><Crash career={career}><App career={career} /></Crash></StrictMode>)
  },
  () => root.render(
    <main className="start">
      <article className="sheet">
        <h1>저장소를 열 수 없습니다</h1>
        <p>브라우저의 사이트 데이터 저장을 허용한 뒤 새로 고침하세요. 시크릿 창에서는 저장이 막힐 수 있습니다.</p>
        <button className="primary" onClick={() => location.reload()}>새로 고침</button>
      </article>
    </main>,
  ),
)

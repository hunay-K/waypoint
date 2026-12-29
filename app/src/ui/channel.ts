// 다른 탭에 기록이 바뀌었음을 알린다. 보낸 탭 자신은 받지 않는다.
const channel = new BroadcastChannel('waypoint')

export const announce = () => channel.postMessage(null)

export function onOtherTab(listener: () => void) {
  channel.addEventListener('message', listener)
  return () => channel.removeEventListener('message', listener)
}

import path from 'node:path'
import { expect, test } from '@playwright/test'

test.use({ channel: 'chromium' })

test('HTML danmaku releases nodes and tracks on seek, replay and reset', async ({
  page,
}) => {
  await page.goto(
    `${process.env.PLAYGROUND_URL || 'http://localhost:5173'}/empty.html`,
  )
  const enginePath = path.resolve('src/core/danmaku/DanmakuEngine/index.tsx')
  const states = await page.evaluate(
    async (url) => {
      const {
        HtmlDanmakuEngine,
      }: typeof import('@root/core/danmaku/DanmakuEngine') = await import(url)
      const pip = await window.documentPictureInPicture.requestWindow()
      const container = document.createElement('div')
      container.style.width = '480px'
      pip.document.body.appendChild(container)
      const media = document.createElement('video')
      media.currentTime = 10
      const engine = new HtmlDanmakuEngine()
      engine.init({ container, media })
      const item = { color: '#fff', text: 'test' }
      await engine.addDanmakus([
        { ...item, type: 'right', time: 1 },
        { ...item, type: 'top', time: 4 },
        { ...item, type: 'bottom', time: 5 },
        { ...item, type: 'right', time: 10 },
      ])
      const items = engine.danmakus.slice()
      const snapshot = () => [
        container.querySelectorAll('.danmaku-item').length,
        engine.runningDanmakus.size,
        engine.observerMap.size,
        Object.values(engine.tunnelManager.tunnelsMap).flat().filter(Boolean)
          .length,
        items.filter((d) => d.initd || d.el || d.outTunnelObserveEl).length,
      ]
      const render = () => media.dispatchEvent(new Event('timeupdate'))
      render()
      const initial = snapshot()
      media.dispatchEvent(new Event('seeking'))
      const seek = snapshot()
      render()
      const replay = snapshot()
      items[3].el!.dispatchEvent(new Event('animationend'))
      const end = snapshot()
      media.dispatchEvent(new Event('seeking'))
      render()
      engine.resetState()
      const reset = snapshot()
      engine.unload()
      pip.close()
      return { initial, seek, replay, end, reset }
    },
    `/@fs/${enginePath.replaceAll('\\', '/')}`,
  )

  const active = [1, 1, 1, 1, 1]
  const empty = [0, 0, 0, 0, 0]
  expect(states).toEqual({
    initial: active,
    seek: empty,
    replay: active,
    end: empty,
    reset: empty,
  })
})

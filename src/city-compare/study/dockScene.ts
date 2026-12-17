export function bindDockScene(suspendCity: () => void, resumeCity: () => void) {
  function element<T extends HTMLElement>(selector: string): T {
    return document.querySelector<T>(selector)!
  }

  const cityStudy = element('.city-study')
  const dockScene = element('#dock-scene')
  const dockContent = element('#dock-content')
  const dockInterface = element<HTMLTemplateElement>('#dock-interface')
  const openDockButton = element<HTMLButtonElement>('#open-dock')
  const closeDockButton = element<HTMLButtonElement>('#close-dock')
  let dockController: AbortController | undefined

  async function open() {
    // 先暂停城市渲染，再挂载独立的码头材质演示。
    suspendCity()
    cityStudy.hidden = true
    dockScene.hidden = false
    dockContent.replaceChildren(dockInterface.content.cloneNode(true))
    dockScene.focus({ preventScroll: true })
    const request = new AbortController()
    dockController = request
    try {
      const { mountDockMaterials } = await import('../../dock-materials/main.js')
      // 动态导入期间可能已经返回城市，取消后跳过材质演示挂载。
      request.signal.throwIfAborted()
      await mountDockMaterials(dockContent, request.signal)
    } catch (error) {
      if (request.signal.aborted) return
      console.error(error)
      element('#ltxt').textContent = '材质场景加载失败，请返回后重试。'
      request.abort()
    }
  }

  function close() {
    // 先通知演示释放资源，再清理容器并恢复城市加载。
    dockController?.abort()
    dockController = undefined
    dockContent.replaceChildren()
    dockScene.hidden = true
    cityStudy.hidden = false
    openDockButton.focus({ preventScroll: true })
    resumeCity()
  }

  openDockButton.addEventListener('click', () => void open())
  closeDockButton.addEventListener('click', close)
  return { open, dispose: () => dockController?.abort() }
}

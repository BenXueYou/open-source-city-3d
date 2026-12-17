function configure(server) {
  server.middlewares.use((request, response, next) => {
    const url = new URL(request.url, 'http://localhost')
    if (!/^\/city-compare\/(east|west)\.glb$/.test(url.pathname) || url.searchParams.get('detailDelay') !== '3000') {
      next()
      return
    }
    const timer = setTimeout(next, 3000)
    response.once('close', () => clearTimeout(timer))
  })
}

export const cityCompareDelay = {
  name: 'city-compare-delay',
  configureServer: configure,
  configurePreviewServer: configure,
}

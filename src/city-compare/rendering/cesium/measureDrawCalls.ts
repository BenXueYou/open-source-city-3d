export function measureDrawCalls(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2')
  if (!gl) return () => 0
  const methods = ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'] as const
  let count = 0
  for (const method of methods) {
    const draw = gl[method].bind(gl) as (...parameters: number[]) => void
    gl[method] = (...parameters: number[]) => {
      count++
      draw(...parameters)
    }
  }
  return () => {
    const calls = count
    count = 0
    return calls
  }
}

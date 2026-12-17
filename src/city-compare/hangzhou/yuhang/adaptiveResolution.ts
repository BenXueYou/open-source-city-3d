export function createAdaptiveResolution() {
  let scale = 1
  let checkAt = 0
  let intervals: number[] = []
  let changes: { ms: number; scale: number; fps: number }[] = []

  return {
    get changes() { return changes },
    reset(now: number) {
      scale = 1
      checkAt = now
      intervals = []
      changes = []
    },
    observe(now: number, interval: number, loadingAt: number) {
      intervals.push(interval)
      if (now - checkAt < 1250) return undefined
      const fps = intervals.length * 1000 / intervals.reduce((sum, value) => sum + value, 0)
      const next = fps < 35 ? Math.max(0.6, scale - 0.1) : fps > 52 ? Math.min(1, scale + 0.1) : scale
      const changed = next !== scale
      if (changed) {
        scale = next
        changes.push({ ms: Math.round(now - loadingAt), scale: next, fps: Math.round(fps) })
      }
      intervals = []
      checkAt = now
      return changed ? next : undefined
    },
  }
}

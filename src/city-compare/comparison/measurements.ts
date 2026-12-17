export interface FrameSample {
  interval: number
  visible: boolean
  calls: number
}

// 对同一组帧间隔汇总平均帧率、分位数和长帧次数，并统计空画面与绘制调用。
export function summarizeFrames(samples: readonly FrameSample[]) {
  const intervals = samples.map(sample =>
    sample.interval).sort((a, b) =>
    a - b)
  const calls = samples.map(sample =>
    sample.calls).sort((a, b) =>
    a - b)
  const elapsed = intervals.reduce((sum, interval) => sum + interval, 0)

  function percentile(values: number[], fraction: number) {
    const value = values[Math.ceil(values.length * fraction) - 1]
    return value === undefined ? null : Math.round(value * 100) / 100
  }
  return {
    frames: samples.length,
    averageFps: elapsed ? Math.round(samples.length * 100000 / elapsed) / 100 : null,
    p95Ms: percentile(intervals, 0.95),
    p99Ms: percentile(intervals, 0.99),
    over100Ms: intervals.filter(interval =>
      interval > 100).length,
    emptyFrames: samples.filter(sample =>
      !sample.visible).length,
    medianDrawCalls: percentile(calls, 0.5),
  }
}

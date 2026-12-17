import type { createComparisonReport } from './comparisonReport'

export function showSummary(evidence: ReturnType<ReturnType<typeof createComparisonReport>['snapshot']> | undefined) {
  const rows = evidence?.segments.map(segment => {
    const row = document.createElement('tr')
    for (const value of [segment.name, segment.p95Ms, segment.p99Ms, segment.over100Ms, segment.emptyFrames]) {
      row.insertCell().textContent = String(value ?? '—')
    }
    return row
  }) ?? []
  document.querySelector('#segments')!.replaceChildren(...rows)
  document.querySelector<HTMLElement>('#summary')!.hidden = !rows.length
}

export function download(data: Blob, filename: string) {
  const url = URL.createObjectURL(data)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

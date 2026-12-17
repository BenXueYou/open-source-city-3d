// 近景统一隐藏底图，避免按街区涂色留下影像碎片。
export function mapOpacity(height: number, modelsVisible: boolean) {
  if (!modelsVisible) return 1
  const fraction = Math.max(0, Math.min(1, (height - 800) / 1000))
  return fraction * fraction * (3 - 2 * fraction)
}

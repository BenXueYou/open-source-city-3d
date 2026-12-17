import type { CityRenderer } from '../rendering/renderer'

export function bindLightingControls(
  controls: {
    dusk: HTMLInputElement
    nightLights: HTMLInputElement
    skyTime: HTMLInputElement
    readout: HTMLOutputElement
    presets: HTMLButtonElement[]
  },
  geographic: () => boolean,
  getRenderer: () => CityRenderer | undefined,
  invalidate: () => void,
) {
  const {
    dusk,
    nightLights,
    skyTime,
    readout,
    presets,
  } = controls
  function apply() {
    const minutes = skyTime.valueAsNumber
    readout.value = [Math.floor(minutes / 60), minutes % 60].map(value =>
      String(value).padStart(2, '0')).join(':')
    skyTime.setAttribute('aria-valuetext', readout.value)
    for (const preset of presets) preset.setAttribute('aria-pressed', String(preset.dataset.minute === skyTime.value))
    if (geographic()) getRenderer()?.dusk(minutes >= 1020 || minutes < 390, minutes)
    else getRenderer()?.dusk(dusk.checked)
  }

  function changed() {
    apply()
    invalidate()
  }
  dusk.addEventListener('change', changed)
  nightLights.addEventListener('change', () => {
    getRenderer()?.nightLights?.(nightLights.checked)
    changed()
  })
  skyTime.addEventListener('input', changed)
  for (const preset of presets) {
    preset.addEventListener('click', () => {
      skyTime.value = preset.dataset.minute!
      changed()
    })
  }
  return { apply }
}

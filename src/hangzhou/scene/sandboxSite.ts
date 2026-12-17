// 展示样板坐标来自杭州模型的局部投影和道路网格采样。
export type SitePoint = readonly [x: number, y: number, z: number]
type Outline = readonly (readonly [x: number, z: number])[]

export const sandboxViews = {
  river: { name: '滨江全景', position: [-14180, 259, -15010], target: [-14800, 40, -15780] },
  landmark: { name: '金球俯瞰', position: [-14400, 520, -15315], target: [-14745, 35, -15850] },
  overview: { name: '城区鸟瞰', position: [-12700, 2550, -13500], target: [-14800, 50, -15800] },
} satisfies Record<string, { name: string; position: SitePoint; target: SitePoint }>
export type SandboxView = keyof typeof sandboxViews | 'district' | 'garden'
export interface SandboxSite {
  title: string
  subtitle: string
  minutes: number
  views: Partial<Record<SandboxView, { name: string; position: SitePoint; target: SitePoint }>>
  landmarks: { id: string; name: string; description: string; anchor: SitePoint; regional?: boolean }[]
  walk: SitePoint[]
}

// 依据当前优化包包围盒与样板范围的交集，优先加载近景占比较大的包。
export const sandboxPriority = {
  buildings: [47, 48, 41, 36, 39, 40, 38, 46, 42, 37, 35],
  roads: [3, 2, 0, 1, 39, 40, 41, 51, 15, 10],
}

export const landmarks = [
  { id: 'conference', name: '杭州国际会议中心', description: '钱江新城的球形建筑，外立面呈金色，常被称为「金球」。', anchor: [-14734, 106, -15754] },
  { id: 'theatre', name: '杭州大剧院', description: '位于钱江新城的钱塘江畔，与杭州国际会议中心隔广场相望。', anchor: [-14562, 74, -15978] },
  { id: 'riverfront', name: '钱塘江滨水步道', description: '沿江观察钱江新城天际线，也可从这里开始滨江漫游。', anchor: [-14745, 20, -15230] },
] satisfies { id: string; name: string; description: string; anchor: SitePoint }[]

export const land: Outline = [
  [-17600, -18200], [-12920, -18200], [-13385, -17350], [-13750, -16700],
  [-14100, -16040], [-14245, -15860], [-14208, -15804], [-14270, -15680],
  [-14312, -15593], [-14423, -15520], [-14442, -15464], [-14503, -15395],
  [-14626, -15250], [-14744, -15120], [-14988, -14810], [-15202, -14450],
  [-15800, -13600], [-17600, -13600],
]

// 独立于机动车道路的示范步道。线上的高程同时用于步道网格和步行约束。
export const waterfrontWalk = [
  [-14855, 1.8, -15075], [-14819, 1.9, -15129], [-14783, 2, -15183],
  [-14747, 2.15, -15237], [-14711, 2.2, -15291], [-14675, 2.25, -15345],
] satisfies SitePoint[]

export const qianjiang = {
  title: '杭州 · 钱江新城', subtitle: '滨江城市沙盘', minutes: 955,
  views: sandboxViews, landmarks, walk: waterfrontWalk,
}

// 海创园局部坐标以 120.0127°E, 30.284°N 为原点，东为 +X，南为 +Z。
export const yuhang = {
  title: '余杭 · 海创园', subtitle: '杭州未来科技城', minutes: 1040,
  views: {
    river: { name: '海创园全景', position: [454, 159, 252], target: [30, 38, 8] },
    landmark: { name: '园区近景', position: [279, 74, 117], target: [78, 30, -55] },
    overview: { name: '文一西路俯瞰', position: [305, 765, 454], target: [85, 0, 70] },
    garden: { name: '园心水庭', position: [-97, 111, 117], target: [47, 9, 18] },
    district: { name: '周边 5 公里', position: [0, 14700, 200], target: [0, 0, 0] },
  },
  landmarks: [
    { id: 'park', name: '浙江海外高层次人才创新园', description: '海创园位于文一西路与高教路交会处西北侧，是杭州未来科技城的创新创业园区。', anchor: [150, 57, -44] },
    { id: 'metro', name: '海创园站', description: '杭州地铁 19 号线海创园站，D 口位于文一西路北侧。', anchor: [197, 6, 152] },
    { id: 'west', name: '海创园 18 幢', description: '位于园区西南侧，南面临近文一西路。', anchor: [-108, 53, 147] },
    { id: 'xixi', name: '阿里西溪 C 区', description: '高教路东侧，园区内有笑脸花园。', anchor: [456, 24, -151], regional: true },
    { id: 'efc', name: '欧美金融城', description: '位于海创园西侧，沿文一西路可达。', anchor: [-1530, 72, 54], regional: true },
    { id: 'campus', name: '杭州师范大学', description: '仓前校区位于海创园以北。', anchor: [-211, 45, -1330], regional: true },
    { id: 'wetland', name: '西溪国家湿地公园', description: '海创园东南方向的城市湿地，河港和池塘在这里交织。', anchor: [3650, 18, 1910], regional: true },
  ],
  walk: [[151, .1, -122], [176, .1, -62], [192, .1, -13], [205, .1, 27], [225, .1, 89], [235, .1, 119]],
} satisfies SandboxSite

export const trafficRoutes: readonly (readonly SitePoint[])[] = [
  [[-15130,8.66,-15893],[-15020,9,-15815],[-14910,9.53,-15733],[-14800,10.12,-15653],[-14700,10.88,-15581],[-14610,10.60,-15515],[-14555,10.13,-15474]],
  [[-14555,10.21,-15482],[-14610,10.57,-15523],[-14700,10.86,-15589],[-14800,10.15,-15661],[-14910,9.55,-15741],[-15020,9.02,-15823],[-15130,8.62,-15901]],
]

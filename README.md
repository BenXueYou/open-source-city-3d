# Hangzhou City 3D

杭州城市三维沙盘示例，包含钱江新城滨江沙盘与余杭海创园沙盘。项目使用 TypeScript、Three.js、Cesium 和 Vite，演示分块模型加载、混合渲染、昼夜环境、图层控制、预设机位、车流和第一人称漫游。

## 快速开始

需要 Node.js 20 或更高版本。先准备与项目版本匹配的资源包，并将其中的 `public/` 目录解压到项目根目录。

```bash
pnpm install --frozen-lockfile
pnpm check:assets
pnpm dev
```

浏览器打开 Vite 输出的地址。生产构建使用 `pnpm build`，本地预览使用 `pnpm preview`。

## 资源

运行资源与源码分开发布，资源包应包含 `public/hangzhou-optimized`、`public/hangzhou-sandbox` 和 `public/water`。`pnpm check:assets` 会检查清单、首批模型、纹理和所有清单中的分块文件。

首个本地资源包名为 `hangzhou-city-3d-assets-v1.0.0.zip`，约 398 MiB（解压后约 487 MiB）。SHA-256：`b2fd411eb32ddf627ce3a29fa55504ce6fde62690c23ceb8c84a65fb1ff15b99`。解压 ZIP 中的 `public/` 目录到项目根目录。该大型文件由本地整理流程生成，未纳入 Git。

## 目录

从 `src/main.ts` 的页面事件进入 `src/hangzhou/createScene.ts`，查看场景加载、相机控制和资源释放。默认的钱江新城使用 `rendering/engines/hybrid.ts`，带 `?district=yuhang` 时按需加载 `yuhang/scene.ts`。

- `src/hangzhou/components` 存放控制面板，`scene` 存放站点配置、机位和漫游控制。
- `src/hangzhou/rendering` 中的 `DirectRenderer.ts` 定义渲染接口。`engines` 存放 Three.js、Cesium 和混合渲染实现，`map` 负责坐标转换和底图显隐，`effects` 负责灯光、水流和场景装饰。
- `src/hangzhou/yuhang` 存放海创园场景、几何和材质。`scenery` 负责景观、车流和路灯，`effects` 负责大气、反射、后期处理和自适应分辨率。
- `src/hangzhou/api` 存放模型资源地址和底图适配，`data` 存放模块直接导入的模型覆盖范围和植被数据。
- `public`：解压后的运行资源目录。
- `tools/hangzhou`：杭州沙盘模型及数据准备工具。

页面支持 `?scene=hangzhou&mode=sandbox` 进入钱江新城，追加 `&district=yuhang` 进入余杭海创园。地图影像是可选的在线服务，未配置密钥时仍可使用本地场景。

## 许可

源码采用 MIT License。第三方库、在线地图服务以及模型和纹理资源遵循各自的许可与使用条款，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

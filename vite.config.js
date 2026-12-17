import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import cesium from "vite-plugin-cesium";
// import { viteStaticCopy } from "vite-plugin-static-copy";

export default defineConfig({
  appType: "mpa",
  plugins: [cesium()],
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
      },
    },
  },
  optimizeDeps: {
    include: ["cesium"],
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
    strictPort: true,
  },
});

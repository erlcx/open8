import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";

/**
 * electron-vite drives three build contexts:
 *  - main:    the Node/Electron main process (`out/main`)
 *  - preload: the two contextBridge scripts (`out/preload`) — one injected into the
 *             hosted product views (`window.openten8`), one into our own shell chrome
 *             renderer (`window.shell`).
 *  - renderer: the thin React shell chrome (titlebar + product switcher + status strip
 *              + settings). The three PRODUCTS are hosted web apps loaded into managed
 *              WebContentsViews — never bundled here.
 */
export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, "src/main/index.ts") }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          product: resolve(__dirname, "src/preload/product.ts"),
          chrome: resolve(__dirname, "src/preload/chrome.ts")
        },
        // Sandboxed preloads must each be a SINGLE file (Electron can't require sibling
        // chunks under sandbox). Inline the shared `contract` module into every entry
        // rather than splitting it out.
        output: { experimentalMinChunkSize: 100_000 }
      }
    }
  },
  renderer: {
    root: resolve(__dirname, "src/renderer"),
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, "src/renderer/index.html") }
      }
    },
    plugins: [react()]
  }
});

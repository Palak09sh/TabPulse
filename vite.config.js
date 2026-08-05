import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'

// Multi-page Chrome MV3 extension build.
//   - popup/ and dashboard/ are HTML entries -> Vite nests them under the
//     source path: dist/src/popup/index.html, dist/src/dashboard/index.html
//     (manifest.json's default_popup must match this real output path)
//   - background is a plain JS entry -> dist/background.js (stable name so
//     manifest.json can reference it without a hash)
//   - manifest.json is copied verbatim into dist/ (icons flow through the
//     public/ dir, which Vite copies to dist/icons/ automatically)
// base: './' so asset paths resolve relative to each page's HTML file (works
// under chrome-extension:// URLs without a server).
export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    viteStaticCopy({
      targets: [{ src: 'manifest.json', dest: '.' }],
    }),
  ],
  build: {
    rollupOptions: {
      input: {
        popup: resolve(import.meta.dirname, 'src/popup/index.html'),
        dashboard: resolve(import.meta.dirname, 'src/dashboard/index.html'),
        background: resolve(import.meta.dirname, 'src/background/index.js'),
      },
      output: {
        entryFileNames: '[name].js',
      },
    },
  },
})

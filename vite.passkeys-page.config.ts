import { defineConfig } from 'vite'
import { resolve } from 'node:path'
import { shippedPackages } from './scripts/shipped-packages.mjs'

export default defineConfig(({ mode }) => ({
  plugins: [shippedPackages(`passkeys-page-${mode}`)],
  build: {
    outDir: `dist/${mode}`,
    emptyOutDir: false,
    lib: {
      entry: resolve(import.meta.dirname, 'src/passkeys/page-main.ts'),
      formats: ['iife'],
      name: 'SesamePasskeysPage',
      fileName: () => 'passkeys-page.js',
    },
  },
}))

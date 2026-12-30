import { defineConfig } from 'vite'
import { resolve } from 'node:path'
import { shippedPackages } from './scripts/shipped-packages.mjs'

export default defineConfig(({ mode }) => ({
  plugins: [shippedPackages(`passkeys-relay-${mode}`)],
  build: {
    outDir: `dist/${mode}`,
    emptyOutDir: false,
    lib: {
      entry: resolve(import.meta.dirname, 'src/passkeys/relay-main.ts'),
      formats: ['iife'],
      name: 'SesamePasskeysRelay',
      fileName: () => 'passkeys-relay.js',
    },
  },
}))

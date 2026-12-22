import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      // The prebuilt, minified engine: about a tenth of the source build's size.
      phaser: fileURLToPath(new URL('./node_modules/phaser/dist/phaser.esm.min.js', import.meta.url)),
    },
  },
  build: {
    // Older iPhones: rewrites newer syntax and CSS (such as light-dark and width ranges).
    target: ['es2020', 'safari14'],
    cssTarget: ['safari14'],
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        entryFileNames: 'app.js',
        chunkFileNames: '[name].js',
        assetFileNames: '[name][extname]',
      },
    },
  },
});

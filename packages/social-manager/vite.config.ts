import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  build: {
    target: 'es2022',
    sourcemap: false,
    lib: {
      entry: {
        index: 'src/index.ts',
        composer: 'src/composer.ts',
        preview: 'src/preview.ts',
        client: 'src/client.ts',
        logic: 'src/logic.ts',
      },
      formats: ['es'],
      cssFileName: 'social-manager',
    },
    rollupOptions: {
      external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'pdfjs-dist'],
      output: { chunkFileNames: 'chunks/[name]-[hash].js' },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['test/setup.ts'],
    restoreMocks: true,
    // A test may read a style sheet as text, to see what it hides.
    css: { include: /\.css\?raw$/ },
  },
});

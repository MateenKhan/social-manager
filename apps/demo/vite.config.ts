import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The port is given on the command line: pnpm demo --port 5300 --strictPort
export default defineConfig({
  plugins: [react()],
  base: './',
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
  build: { target: 'es2022' },
});

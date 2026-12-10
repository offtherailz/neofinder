import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The site is published on GitHub Pages under /neofinder/.
export default defineConfig({
  base: '/neofinder/',
  plugins: [react()],
  build: {
    outDir: 'build',
  },
  server: {
    port: 3000,
  },
  test: {
    environment: 'jsdom',
    globals: true,
  },
});

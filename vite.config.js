import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Identifies this build. The running app compares it with build/version.json
// to tell people a new version has been published.
const gitHash = (() => {
  try {
    return execSync('git rev-parse --short HEAD').toString().trim();
  } catch {
    return 'nogit';
  }
})();
const APP_VERSION = `${gitHash}-${Date.now().toString(36)}`;

const writeVersionFile = () => ({
  name: 'write-version-file',
  apply: 'build',
  writeBundle(options) {
    const outDir = options.dir || resolve('build');
    writeFileSync(
      resolve(outDir, 'version.json'),
      JSON.stringify({ version: APP_VERSION, builtAt: new Date().toISOString() }) + '\n'
    );
  },
});

// The site is published on GitHub Pages under /neofinder/.
export default defineConfig({
  base: '/neofinder/',
  plugins: [react(), writeVersionFile()],
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(APP_VERSION),
  },
  build: {
    outDir: 'build',
  },
  server: {
    port: 3000,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.js'],
    testTimeout: 30000,
  },
});

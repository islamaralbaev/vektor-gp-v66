import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `npm run build:single` produces one self-contained index.html (easy to share/host).
export default defineConfig(({ mode }) => ({
  plugins: mode === 'single' ? [react(), viteSingleFile()] : [react()],
  base: './',
  // VITE_TEST_HOOKS=1 (performance checks): React's profiling build, so the spike log sees React commits
  resolve: process.env.VITE_TEST_HOOKS ? { alias: { 'react-dom/client': 'react-dom/profiling' } } : undefined,
  build: {
    outDir: mode === 'single' ? 'dist-single' : 'dist',
    chunkSizeWarningLimit: 2000,
  },
  // VGP_FROZEN=1: a dev server for long checks that never reloads the page while sources change
  server: process.env.VGP_FROZEN ? { hmr: false, watch: null } : undefined,
}));

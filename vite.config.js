import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Servi par Apache à la racine de sara.education (et alias fr./en.).
// base: '/' → assets non préfixés.
export default defineConfig({
  plugins: [react()],
  base: '/',
  build: {
    outDir: 'build',
    emptyOutDir: true,
  },
  server: {
    port: 5180, // dev local si besoin
  },
});

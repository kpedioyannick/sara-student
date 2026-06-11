import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Composant mindmap PARTAGÉ (source unique) avec sara-video : le même
// MindMapCards rend la carte mentale dans les vidéos ET ici dans le front.
// On l'importe directement depuis le repo sara-video (pas de copie).
const SHARED_MINDMAP = '/var/www/saralearn-video/src/remotion/MindMapCards.jsx';

// Servi par Apache à la racine de sara.education (et alias fr./en.).
// base: '/' → assets non préfixés.
export default defineConfig({
  plugins: [react()],
  base: '/',
  resolve: {
    alias: {
      '@shared/MindMapCards': SHARED_MINDMAP,
    },
  },
  build: {
    outDir: 'build',
    emptyOutDir: true,
  },
  server: {
    port: 5180, // dev local si besoin
    // Autorise Vite (dev) à servir le fichier partagé hors de la racine projet.
    fs: { allow: ['/var/www/sara-student', '/var/www/saralearn-video'] },
  },
});

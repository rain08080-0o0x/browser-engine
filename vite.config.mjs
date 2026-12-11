import { defineConfig } from 'vite';

// Relative asset URLs work on GitHub Pages and in the offline player.
export default defineConfig({ base: './', worker: { format: 'es', rolldownOptions: { output: { codeSplitting: false } } } });

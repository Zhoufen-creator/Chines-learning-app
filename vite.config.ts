import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: '/Chines-learning-app/',
  plugins: [react(), tailwindcss()],
});

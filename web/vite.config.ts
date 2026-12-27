import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react(), tailwindcss()],
  // The browser can only load the dashboard and its packages, never the database, keys or notes.
  server: { fs: { allow: ['.', '../node_modules'] } },
});

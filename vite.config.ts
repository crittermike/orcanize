import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      // Trailing slashes so plans like `api-2` still reach the app.
      '^/api/': 'http://localhost:8787',
      '^/ws/': { target: 'ws://localhost:8787', ws: true },
    },
  },
});

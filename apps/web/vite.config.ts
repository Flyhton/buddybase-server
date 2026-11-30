import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/dashboard/',
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:3001', changeOrigin: true },
      '/ws': { target: 'http://localhost:3001', ws: true },
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 5173,
    allowedHosts: ['buddy-base.de', 'www.buddy-base.de'],
  },
});

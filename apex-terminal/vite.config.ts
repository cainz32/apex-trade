import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  // Duas telas: o Apex do PC (index.html) e o Apex Móvel (mobile.html, servido pelo porteiro do celular).
  build: { rollupOptions: { input: { main: 'index.html', mobile: 'mobile.html' } } },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
});

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'apps/whiteboard',
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    allowedHosts: true,
    proxy: { '/collaboration': { target: 'ws://127.0.0.1:1234', ws: true, rewrite: (path) => path.replace('/collaboration', '') } },
  },
  build: {
    outDir: '../../dist/whiteboard',
    emptyOutDir: true,
    rollupOptions: { output: { manualChunks(id) {
      if (id.includes('/node_modules/konva/') || id.includes('/node_modules/react-konva/')) return 'canvas-vendor';
      if (id.includes('/node_modules/yjs/') || id.includes('/node_modules/y-websocket/') || id.includes('/node_modules/y-indexeddb/') || id.includes('/node_modules/y-protocols/')) return 'collaboration-vendor';
      if (id.includes('/node_modules/react/') || id.includes('/node_modules/react-dom/') || id.includes('/node_modules/scheduler/')) return 'react-vendor';
    } } },
  },
});

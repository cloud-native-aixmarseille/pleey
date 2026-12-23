import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  const cacheDir = process.env.VITE_CACHE_DIR;
  const proxyTarget = process.env.VITE_DEV_PROXY_TARGET || 'http://localhost:3000';
  const realtimeTarget = process.env.VITE_DEV_REALTIME_PROXY_TARGET || 'http://localhost:3001';

  return {
    cacheDir,
    plugins: [
      react({
        babel: {
          parserOpts: {
            plugins: ['decorators-legacy'],
          },
        },
      }),
    ],
    resolve: {
      alias: {
        src: fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      port: 5173,
      host: true,
      allowedHosts: ['frontend-web', 'gateway', 'pleey.localhost'],
      proxy: {
        '/api': {
          target: proxyTarget,
          changeOrigin: true,
        },
        '/graphql': {
          target: proxyTarget,
          changeOrigin: true,
        },
        '/realtime': {
          target: realtimeTarget,
          ws: true,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/realtime/, ''),
        },
      },
    },
    preview: {
      port: 80,
      host: true,
    },
  };
});

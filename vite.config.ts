import { defineConfig } from 'vite'
export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        // React changes rarely, so returning visitors keep it cached across releases.
        manualChunks: (id) => (/node_modules\/(react|react-dom|scheduler)\//.test(id) ? 'react' : undefined),
      },
    },
  },
  server: {
    proxy: {
      '/api': {
        target: process.env.MIALE_GATEWAY || 'http://127.0.0.1:18081',
        changeOrigin: false,
      },
    },
  },
})

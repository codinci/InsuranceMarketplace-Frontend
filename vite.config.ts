import { defineConfig } from 'vite'
export default defineConfig({
  server: {
    proxy: {
      '/api': {
        target: process.env.MIALE_GATEWAY || 'http://127.0.0.1:18081',
        changeOrigin: false,
      },
    },
  },
})

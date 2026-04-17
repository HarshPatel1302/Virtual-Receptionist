import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      'three/addons': path.resolve(__dirname, 'node_modules/three/examples/jsm')
    }
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true
      },
      '/tools': {
        target: 'http://localhost:3000',
        changeOrigin: true
      },
      '/tool-execute': {
        target: 'http://localhost:3000',
        changeOrigin: true
      },
      '/chat': {
        target: 'http://localhost:3000',
        changeOrigin: true
      },
      '/session': {
        target: 'http://localhost:3000',
        changeOrigin: true
      }
    }
  }
})

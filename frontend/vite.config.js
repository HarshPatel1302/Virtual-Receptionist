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
      '/auth-api': {
        target: 'https://societybackend.cubeone.in',
        changeOrigin: true,
        secure: false
      },
      '/visitor-api': {
        target: 'https://stggateapi.cubeone.in',
        changeOrigin: true,
        secure: false
      },
      '/api/v1': {
        target: 'https://meetservice.cubeone.in',
        changeOrigin: true,
        secure: false
      },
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

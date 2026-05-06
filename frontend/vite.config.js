import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

function backendProxyErrorJson() {
  return (proxy) => {
    proxy.on('error', (err, _req, res) => {
      if (!res || res.writableEnded || res.headersSent) return
      const msg =
        err?.code === 'ECONNREFUSED'
          ? 'Dev proxy: backend not running on port 3000. From repo root run: npm start'
          : `Dev proxy error: ${err?.message || 'unknown'}`
      res.writeHead(502, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ success: false, message: msg, status_code: 502 }))
    })
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      'three/addons': path.resolve(__dirname, 'node_modules/three/examples/jsm'),
      // Examples/tests use bare "talkinghead" in import maps; vendor lives under src/.
      talkinghead: path.resolve(__dirname, 'src/talkinghead/talkinghead.mjs'),
    }
  },
  server: {
    proxy: {
      // Forward through local server.js so paths match serverApp proxy
      // (/auth-api/* -> societybackend.../api/*, same for visitor-api).
      '/auth-api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        configure: backendProxyErrorJson(),
      },
      '/visitor-api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        configure: backendProxyErrorJson(),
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

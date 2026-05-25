import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const BACKEND = 'http://localhost:5000'
const proxyOptions = {
  target: BACKEND,
  changeOrigin: true,
  secure: false,
  // Forward cookies so Flask session-based auth works in dev
  configure: (proxy) => {
    proxy.on('proxyReq', (proxyReq, req) => {
      if (req.headers.cookie) {
        proxyReq.setHeader('cookie', req.headers.cookie)
      }
    })
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/validate':      proxyOptions,
      '/resend-otp':    proxyOptions,
      '/delete-upload': proxyOptions,
      '/download':      proxyOptions,
      '/stream':        proxyOptions,
      '/view':          proxyOptions,
      '/qr':            proxyOptions,
      '/set-view':      proxyOptions,
      '/set_language':  proxyOptions,
      '/api':           proxyOptions,
      '/pin':           proxyOptions,
      '/admin':         proxyOptions,
    },
  },
  envDir: '../',
})

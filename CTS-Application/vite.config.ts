import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] })
  ],
  server: {
    port: 5173,
    // Forwards /api to the Spring backend so every request the app makes is
    // same-origin. That matters beyond convenience: in production the built
    // app is served BY Spring from :8080, so with the proxy here the dev and
    // prod code paths are identical and api/client.ts needs no environment
    // switch. It also means CORS is never load-bearing.
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
      // Convenience only — lets you poke at the H2 console on the same port.
      '/h2-console': {
        target: 'http://localhost:8080',
        changeOrigin: true,
      },
    },
  },
})

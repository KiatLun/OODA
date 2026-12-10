/* npm run dev        the page, with /api passed on to the NestJS backend (BACKEND_URL, default http://localhost:8080)
   npm run dev:mock   the page, with /api answered by the mock API over the sample (MOCK_DELAY=ms, MOCK_FAIL=db|forbidden,
                      MOCK_AUTH=<token>)
   Either way the page and the API share one origin, so the browser needs no CORS, as it will when nginx or NestJS
   serves both. */
import { defineConfig, loadEnv, type Plugin, type ProxyOptions } from 'vite'
import react from '@vitejs/plugin-react'
import type { ServerResponse } from 'node:http'
import { mockApi } from './mock-api/vite-plugin.ts'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const mock = mode === 'mock'
  const backend = env.BACKEND_URL || 'http://localhost:8080'
  // NestJS's error body for what the proxy itself has to say, so the page can tell the analyst the backend is down
  const fail = (res: ServerResponse, status: number, error: string, message: string) => {
    if (res.headersSent || res.writableEnded) return
    const s = JSON.stringify({ statusCode: status, message, error })
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(s),
    })
    res.end(s)
  }
  const api: ProxyOptions = {
    target: backend,
    changeOrigin: true,
    proxyTimeout: 60000,
    configure: (proxy) => {
      proxy.on('error', (err: NodeJS.ErrnoException, _req, res) => {
        if (!res || !('writeHead' in res)) return
        if (err.code === 'ECONNRESET' && /timeout/i.test(err.message))
          fail(
            res as ServerResponse,
            504,
            'Gateway Timeout',
            `The backend at ${backend} did not answer within 60 s`
          )
        else
          fail(
            res as ServerResponse,
            502,
            'Bad Gateway',
            `The backend is not reachable at ${backend} (${err.code || err.message})`
          )
      })
    },
  }
  // say where /api goes when the server starts: another program on the backend's port (Grafana also uses 3000) answers
  // the page with its own 401s and 404s, which is easier to see coming
  const say = (server: {
    httpServer: { once(e: 'listening', f: () => void): unknown } | null
    config: { logger: { info(m: string): void } }
  }) => {
    server.httpServer?.once('listening', () =>
      server.config.logger.info(`  /api: passed on to ${backend} (BACKEND_URL)`)
    )
  }
  const target: Plugin = {
    name: 'oa4-api-target',
    configureServer: (server) => {
      if (!mock) say(server)
    },
    configurePreviewServer: say,
  }
  return {
    // relative asset paths: the built page works wherever it is served from (/, /viz/, behind nginx…), and config.js
    // next to index.html is the one file a deployment replaces
    base: './',
    plugins: [
      react(),
      target,
      mock &&
        mockApi({
          delay: +(env.MOCK_DELAY || 0),
          fail: env.MOCK_FAIL || undefined,
          auth: env.MOCK_AUTH || undefined,
        }),
    ],
    server: {
      host: '127.0.0.1',
      port: +(env.PORT || 5173),
      proxy: mock ? undefined : { '/api': api },
    },
    preview: { host: '127.0.0.1', port: 4173, proxy: { '/api': api } },
    build: { chunkSizeWarningLimit: 1200 },
  }
})

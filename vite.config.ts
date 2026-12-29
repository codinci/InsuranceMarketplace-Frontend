import { createServer, type Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/**
 * Draws the sign-in page into index.html with its styles, so a phone shows it as soon as the document arrives and not
 * after the code has been fetched and run. The app then takes the same page over (see `start` in main.tsx).
 */
function signInFirst(): Plugin {
  let styles = ''
  return {
    name: 'sign-in-first',
    apply: 'build',
    generateBundle: {
      // Before Vite links the styles to the page, and to every page that is opened later.
      order: 'pre',
      handler(_options, bundle) {
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== 'chunk' || !chunk.isEntry) continue
          for (const file of chunk.viteMetadata?.importedCss ?? []) {
            const sheet = bundle[file]
            if (sheet?.type !== 'asset') continue
            styles += String(sheet.source).trim()
            delete bundle[file]
          }
          chunk.viteMetadata?.importedCss.clear()
        }
        if (!styles) this.error('The sign-in styles were not found.')
      },
    },
    transformIndexHtml: {
      order: 'post',
      async handler(html) {
        const server = await createServer({
          configFile: false,
          logLevel: 'error',
          appType: 'custom',
          server: { middlewareMode: true, hmr: false, ws: false, watch: null },
          optimizeDeps: { noDiscovery: true },
          ssr: { noExternal: ['lucide-react'], resolve: { mainFields: ['module', 'main'] } },
        })
        let page: string
        try {
          page = (await server.ssrLoadModule('/src/prerender.tsx')).signInPage()
        } finally {
          await server.close()
        }
        if (!page.includes('id="password"')) throw new Error('The sign-in form is missing from the drawn page.')
        return html
          .replace('</head>', () => `  <style>${styles}</style>\n  </head>`)
          .replace('<div id="root"></div>', () => `<div id="root">${page}</div>`)
      },
    },
  }
}

// One file for the tests in place of one for every icon.
const icons = { enabled: true, include: ['lucide-react/dist/esm/lucide-react.js'], exclude: ['react'] }

export default defineConfig({
  plugins: [signInFirst()],
  build: {
    // As files, so only a page that shows an insurer's small picture fetches it.
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        // Preact changes rarely, so returning visitors keep it cached across releases.
        manualChunks: (id) => (/node_modules\/(preact|react|react-dom)\//.test(id) ? 'preact' : undefined),
      },
    },
  },
  test: {
    // The browser tests in e2e/ belong to Playwright.
    include: ['src/**/*.test.{ts,tsx}'],
    // The module builds, so the test tools share one copy of Preact with the app.
    alias: [
      { find: '@testing-library/react', replacement: '@testing-library/react/dist/@testing-library/react.esm.js' },
      { find: 'react-dom/test-utils', replacement: 'preact/compat/test-utils' },
      { find: /^lucide-react$/, replacement: 'lucide-react/dist/esm/lucide-react.js' },
    ],
    server: { deps: { inline: [/@testing-library\/react/, /lucide-react/] } },
    deps: { optimizer: { client: icons, ssr: icons } },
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

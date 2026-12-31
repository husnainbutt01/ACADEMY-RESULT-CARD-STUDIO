import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      {
        name: 'async-main-stylesheet',
        apply: 'build',
        transformIndexHtml(html: string): string {
          return html.replace(
            /<link\s+rel="stylesheet"\s+crossorigin\s+href="(\/assets\/[^"]+\.css)"\s*\/?>/g,
            (_, href: string) =>
              `<link rel="preload" as="style" crossorigin href="${href}" /><link rel="stylesheet" crossorigin href="${href}" media="print" onload="this.media='all'" /><noscript><link rel="stylesheet" crossorigin href="${href}" /></noscript>`
          );
        },
      },
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.png',
          'favicon.ico',
          'favicon-48x48.png',
          'favicon-96x96.png',
          'favicon-144x144.png',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'Academic Result Card Studio',
          short_name: 'ResultCard',
          description:
            'Offline-ready school result card maker, class marksheet editor, multi-round tracker, and A4 PDF/print studio.',
          theme_color: '#08100f',
          background_color: '#08100f',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: [
            'index.html',
            'favicon.{ico,png}',
            'favicon-48x48.png',
            'favicon-96x96.png',
            'pwa-192x192.png',
            'assets/aistudio/resultstudio_2718dd6f.png',
            'assets/index-*.css',
            'assets/index-*.js',
            'assets/rolldown-runtime-*.js',
            'assets/vite-preload-*.js',
            'assets/vendor-react-*.js',
          ],
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/sitemap\.xml/i,
            /^\/pages\.xml/i,
            /^\/robots\.txt/i,
            /^\/llms\.txt/i,
          ],
          runtimeCaching: [
            {
              urlPattern: /\/assets\/.*\.js$/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'rs-js-chunks',
                expiration: {
                  maxEntries: 60,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /\/assets\/.*\.(?:webp|png|jpg|jpeg|svg|ico)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'rs-images',
                expiration: {
                  maxEntries: 60,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    build: {
      target: 'es2020' as const,
      minify: true,
      cssMinify: 'lightningcss' as const,
      reportCompressedSize: false,
      rollupOptions: {
        output: {
          manualChunks(id: string): string | undefined {
            if (id.includes('vite/preload-helper')) return 'vite-preload';
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/node_modules/firebase/') || id.includes('/node_modules/@firebase/')) {
              return 'vendor-firebase';
            }
            if (id.includes('/node_modules/recharts/') || id.includes('/node_modules/d3-')) {
              return 'vendor-recharts';
            }
            if (id.includes('/node_modules/xlsx/')) return 'vendor-xlsx';
            if (id.includes('/node_modules/html2canvas/')) return 'vendor-html2canvas';
            if (id.includes('/node_modules/qrcode/')) return 'vendor-qrcode';
            if (
              id.includes('/node_modules/react-dom/') ||
              id.includes('/node_modules/react/') ||
              id.includes('/node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
            return undefined;
          },
        },
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'react-is',
        'recharts',
        'jspdf',
        'xlsx',
        'qrcode',
      ],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

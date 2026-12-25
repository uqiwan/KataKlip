import fs from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

function readPackageVersion(): string {
  try {
    const pkgPath = path.resolve(import.meta.dirname, 'package.json');
    const raw = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    return typeof raw?.version === 'string' && raw.version.trim() ? raw.version.trim() : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export default defineConfig(() => {
  const appVersion = readPackageVersion();
  const appBuildTimestamp = new Date().toISOString();

  return {
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __APP_BUILD_TIMESTAMP__: JSON.stringify(appBuildTimestamp),
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'kataklip-build-meta',
        transformIndexHtml(html: string) {
          const metaTag = `<meta name="kataklip-build-id" content="${appBuildTimestamp}" />`;
          if (html.includes('name="kataklip-build-id"')) {
            return html.replace(/<meta[^>]*name=["']kataklip-build-id["'][^>]*>/i, metaTag);
          }
          return html.replace('</head>', `  ${metaTag}\n</head>`);
        },
      },
    ],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    worker: {
      format: 'es' as const,
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (
              id.includes('node_modules/react/') ||
              id.includes('node_modules/react-dom/') ||
              id.includes('node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
            if (id.includes('node_modules/@breezystack/lamejs')) {
              return 'vendor-audio';
            }
            if (id.includes('node_modules/firebase')) {
              return 'vendor-firebase';
            }
            if (id.includes('node_modules/lucide-react')) {
              return 'vendor-icons';
            }
            if (id.includes('node_modules/motion') || id.includes('node_modules/framer-motion')) {
              return 'vendor-motion';
            }
            if (id.includes('node_modules/@google/genai')) {
              return 'vendor-gemini';
            }
            if (
              id.includes('node_modules/jszip') ||
              id.includes('node_modules/xlsx') ||
              id.includes('node_modules/mammoth') ||
              id.includes('node_modules/pdfjs-dist')
            ) {
              return 'vendor-docs';
            }
          },
        },
      },
    },
    optimizeDeps: {
      entries: ['index.html'],
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        'jszip',
        '@breezystack/lamejs',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
      ],
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch:
        process.env.DISABLE_HMR === 'true'
          ? null
          : {
              ignored: [
                '**/android/**',
                '**/dist/**',
                '**/clipcut_workspace/**',
                '**/clipcut_output/**',
              ],
            },
    },
  };
});

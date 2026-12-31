import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// Publicada en https://smayovs.github.io/ccsm/
const VERSION = new Date().toISOString().slice(0, 16).replace("T", " ");

// Política de seguridad (CSP): de dónde puede cargar cosas la app. Si alguien lograra inyectar código,
// el navegador no lo ejecuta ni deja mandar tus datos a otro sitio. GitHub Pages no permite cabeceras,
// así que va como <meta>. Solo en la versión publicada: el servidor de desarrollo usa scripts en línea.
// Si agregas otro servicio externo, súmalo aquí (connect-src) o el navegador lo bloqueará.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", // tema.ts genera estilos; fuentes opcionales de Apariencia
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self' https://nvmzmlefywssikkyamyk.supabase.co", // el mismo proyecto de src/supabase.ts
  "manifest-src 'self'",
  "worker-src 'self'",
  "frame-src 'self' blob:", // el PDF que abres en Revisar corte
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const politicaSeguridad = (): Plugin => ({
  name: "ccsm-csp",
  apply: "build",
  transformIndexHtml: () => [
    { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CSP }, injectTo: "head-prepend" },
    { tag: "meta", attrs: { name: "referrer", content: "strict-origin-when-cross-origin" }, injectTo: "head-prepend" },
  ],
});

export default defineConfig({
  define: { __VERSION__: JSON.stringify(VERSION) },
  base: "/ccsm/",
  // Tesseract busca el idioma por su nombre exacto: ese archivo va sin huella
  build: { rollupOptions: { output: { assetFileNames: (a) => (a.names.includes("spa.traineddata.gz") ? "assets/[name][extname]" : "assets/[name]-[hash][extname]") } } },
  plugins: [
    react(),
    politicaSeguridad(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: false,
      includeAssets: ["icono.svg", "apple-touch-icon.png"],
      manifest: {
        name: "CCSM — Tarjetas de crédito",
        short_name: "CCSM",
        lang: "es-MX",
        start_url: "/ccsm/",
        scope: "/ccsm/",
        display: "standalone",
        background_color: "#101217",
        theme_color: "#101217",
        icons: [
          { src: "icono-192.png", sizes: "192x192", type: "image/png" },
          { src: "icono-512.png", sizes: "512x512", type: "image/png" },
          { src: "icono-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
        ]
      },
      workbox: {
        cleanupOutdatedCaches: true, clientsClaim: true, skipWaiting: true, importScripts: ["sw-push.js"], navigateFallback: "/ccsm/index.html", globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
        // El lector de los PDF que vienen como imagen pesa 6 MB: se baja solo cuando hace falta y queda guardado
        globIgnores: ["**/tesseract*", "**/worker.min*", "**/spa.traineddata*"],
        // Las otras fuentes de Apariencia vienen de Google: se guardan la primera vez para que funcionen sin conexión
        runtimeCaching: [
          { urlPattern: /\/assets\/(tesseract-core|worker\.min|spa\.traineddata)/, handler: "CacheFirst", options: { cacheName: "lector-pdf", expiration: { maxEntries: 6 } } },
          { urlPattern: /^https:\/\/fonts\.googleapis\.com\//, handler: "StaleWhileRevalidate", options: { cacheName: "fuentes-css" } },
          { urlPattern: /^https:\/\/fonts\.gstatic\.com\//, handler: "CacheFirst",
            options: { cacheName: "fuentes-archivos", expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 }, cacheableResponse: { statuses: [0, 200] } } },
        ],
      }
    })
  ]
});

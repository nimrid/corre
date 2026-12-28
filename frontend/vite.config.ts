import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { VitePWA } from "vite-plugin-pwa";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const backendTarget = env.VITE_BACKEND_URL || "http://localhost:4000";

  return ({
  server: {
    host: "0.0.0.0",
    port: 8080,
    proxy: {
      "/api": {
        target: backendTarget,
        changeOrigin: true,
        headers: {
          "ngrok-skip-browser-warning": "true",
        },
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
  build: {
    // Raise the warning threshold for chunk size (in kB) to reduce noise.
    // This does not change the actual bundling behavior.
    chunkSizeWarningLimit: 2500,
  },
  plugins: [
    react(),
    VitePWA({
      selfDestroying: true,
      injectRegister: null,
      includeAssets: [
        "robots.txt",
        "sitemap.xml",
        "og-image.png",
        "apple-touch-icon.png",
        "corre_logo_192.png",
        "corre_logo_512.png",
      ],
      manifest: {
        id: "/",
        name: "Corre — US Stocks, High-Yield Dollars & Private Markets",
        short_name: "Corre",
        description:
          "Own 190+ US stocks, African private markets, and high-yield USD savings in one calm app — with an AI co-pilot for ChatGPT and Claude.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "portrait-primary",
        background_color: "#FAF8F5",
        theme_color: "#402E25",
        categories: ["finance"],
        icons: [
          {
            src: "/corre_logo_192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/corre_logo_512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any maskable",
          },
        ],
        shortcuts: [
          {
            name: "Save & Earn USD",
            short_name: "Save",
            url: "/save",
            icons: [{ src: "/corre_logo_192.png", sizes: "192x192", type: "image/png" }],
          },
          {
            name: "US Stocks",
            short_name: "Stocks",
            url: "/invest/us-stocks",
            icons: [{ src: "/corre_logo_192.png", sizes: "192x192", type: "image/png" }],
          },
          {
            name: "Send Money",
            short_name: "Send",
            url: "/send",
            icons: [{ src: "/corre_logo_192.png", sizes: "192x192", type: "image/png" }],
          },
        ],
      },
    }),
  ].filter(Boolean),
  define: {
    global: "globalThis",
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      buffer: "buffer",
    },
  },
  optimizeDeps: {
    include: ["buffer"],
    esbuildOptions: {
      define: {
        global: "globalThis",
      },
    },
  },
  });

});

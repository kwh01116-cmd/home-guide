import { defineConfig } from "vite";

// @vitejs/plugin-react 없이 esbuild 자동 JSX 런타임으로 빌드한다.
// (Fast Refresh만 없을 뿐, 프로덕션 빌드 결과는 동일)
export default defineConfig({
  esbuild: {
    jsx: "automatic",
  },
  server: {
    // 로컬 개발 시 Worker(wrangler dev 기본 포트)로 API 프록시.
    // Worker가 없으면 /api/state가 실패하고 앱이 시드 데이터로 폴백한다.
    proxy: {
      "/api": "http://localhost:8787",
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    rollupOptions: { input: { main: "index.html", mock: "mock-together/index.html" } },
  },
});

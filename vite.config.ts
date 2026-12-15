import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// base './' 덕분에 빌드 결과를 어느 경로(정적 호스팅, claude.ai 아티팩트)에 올려도 동작한다.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { chunkSizeWarningLimit: 1500 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});

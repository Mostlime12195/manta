import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

const path = (p) => fileURLToPath(new URL(p, import.meta.url));

// build.py makes build/site (the player, the compiler, the examples) and
// build/toolchain/llvm.js, which compiler.js imports as ./llvm.js.
export default defineConfig({
  root: path('editor'),
  base: './',
  publicDir: path('build/site'),
  plugins: [
    vue(),
    {
      name: 'llvm',
      enforce: 'pre',
      resolveId: (id) => (id === './llvm.js' ? path('build/toolchain/llvm.js') : null),
    },
  ],
  worker: {
    format: 'es',
    plugins: () => [{ name: 'llvm', enforce: 'pre', resolveId: (id) => (id === './llvm.js' ? path('build/toolchain/llvm.js') : null) }],
  },
  optimizeDeps: { exclude: ['@wasm-fmt/clang-format'] },
  build: { outDir: path('dist'), emptyOutDir: true, target: 'esnext', chunkSizeWarningLimit: 1500 },
  // The player runs in a frame with an origin of its own.
  server: { cors: true, fs: { allow: [path('.')] } },
});

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

const root = dirname(fileURLToPath(import.meta.url));

/** The licences of the packages whose code is in the output, and only those. */
const licences = () => ({
  name: 'licences',
  generateBundle(_, bundle) {
    const used = new Set();
    for (const f of Object.values(bundle)) for (const id of Object.keys(f.modules || {})) {
      const m = /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(id.replace(/\\/g, '/'));
      if (m) used.add(m[1]);
    }
    const text = [...used].sort().map(name => {
      const dir = join(root, 'node_modules', name), { version, license } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      return `==== ${name}@${version} (${license})\n${readFileSync(join(dir, 'LICENSE'), 'utf8')}`;
    });
    this.emitFile({ type: 'asset', fileName: 'THIRD-PARTY-LICENSES.txt', source: text.join('\n').replace(/\r\n/g, '\n') });
  },
});

export default defineConfig({
  root,
  publicDir: false,
  // pictures stay where the server has them (/assets/…)
  plugins: [vue({ template: { transformAssetUrls: false } }), licences()],
  // the pages use <script setup> only
  define: { __VUE_OPTIONS_API__: 'false', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' },
  build: {
    outDir: '../frontend/assets/vue',
    emptyOutDir: true,
    target: 'es2020',
    modulePreload: false,                        // the HTML pages do it
    reportCompressedSize: false,
    rolldownOptions: {
      input: { pages: join(root, 'src/main.js'), admin: join(root, 'src/admin.js'), front: join(root, 'src/front.js') },
      // fixed names: the server sends no-cache, and sw.js lists them
      output: { entryFileNames: '[name].js', chunkFileNames: '[name].js', codeSplitting: { groups: [{ name: 'vue', test: /node_modules/ }, { name: 'shared', test: /src/, minShareCount: 2 }] } },
    },
  },
});

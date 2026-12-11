// esbuild for Node test scripts, with Vite's import.meta.glob("./x/*.ts", { eager: true }) expanded at build time.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
const [entry, outfile] = process.argv.slice(2);
const globPlugin = {
  name: 'vite-glob',
  setup(b) {
    b.onLoad({ filter: /\.(ts|tsx)$/ }, async (args) => {
      let src = await fs.promises.readFile(args.path, 'utf8');
      if (!src.includes('import.meta.glob')) return null;
      let n = 0;
      const imports = [];
      src = src.replace(/import\.meta\.glob(?:<[^>]*>)?\(\s*['"]([^'"]+)['"]\s*(?:,\s*\{[^}]*\})?\s*\)/g, (_, pat) => {
        const dir = path.dirname(path.join(path.dirname(args.path), pat));
        const re = new RegExp('^' + path.basename(pat).replace(/\./g, '\\.').replace(/\*/g, '.*') + '$');
        const files = fs.readdirSync(dir).filter((f) => re.test(f)).sort();
        const entries = files.map((f) => {
          const id = `__glob_${n++}`;
          const rel = './' + path.relative(path.dirname(args.path), path.join(dir, f)).replace(/\\/g, '/');
          imports.push(f.endsWith('.json') ? `import ${id} from ${JSON.stringify(rel)};` : `import * as ${id} from ${JSON.stringify(rel)};`);
          return `${JSON.stringify(rel)}: ${id}`;
        });
        return `({ ${entries.join(', ')} })`;
      });
      return { contents: imports.join('\n') + '\n' + src, loader: args.path.endsWith('x') ? 'tsx' : 'ts', resolveDir: path.dirname(args.path) };
    });
  },
};
await build({ entryPoints: [entry], outfile, bundle: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'error', loader: { '.png': 'empty', '.jpg': 'empty' }, plugins: [globPlugin], jsx: 'automatic', define: { 'import.meta.env': '{"DEV":false,"PROD":true,"MODE":"test"}' } });

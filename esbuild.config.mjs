import esbuild from 'esbuild';
import process from 'node:process';
import { builtinModules } from 'node:module';

const production = process.argv[2] === 'production';
const context = await esbuild.context({
  banner: { js: '/* Dress Code. Source: https://github.com/lossless-group/dress-code */' },
  entryPoints: ['main.ts'],
  bundle: true,
  external: ['obsidian', 'electron', ...builtinModules],
  format: 'cjs',
  platform: 'node',
  target: 'es2022',
  treeShaking: true,
  sourcemap: production ? false : 'inline',
  minify: production,
  logLevel: 'info',
  outfile: 'main.js',
});
if (production) {
  await context.rebuild();
  process.exit(0);
}
await context.watch();

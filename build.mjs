// Builds dist/server.js (Node, CommonJS) and dist/client.js (browser IIFE) with esbuild, and the editor page from
// web-src/ (React) into web/index.html and one minified web/app.js. web/style.css and web/fonts/ are used as they are.
// `node build.mjs test` also bundles and runs the geometry tests.
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, rmSync } from 'node:fs'

const common = { bundle: true, logLevel: 'warning', legalComments: 'none', charset: 'utf8' }

await build({ ...common, entryPoints: ['src/server/main.ts'], outfile: 'dist/server.js', platform: 'node', target: 'node22', format: 'cjs' })
await build({ ...common, entryPoints: ['src/client/main.ts'], outfile: 'dist/client.js', platform: 'browser', target: 'es2020', format: 'iife' })
await build({
  ...common,
  entryPoints: ['web-src/main.tsx'],
  outfile: 'web/app.js',
  platform: 'browser',
  target: 'es2020',
  format: 'iife',
  minify: true,
  sourcemap: false,
  jsx: 'automatic',
  // React's own license notices stay, at the end of the file
  legalComments: 'eof',
  define: { 'process.env.NODE_ENV': '"production"' },
})
copyFileSync('web-src/index.html', 'web/index.html')
console.log('built dist/server.js, dist/client.js and web/app.js')

if (process.argv[2] === 'test') {
  mkdirSync('.test', { recursive: true })
  await build({ ...common, entryPoints: ['test/geometry.test.ts'], outfile: '.test/geometry.test.mjs', platform: 'node', target: 'node22', format: 'esm' })
  try {
    execFileSync(process.execPath, ['.test/geometry.test.mjs'], { stdio: 'inherit' })
  } finally {
    rmSync('.test', { recursive: true, force: true })
  }
}

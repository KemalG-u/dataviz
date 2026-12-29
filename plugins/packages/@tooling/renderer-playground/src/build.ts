import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import webpack from 'webpack';

import { root } from './schema.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url));

// Reuse the sandbox's TableNG loaders, icon resolution and Monaco exclusion.
const require = createRequire(import.meta.url);
require('ts-node').register({
  transpileOnly: true,
  skipProject: true,
  compilerOptions: { module: 'commonjs', target: 'es2022', esModuleInterop: true },
});
// Switch and Field validation use icons outside the renderer manifest.
const controlIcons = Object.fromEntries(
  ['check', 'exclamation-circle'].map((name) => {
    const url = new URL(`./dist/public/img/icons/unicons/${name}.svg`, import.meta.resolve('@grafana/ui/package.json'));
    return [`unicons/${name}`, readFileSync(url, 'utf8')];
  })
);
const harness = require('../../../@plugins/grafana-echarts/webpack.renderer-harness.config.ts').default();

export async function build(path: string, local: boolean) {
  mkdirSync(path, { recursive: true });
  await new Promise<void>((resolve, reject) => {
    webpack(
      {
        ...harness,
        module: {
          rules: [
            ...harness.module.rules,
            {
              test: /\.tsx$/,
              exclude: /node_modules/,
              use: {
                loader: 'swc-loader',
                options: {
                  jsc: {
                    parser: { syntax: 'typescript', tsx: true },
                    transform: { react: { runtime: 'automatic' } },
                  },
                },
              },
            },
          ],
        },
        mode: local ? 'development' : 'production',
        devtool: false,
        entry: fileURLToPath(new URL('app.tsx', import.meta.url)),
        output: { ...harness.output, path, filename: 'app.js' },
        experiments: { outputModule: true },
        externalsType: 'module',
        externals: { '@grafana/viz-renderer/standalone': './standalone.js' },
        plugins: [
          ...harness.plugins,
          new webpack.DefinePlugin({
            SCHEMA: JSON.stringify(root),
            CONTROL_ICONS: JSON.stringify(controlIcons),
            LOCAL: local,
          }),
        ],
      },
      (error, stats) => {
        if (error || !stats || stats.hasErrors()) {
          reject(error || new Error(stats?.toString({ all: false, errors: true })));
        } else {
          resolve();
        }
      }
    );
  });
  for (const [file, source] of Object.entries({
    'index.html': './index.html',
    'logo.svg': './logo.svg',
    'style.css': './style.css',
    'inter.woff2': import.meta.resolve('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'),
    'standalone.js': import.meta.resolve('@grafana/viz-renderer/standalone'),
  })) {
    writeFileSync(join(path, file), read(source));
  }
}

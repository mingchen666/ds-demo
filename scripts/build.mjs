import { rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { rspack } from '@rspack/core'

rmSync('dist', { recursive: true, force: true })

const result = spawnSync('rspack', ['build', '-c', 'rspack.config.ts'], {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, NODE_ENV: 'production' },
})

if (result.status !== 0) {
  process.exit(result.status ?? 1)
}

const compiler = rspack({
  mode: 'production',
  target: 'webworker',
  entry: './pages/worker.ts',
  output: {
    path: path.resolve('dist'),
    filename: '_worker.js',
    library: { type: 'module' },
    module: true,
    clean: false,
  },
  experiments: { outputModule: true },
  devtool: false,
  resolve: {
    extensions: ['.ts', '.js'],
    extensionAlias: { '.js': ['.ts', '.js'] },
  },
  module: {
    rules: [
      {
        test: /\.ts$/,
        loader: 'builtin:swc-loader',
        options: { jsc: { parser: { syntax: 'typescript' }, target: 'es2022' } },
      },
    ],
  },
  optimization: { runtimeChunk: false, splitChunks: false },
})

try {
  await new Promise((resolve, reject) => {
    compiler.run((error, stats) => {
      compiler.close((closeError) => {
        if (error || closeError || !stats || stats.hasErrors()) {
          reject(
            error ??
              closeError ??
              new Error(stats?.toString({ all: false, errors: true }) ?? 'Worker build failed')
          )
        } else {
          resolve()
        }
      })
    })
  })
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
}

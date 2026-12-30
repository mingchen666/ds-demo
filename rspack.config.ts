import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from '@rspack/cli'
import { rspack, type Configuration } from '@rspack/core'
import { searchProxyMiddleware } from './scripts/searchProxyMiddleware.js'

const dev = process.env.NODE_ENV !== 'production'
const targets = ['chrome >= 105', 'edge >= 105', 'safari >= 16', 'firefox >= 110']
const root = path.dirname(fileURLToPath(import.meta.url))
const { version } = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8')
) as { version: string }
const { appId } = JSON.parse(
  readFileSync(new URL('./capacitor.config.json', import.meta.url), 'utf8')
) as { appId: string }
const androidBuild = readFileSync(new URL('./android/app/build.gradle', import.meta.url), 'utf8')
const androidVersionCode = androidBuild.match(/^\s*versionCode\s+(\d+)/m)?.[1]

if (!androidVersionCode) {
  throw new Error('Android versionCode could not be read from android/app/build.gradle.')
}

const cssLoader = {
  loader: 'builtin:lightningcss-loader',
  options: { targets },
}

type ConfigOptions = {
  /** 公开 API 的地址，注入为 __API_ORIGIN__ */
  apiOrigin?: string
  /** Android APK 使用的远程 Pages 搜索代理地址；H5 仍使用同源路径。 */
  searchProxyOrigin?: string
  /** Optional HTTPS URL for Android app update metadata. */
  updateJsonUrl?: string
  /** 开发服务器配置，支持本地接口代理 */
  devServer?: Configuration['devServer']
}

/** 创建构建配置，支持自定义 API 地址和开发服务器选项 */
export const createConfig = ({
  apiOrigin = 'https://api.deepseek.com',
  searchProxyOrigin = process.env.SEARCH_PROXY_ORIGIN ?? '',
  updateJsonUrl = process.env.UPDATE_JSON_URL ?? '',
  devServer,
}: ConfigOptions = {}): Configuration => ({
  mode: dev ? 'development' : 'production',
  entry: './src/main.tsx',
  output: {
    path: path.resolve(root, 'dist'),
    // 运行时按当前脚本地址推导资源路径，file:// 下异步 chunk、字体都按相对位置加载
    publicPath: 'auto',
    filename: 'static/js/[name].[contenthash:8].js',
    chunkFilename: 'static/js/async/[name].[contenthash:8].js',
    cssFilename: 'static/css/[name].[contenthash:8].css',
    cssChunkFilename: 'static/css/async/[name].[contenthash:8].css',
    assetModuleFilename: 'static/media/[name].[contenthash:8][ext]',
    clean: true,
  },
  devtool: dev ? 'cheap-module-source-map' : false,
  // 开发模式预编译异步模块，保持首次加载代码高亮和公式时的页面状态
  lazyCompilation: false,
  resolve: {
    extensions: ['.tsx', '.ts', '.js'],
    // 将 .js 导入路径解析到同名 .ts、.tsx 或 .js 文件
    extensionAlias: { '.js': ['.ts', '.tsx', '.js'] },
  },
  module: {
    // CSS Modules 使用默认导出：`import styles from './x.module.css'`
    parser: { 'css/module': { namedExports: false } },
    generator: { 'css/module': { localIdentName: '[local]-[hash:6]' } },
    rules: [
      { test: /\.module\.css$/, type: 'css/module', use: [cssLoader] },
      { test: /\.css$/, exclude: /\.module\.css$/, type: 'css', use: [cssLoader] },
      {
        test: /\.(?:ts|tsx|js|jsx)$/,
        exclude: /[\\/]node_modules[\\/]/,
        loader: 'builtin:swc-loader',
        options: {
          jsc: {
            parser: { syntax: 'typescript', tsx: true },
            transform: { react: { runtime: 'automatic', development: dev } },
            externalHelpers: true,
          },
          env: { targets },
        },
        type: 'javascript/auto',
      },
      { test: /\.(woff2?|ttf)$/, type: 'asset/resource' },
      { test: /\.(?:png|jpe?g|webp|gif)$/, type: 'asset/resource' },
      { test: /\.svg$/, type: 'asset/resource', resourceQuery: /url/ },
      {
        test: /\.svg$/,
        issuer: /\.(?:ts|tsx|js|jsx)$/,
        resourceQuery: { not: [/url/] },
        use: ['@svgr/webpack'],
      },
    ],
  },
  plugins: [
    // 经典 defer 脚本支持 file:// 页面的资源加载
    new rspack.HtmlRspackPlugin({
      template: './src/index.html',
      scriptLoading: 'defer',
      meta: { 'application-version': version },
    }),
    new rspack.DefinePlugin({
      __API_ORIGIN__: JSON.stringify(apiOrigin),
      __SEARCH_PROXY_ORIGIN__: JSON.stringify(searchProxyOrigin),
      __ANDROID_APP_ID__: JSON.stringify(appId),
      __ANDROID_VERSION_CODE__: JSON.stringify(Number(androidVersionCode)),
      __UPDATE_JSON_URL__: JSON.stringify(updateJsonUrl),
    }),
    new rspack.CopyRspackPlugin({
      patterns: [
        { from: path.resolve(root, 'LICENSE'), to: 'LICENSE', toType: 'file' },
      ],
    }),
  ],
  performance: { hints: false },
  devServer: {
    port: 8090,
    historyApiFallback: true,
    setupMiddlewares: (middlewares) => {
      middlewares.unshift({ name: 'search-proxy', middleware: searchProxyMiddleware })
      return middlewares
    },
    ...devServer,
  },
})

// eslint-disable-next-line import/no-default-export
export default defineConfig(createConfig())

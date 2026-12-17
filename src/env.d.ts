declare module '*.module.css' {
  const classes: Record<string, string>
  export default classes
}

declare module '*.css' {}

declare module '*.svg' {
  import type { ComponentType, SVGProps } from 'react'
  const Component: ComponentType<SVGProps<SVGSVGElement>>
  export default Component
}

declare module '*.svg?url' {
  const src: string
  export default src
}

declare module '*.png' {
  const src: string
  export default src
}

declare module '*.jpg' {
  const src: string
  export default src
}

declare module '*.jpeg' {
  const src: string
  export default src
}

declare module '*.webp' {
  const src: string
  export default src
}

/** 公开 API 的地址，见 rspack.config.ts 的 createConfig */
declare const __API_ORIGIN__: string

/** Optional remote Pages proxy origin used by the packaged Android app. */
declare const __SEARCH_PROXY_ORIGIN__: string

/** Capacitor application ID used to verify remote update metadata. */
declare const __ANDROID_APP_ID__: string

/** Android versionCode used to compare remote update metadata. */
declare const __ANDROID_VERSION_CODE__: number

/** Optional HTTPS URL containing the remote Android update metadata. */
declare const __UPDATE_JSON_URL__: string

/** Prism 语言包通过副作用注册到全局 Prism */
declare module 'prismjs/components/*' {}

/** KaTeX 化学公式扩展通过副作用注册到 KaTeX */
declare module 'katex/contrib/mhchem' {}

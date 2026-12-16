export const Capacitor = {
  isNativePlatform: () => globalThis.__CAPACITOR_TEST_NATIVE__ === true,
  getPlatform: () => globalThis.__CAPACITOR_TEST_PLATFORM__ ?? 'web',
}

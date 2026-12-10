# Android history export through the system share sheet

## Problem

History export already creates a ZIP archive that can be imported again. The settings screen downloads that Blob with an HTML anchor. Android WebView does not reliably save files through this browser download path, so users can finish an export without finding the archive.

## Design

On Capacitor Android, write the generated ZIP to the app cache with a stable `.zip` filename, then pass its file URI to the Capacitor Share plugin. Android opens its system share sheet so the user can save or send the archive with an installed target. Reuse the current generated archive, filename, and error status handling. Reuse the same cache path on the next export so exports do not accumulate in app storage.

In H5, retain the current Blob URL and anchor download flow. Keep archive structure, SQLite storage, import behavior, and settings storage unchanged.

## Failure handling

If writing the cache file or opening the share sheet fails, return the error to the existing export status UI. Dismissing the share sheet is a completed user choice and should not be reported as an export error.

## Acceptance checks

- Android APK export opens the native share sheet with a `.zip` file that a user can save or send.
- H5 export still downloads the `.zip` archive through the browser.
- An exported archive remains accepted by the existing import flow.
- Export failures remain visible in the settings screen.

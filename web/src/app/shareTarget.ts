// Web Share Target: when the website is installed (Android), "Share → Easy Life" POSTs to ./share-target.
// The service worker keeps the shared text/photos in this cache just long enough for the Share screen to read them,
// and the Share screen deletes them straight away. Nothing shared is uploaded.
export const SHARE_CACHE = 'easy-life-share'
export const SHARE_META = 'share/meta.json'
export const shareFile = (i: number) => `share/file-${i}`
export const MAX_SHARED_FILES = 8

export interface SharedMeta {
  title: string
  text: string
  url: string
  files: number
  types: string[]
}

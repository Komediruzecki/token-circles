/** A font's bytes, as wrangler.jsonc `rules` import a .ttf. */
declare module '*.ttf' {
  const bytes: ArrayBuffer;
  export default bytes;
}

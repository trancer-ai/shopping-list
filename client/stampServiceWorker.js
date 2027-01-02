// Fills in the build-specific parts of public/sw.js. The build ID makes the
// file differ on every deploy, which is how browsers notice an update.
export function stamp(source, buildId, files) {
  return source
    .replaceAll('__BUILD_ID__', buildId)
    .replace('/* __BUILD_FILES__ */', files.map((f) => JSON.stringify(f)).join(', '));
}

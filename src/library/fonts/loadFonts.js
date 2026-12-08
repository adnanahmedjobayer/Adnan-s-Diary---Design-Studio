const fontFiles = import.meta.glob('./**/*.{ttf,otf,woff,woff2}', {
  eager: true,
  query: '?url',
  import: 'default'
});

function cleanFontName(fileName) {
  return fileName
    .replace(/\.[^/.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
}

export function getLibraryFonts() {
  return Object.entries(fontFiles).map(([path, url]) => {
    const fileName = path.split('/').pop();
    return {
      name: cleanFontName(fileName),
      url
    };
  });
}

export function registerLibraryFonts() {
  const list = getLibraryFonts();
  let styleEl = document.getElementById('adnans-library-fonts');
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'adnans-library-fonts';
    document.head.appendChild(styleEl);
  }

  styleEl.textContent = list
    .map(
      (f) => `
@font-face {
  font-family: '${f.name}';
  src: url('${f.url}');
  font-display: swap;
}`
    )
    .join('\n');
}

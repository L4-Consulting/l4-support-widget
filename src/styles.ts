import cssText from './styles.css?inline';

export type StyleInjectionMode = 'adoptedStyleSheets' | 'style';

export interface StyleInjectionResult {
  mode: StyleInjectionMode;
  cssText: string;
}

const FONT_STYLE_ID = 'l4-support-widget-fonts';

// Skip Vite's library-mode inlining here. The emitted ESM keeps literal URLs
// so the consuming app's Vite build can fingerprint and copy each font.
function face(family: string, weight: number, url: URL): string {
  return `@font-face { font-family: "IBM Plex ${family}"; font-style: normal;
    font-display: swap; font-weight: ${weight}; src: url("${url.href}") format("woff2"); }`;
}

const fontFaces = [
  face('Sans', 400, new URL('../public/l4-support-widget-fonts/ibm-plex-sans-latin-400-normal.woff2', import.meta.url)),
  face('Sans', 500, new URL('../public/l4-support-widget-fonts/ibm-plex-sans-latin-500-normal.woff2', import.meta.url)),
  face('Sans', 600, new URL('../public/l4-support-widget-fonts/ibm-plex-sans-latin-600-normal.woff2', import.meta.url)),
  face('Sans', 700, new URL('../public/l4-support-widget-fonts/ibm-plex-sans-latin-700-normal.woff2', import.meta.url)),
  face('Mono', 400, new URL('../public/l4-support-widget-fonts/ibm-plex-mono-latin-400-normal.woff2', import.meta.url)),
  face('Mono', 500, new URL('../public/l4-support-widget-fonts/ibm-plex-mono-latin-500-normal.woff2', import.meta.url)),
].join('\n');

let sharedSheet: CSSStyleSheet | null = null;

function supportsConstructableStyleSheets(shadowRoot: ShadowRoot): boolean {
  return (
    'adoptedStyleSheets' in shadowRoot &&
    typeof CSSStyleSheet !== 'undefined' &&
    'replaceSync' in CSSStyleSheet.prototype
  );
}

export function injectDocumentFonts(doc: Document = document): HTMLStyleElement | null {
  if (typeof doc === 'undefined') return null;

  const existing = doc.getElementById(FONT_STYLE_ID);
  if (existing instanceof HTMLStyleElement) return existing;

  const style = doc.createElement('style');
  style.id = FONT_STYLE_ID;
  style.textContent = fontFaces;
  doc.head.appendChild(style);
  return style;
}

export function removeDocumentFonts(doc: Document = document): void {
  doc.getElementById(FONT_STYLE_ID)?.remove();
}

export function injectWidgetStyles(
  shadowRoot: ShadowRoot,
  options: { forceFallback?: boolean } = {},
): StyleInjectionResult {
  if (!options.forceFallback && supportsConstructableStyleSheets(shadowRoot)) {
    if (!sharedSheet) {
      sharedSheet = new CSSStyleSheet();
      sharedSheet.replaceSync(cssText);
    }
    if (!shadowRoot.adoptedStyleSheets.includes(sharedSheet)) {
      shadowRoot.adoptedStyleSheets = [...shadowRoot.adoptedStyleSheets, sharedSheet];
    }
    return { mode: 'adoptedStyleSheets', cssText };
  }

  if (!shadowRoot.querySelector('style[data-l4-widget-styles]')) {
    const style = document.createElement('style');
    style.setAttribute('data-l4-widget-styles', '');
    style.textContent = cssText;
    shadowRoot.prepend(style);
  }
  return { mode: 'style', cssText };
}

export { cssText as compiledTailwindCss };

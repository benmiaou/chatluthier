/**
 * Regression test: React 19 refuses to render <script> elements from components on the
 * client ("Encountered a script tag while rendering React component. Scripts inside
 * React components are never executed..."), and the CSP meta tag (script-src 'self')
 * blocks inline scripts. The Mantine color-scheme bootstrap must therefore be an
 * EXTERNAL script referenced from index.html, not <ColorSchemeScript /> in main.tsx.
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('fs');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const path = require('path');

describe('color-scheme bootstrap is an external script, not a React <script> (regression)', () => {
  it('main.tsx does not render ColorSchemeScript as a component', () => {
    const main = fs.readFileSync(path.join(__dirname, '../../../src/main.tsx'), 'utf8');
    expect(main).not.toContain('ColorSchemeScript');
  });

  it('index.html loads /color-scheme.js before the app bundle', () => {
    const html = fs.readFileSync(path.join(__dirname, '../../../index.html'), 'utf8');
    expect(html).toContain('<script src="/color-scheme.js"></script>');
    expect(html.indexOf('/color-scheme.js')).toBeLessThan(html.indexOf('/src/main.tsx'));
  });

  it('public/color-scheme.js sets data-mantine-color-scheme with dark default', () => {
    const js = fs.readFileSync(path.join(__dirname, '../../../public/color-scheme.js'), 'utf8');
    expect(js).toContain('data-mantine-color-scheme');
    expect(js).toContain("'dark'");
  });
});

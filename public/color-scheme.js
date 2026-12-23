// Mantine color-scheme bootstrap — same code as <ColorSchemeScript defaultColorScheme="dark" />,
// but as an external file: the CSP (script-src 'self') blocks inline scripts, and React 19
// refuses to render <script> elements from components on the client (they never execute).
// Runs before the app bundle so data-mantine-color-scheme is set before first paint.
try {
  const stored = window.localStorage.getItem('mantine-color-scheme-value');
  const colorScheme =
    stored === 'light' || stored === 'dark' || stored === 'auto' ? stored : 'dark';
  const computedColorScheme =
    colorScheme !== 'auto'
      ? colorScheme
      : window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';
  document.documentElement.setAttribute('data-mantine-color-scheme', computedColorScheme);
} catch {
  // localStorage unavailable (private mode, ...) — MantineProvider defaultColorScheme applies
}

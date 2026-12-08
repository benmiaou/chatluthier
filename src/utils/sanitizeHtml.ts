import DOMPurify from 'dompurify';

// Force safe attributes on any surviving link (defense in depth on top of the allowlist)
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && node.getAttribute('href')) {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

/**
 * Sanitize a credit/attribution HTML string (user-editable sound metadata)
 * before rendering it with dangerouslySetInnerHTML.
 * Only benign formatting tags and links survive; scripts, event handlers,
 * iframes, etc. are stripped.
 */
export function sanitizeCreditHtml(html: string): string {
  if (!html) {
    return '';
  }
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['a', 'b', 'i', 'em', 'strong', 'u', 'p', 'br', 'span', 'small', 'div'],
    ALLOWED_ATTR: ['href'],
  });
}

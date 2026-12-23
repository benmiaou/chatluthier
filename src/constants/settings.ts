// Constants and settings for the application
export const SETTINGS = {
  // Header height in pixels
  HEADER_HEIGHT: 60,
  // Full AppShell footer area (background music + footer links)
  FOOTER_HEIGHT: 40,
  // Background music strip fixed height
  BACKGROUND_MUSIC_HEIGHT: 85,
  // Taller strip on mobile (used by Home layout, BackgroundMusic and credit toasts)
  BACKGROUND_MUSIC_HEIGHT_MOBILE: 140,
  // Mobile background music bar: 3 lines (track credit / transport controls /
  // category buttons + context selector)
  BACKGROUND_MUSIC_HEIGHT_MOBILE_BAR: 96,
  // Additional padding for elements that need to avoid overlapping the header
  HEADER_PADDING: 20,
  // Fixed height reserved for the credit banner between the top bar and the
  // main page on mobile (reserved even when empty so the layout never jumps)
  CREDIT_BANNER_HEIGHT_MOBILE: 32,
} as const;

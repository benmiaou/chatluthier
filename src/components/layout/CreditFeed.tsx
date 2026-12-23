import { Box, ScrollArea, Stack, Text } from '@mantine/core';
import { IconCopyright } from '@tabler/icons-react';
import React from 'react';
import { SETTINGS } from '../../constants/settings';
import { useCreditFeed, type CreditEntry } from '../../utils/creditFeed';

interface CreditFeedProps {
  /** desktop: panel under the Session panel — mobile: slim banner under the top bar */
  variant: 'desktop' | 'mobile';
}

function CreditLine({ entry }: Readonly<{ entry: CreditEntry }>): React.JSX.Element {
  return (
    <div className="credit-feed-line">
      <strong className="credit-feed-name">{entry.soundName}</strong>
      <span className="credit-feed-sep"> — </span>
      <span
        className="credit-feed-html"
        // creditHtml is sanitized in reportCredit (scripts/handlers/iframes stripped)
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: entry.creditHtml }}
      />
    </div>
  );
}

/**
 * Fixed-place credit feed replacing the old floating toasts.
 * - desktop: scrollable panel taking the bottom half of the right column,
 *   under the Session panel;
 * - mobile: single-line banner pinned between the top bar and the main page
 *   (its height is always reserved, so the layout never jumps when a credit
 *   appears or disappears).
 */
export function CreditFeed({ variant }: Readonly<CreditFeedProps>): React.JSX.Element {
  const entries = useCreditFeed();

  if (variant === 'mobile') {
    const latest = entries[0];
    return (
      <Box
        className="credit-banner-mobile"
        style={{ height: SETTINGS.CREDIT_BANNER_HEIGHT_MOBILE }}
        data-empty={!latest}
      >
        {latest && (
          <div className="credit-banner-mobile-line">
            <IconCopyright size={12} className="credit-banner-icon" />
            <strong className="credit-feed-name">{latest.soundName}</strong>
            <span className="credit-feed-sep"> — </span>
            <span
              className="credit-feed-html"
              // eslint-disable-next-line react/no-danger
              dangerouslySetInnerHTML={{ __html: latest.creditHtml }}
            />
          </div>
        )}
      </Box>
    );
  }

  return (
    <Box
      className="credit-feed-desktop"
      bg="dark.7"
      style={{ flex: 1, minHeight: 0, borderRadius: 8, overflow: 'hidden' }}
      data-empty={entries.length === 0}
    >
      <Stack gap={2} style={{ height: '100%' }} p="xs">
        <Text fw={700} size="sm" tt="uppercase" c="dimmed">
          Credits
        </Text>
        <ScrollArea style={{ flex: 1 }} type="auto">
          {entries.length === 0 ? (
            <Text size="xs" c="dimmed" fs="italic">
              Credits of played sounds appear here.
            </Text>
          ) : (
            entries.map((entry) => <CreditLine key={entry.id} entry={entry} />)
          )}
        </ScrollArea>
      </Stack>
    </Box>
  );
}

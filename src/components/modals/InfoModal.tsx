import { Modal, ScrollArea } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import type React from 'react';

interface InfoModalProps {
  readonly opened: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly children: React.ReactNode;
}

/**
 * Shared wrapper for long-form info pages (About, Privacy Policy, ...):
 * wide modal with a scrollable body on desktop, full-screen on mobile.
 * Mobile uses dvh (not vh) so the browser address bar cannot push the
 * content off-screen, and the 70% desktop width would be unreadably narrow.
 */
export function InfoModal({ opened, onClose, title, children }: InfoModalProps): React.JSX.Element {
  const isMobile = useMediaQuery('(max-width: 48em)');

  if (isMobile) {
    return (
      <Modal
        opened={opened}
        onClose={onClose}
        title={title}
        fullScreen
        styles={{
          body: { padding: '0 0.75rem' },
        }}
      >
        <ScrollArea style={{ height: 'calc(100dvh - 110px)' }}>
          <div style={{ padding: '0 0.25rem' }}>{children}</div>
        </ScrollArea>
      </Modal>
    );
  }

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={title}
      size="xl"
      styles={{
        root: {
          '--modal-width': '70%',
          '--modal-max-width': '700px',
        },
        content: {
          width: 'var(--modal-width)',
          maxWidth: 'var(--modal-max-width)',
          height: '90vh',
          maxHeight: '90vh',
          margin: 'auto',
        },
      }}
    >
      <ScrollArea style={{ height: 'calc(90vh - 120px)' }}>
        <div style={{ padding: '0 1rem' }}>{children}</div>
      </ScrollArea>
    </Modal>
  );
}

import { Text, Anchor, Title } from '@mantine/core';
import { InfoModal } from './InfoModal';
import React from 'react';

export function PrivacyModal({
  opened,
  onClose,
}: Readonly<{
  opened: boolean;
  onClose: () => void;
}>): React.JSX.Element {
  return (
    <InfoModal opened={opened} onClose={onClose} title="Privacy Policy">
      <Text ta="center" c="dimmed" fs="italic" mb="md">
        Last updated: 15/12/2026
      </Text>

      <Title order={2} mb="sm">
        The short version
      </Title>
      <Text mb="md" style={{ textAlign: 'justify', lineHeight: 1.7 }}>
        We collect as little as we can,the details are below, it’s a short read.
      </Text>

      <Title order={2} mb="sm">
        Information We Collect
      </Title>
      <Text mb="md" style={{ textAlign: 'justify', lineHeight: 1.7 }}>
        If you create an account (it’s optional), we store your username, a hashed password, and a
        security question with its answer (used only to reset your password). That’s the whole list,
        no email address, no analytics, no tracking cookies.
      </Text>

      <Title order={2} mb="sm">
        How We Use Your Information
      </Title>
      <Text mb="md" style={{ textAlign: 'justify', lineHeight: 1.7 }}>
        Your login exists for one reason: to sign you in and keep your custom sound sets tied to
        your account. We don’t sell, share or profile anything — there’s hardly anything to share.
      </Text>

      <Title order={2} mb="sm">
        Data Security
      </Title>
      <Text mb="md" style={{ textAlign: 'justify', lineHeight: 1.7 }}>
        Passwords are hashed before they ever reach the database, and your session rides on
        short-lived tokens stored in httpOnly cookies. We do our best, but no system is perfect so
        please use a password you don’t use anywhere else.
      </Text>

      <Title order={2} mb="sm">
        Contact Us
      </Title>
      <Text style={{ lineHeight: 1.7 }}>
        Wondering about something in this policy? Write to us at{' '}
        <Anchor href="mailto:support@chatluthier.org">support@chatluthier.org</Anchor>.
      </Text>
    </InfoModal>
  );
}

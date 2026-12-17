import { Title, Text, List, Anchor } from '@mantine/core';
import { InfoModal } from './InfoModal';

import React from 'react';

export function AboutModal({
  opened,
  onClose,
}: Readonly<{
  opened: boolean;
  onClose: () => void;
}>): React.ReactElement {
  return (
    <InfoModal opened={opened} onClose={onClose} title="About Le Chat Luthier">
      <Text mb="md" style={{ textAlign: 'justify', lineHeight: 1.7 }}>
        Le Chat Luthier is a little sound companion for tabletop RPGs and storytelling sessions.
      </Text>

      <Title order={2} mb="sm">
        Our Mission
      </Title>

      <Text mb="md" style={{ textAlign: 'justify', lineHeight: 1.7 }}>
        No setup, no account needed to get started — just pick a sound and play.
      </Text>

      <Title order={2} mb="sm">
        Features
      </Title>

      <List mb="md" spacing="xs">
        <List.Item>
          <strong>Background music:</strong> tracks sorted by mood so the score can follow the
          scene.
        </List.Item>

        <List.Item>
          <strong>Ambiance sounds:</strong> Sound loops with individual volume sliders.
        </List.Item>

        <List.Item>
          <strong>Soundboard:</strong> one-click effects.
        </List.Item>

        <List.Item>
          <strong>Custom playlists:</strong> tweak the sound sets and save your own once you’re
          logged in.
        </List.Item>

        <List.Item>
          <strong>Shared sessions:</strong> everyone hears the same sound at the same time through a
          simple session link.
        </List.Item>
      </List>

      <Title order={2} mb="sm">
        Credits and Licensing
      </Title>

      <Text mb="md" style={{ textAlign: 'justify', lineHeight: 1.7 }}>
        Everything you hear here is released under a Creative Commons license. Whenever a sound
        plays, we show who made it, the artists deserve the credit, and you get to discover them.
      </Text>

      <Title order={2} mb="sm">
        Why &quot;Le Chat Luthier&quot;?
      </Title>

      <Text mb="md" style={{ textAlign: 'justify', lineHeight: 1.7 }}>
        It means &quot;The Luthier Cat&quot;. A luthier builds and repairs string instruments;
      </Text>

      <Title order={2} mb="sm">
        Contact Us
      </Title>

      <Text style={{ lineHeight: 1.7 }}>
        A question, an idea, a sound we’re missing? at{' '}
        <Anchor href="mailto:support@chatluthier.org">support@chatluthier.org</Anchor>
      </Text>
    </InfoModal>
  );
}

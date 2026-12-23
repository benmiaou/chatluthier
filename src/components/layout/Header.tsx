import { Burger, Button, Group, Menu, Text } from '@mantine/core';

import { useNavigate } from 'react-router-dom';

import React from 'react';

import { AuthButtons } from '../auth/AuthButtons';

import { useAuthContext } from '../../contexts/AuthContext';

import { useDisclosure } from '@mantine/hooks';

import { RequestSoundModal } from '../modals/RequestSoundModal';

import { SoundLibraryModal } from '../modals/SoundLibraryModal';

import { AddSoundModal } from '../modals/AddSoundModal';

import { ReviewRequestsModal } from '../modals/ReviewRequestsModal';

import { SETTINGS } from '../../constants/settings';

interface HeaderAction {
  readonly key: string;
  readonly label: string;
  readonly color?: string;
  readonly onClick: () => void;
}

export function AppHeader(): React.ReactElement {
  const navigate = useNavigate();

  const { userId, isAdmin } = useAuthContext();

  const [requestOpened, { open: openRequest, close: closeRequest }] = useDisclosure(false);

  const [editOpened, { open: openEdit, close: closeEdit }] = useDisclosure(false);

  const [serverEditOpened, { open: openServerEdit, close: closeServerEdit }] = useDisclosure(false);

  const [addOpened, { open: openAdd, close: closeAdd }] = useDisclosure(false);

  const [reviewOpened, { open: openReview, close: closeReview }] = useDisclosure(false);

  const [menuOpened, { close: closeMenu, set: setMenuOpened }] = useDisclosure(false);

  // Single source of truth for header actions — rendered as buttons on desktop,
  // as menu items inside the burger on mobile
  const actions: HeaderAction[] = [
    ...(userId
      ? [
          {
            key: 'request',
            label: 'Request Sound',
            onClick: () => {
              openRequest();
              closeMenu();
            },
          },
          {
            key: 'edit',
            label: 'Edit My Sounds',
            onClick: () => {
              openEdit();
              closeMenu();
            },
          },
        ]
      : []),
    ...(isAdmin
      ? [
          {
            key: 'serverEdit',
            label: 'Edit Server Sounds',
            color: 'orange',
            onClick: () => {
              openServerEdit();
              closeMenu();
            },
          },
          {
            key: 'review',
            label: 'Review Requests',
            color: 'orange',
            onClick: () => {
              openReview();
              closeMenu();
            },
          },
        ]
      : []),
  ];

  return (
    <>
      <Group
        h="100%"
        justify="space-between"
        wrap="nowrap"
        style={{ backgroundColor: 'var(--main-background-color)' }}
      >
        {/* Logo + Title on the left */}

        <Group gap="sm" style={{ cursor: 'pointer' }} onClick={() => navigate('/')}>
          <img
            src="/images/favicons/MainLogo.PNG"
            alt="Le Chat Luthier"
            style={{ height: SETTINGS.HEADER_HEIGHT * 0.9, width: 'auto' }}
          />

          <Text fw={700} size="xl" visibleFrom="sm" style={{ color: 'var(--main-text)' }}>
            Le Chat Luthier
          </Text>
        </Group>

        {/* Center area for action buttons (desktop) */}

        <Group gap="sm" visibleFrom="sm">
          {actions.map((action) => (
            <Button
              key={action.key}
              variant="outline"
              size="xs"
              color={action.color}
              onClick={action.onClick}
            >
              {action.label}
            </Button>
          ))}
        </Group>

        {/* Right side: burger menu (mobile) + auth buttons */}

        <Group gap="sm" wrap="nowrap">
          {/* Controlled menu: onChange is the single source of truth for open/close
            (target clicks, click-outside, escape, item clicks). The Burger must NOT
            carry its own onClick — Menu.Target composes it with its own toggle,
            which double-toggles the menu (opens then immediately closes).
            floatingStrategy="fixed": the dropdown is portaled to body while its
            anchor lives in the position:fixed AppShell header, on a page whose
            html/body/#root are overflow:hidden (still programmatically scrollable
            via focus scroll-into-view). The default "absolute" strategy derives
            coordinates from scroll offsets/offsetParent, which could leave the
            dropdown off-page and make the layout jump; "fixed" positions against
            the viewport and is immune to scroll state. */}
          {actions.length > 0 && (
            <Menu
              opened={menuOpened}
              onChange={setMenuOpened}
              position="bottom-end"
              floatingStrategy="fixed"
            >
              <Menu.Target>
                <Burger opened={menuOpened} hiddenFrom="sm" aria-label="Open actions menu" />
              </Menu.Target>
              <Menu.Dropdown>
                {actions.map((action) => (
                  <Menu.Item key={action.key} onClick={action.onClick}>
                    {action.label}
                  </Menu.Item>
                ))}
              </Menu.Dropdown>
            </Menu>
          )}

          <AuthButtons />
        </Group>
      </Group>

      {/* Modals for header actions */}

      <RequestSoundModal opened={requestOpened} onClose={closeRequest} />

      <SoundLibraryModal
        opened={editOpened}
        onClose={closeEdit}
        mode="user"
        category="ambiance"
        userId={userId}
      />

      <SoundLibraryModal
        opened={serverEditOpened}
        onClose={closeServerEdit}
        mode="admin"
        userId={userId}
        onAddSound={openAdd}
      />

      {isAdmin && (
        <>
          <AddSoundModal
            opened={addOpened}
            onClose={closeAdd}
            onAdded={
              /* istanbul ignore next -- deliberate no-op (AddSoundModal is mocked in Header tests) */ () => {}
            }
          />

          <ReviewRequestsModal opened={reviewOpened} onClose={closeReview} />
        </>
      )}
    </>
  );
}

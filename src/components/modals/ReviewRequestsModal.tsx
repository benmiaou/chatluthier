import {
  ActionIcon,
  Anchor,
  Badge,
  Button,
  CopyButton,
  Group,
  Loader,
  Modal,
  Paper,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core';
import { IconCheck, IconLink } from '@tabler/icons-react';
import { useCallback, useEffect, useState } from 'react';
import type React from 'react';
import { notifications } from '@mantine/notifications';
import { formatRelativeDate } from '../../utils/formatRelativeDate';
import { apiFetch } from '../../services/api';
import { EP } from '../../services/endpoints';
import { CATEGORY_LABELS } from './editSoundsShared';
import type { SoundCategory } from '../../types/sound';
import { ignoreRejection } from '../../utils/ignoreRejection';

// Backend stores: { id, category, file, contexts, created_at, status, etc. }
interface SoundRequest {
  id: number;
  category: string;
  file: string;
  contexts: string; // JSON string from database
  created_at: string;
  status: string;
  sound_url?: string;
  requested_by?: string;
}

interface ReviewRequestsModalProps {
  readonly opened: boolean;
  readonly onClose: () => void;
}

const STATUS_COLOR: Record<string, string> = {
  pending: 'yellow',
  approved: 'teal',
  rejected: 'red',
  closed: 'gray',
};

function categoryBadgeLabel(category: string): string {
  const uiCategory = (Object.keys(CATEGORY_LABELS) as SoundCategory[]).find(
    (c) => c === category || category.toLowerCase().includes(c)
  );
  return uiCategory ? CATEGORY_LABELS[uiCategory] : category;
}

export function ReviewRequestsModal({
  opened,
  onClose,
}: ReviewRequestsModalProps): React.JSX.Element {
  const [requests, setRequests] = useState<SoundRequest[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchRequests = useCallback(async () => {
    setLoading(() => true);
    try {
      const data = await apiFetch<SoundRequest[]>(EP.getRequests);
      setRequests(() => (Array.isArray(data) ? data : []));
    } catch (error: unknown) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      notifications.show({ message: `Failed to load requests: ${errorMessage}`, color: 'red' });
      setRequests(() => []);
    } finally {
      setLoading(() => false);
    }
  }, []);

  useEffect(() => {
    if (opened) {
      queueMicrotask(() => {
        fetchRequests().catch(ignoreRejection);
      });
    }
  }, [opened, fetchRequests]);

  const closeRequest = async (requestId: number) => {
    try {
      await apiFetch(EP.closeRequest, {
        method: 'POST',
        body: JSON.stringify({ requestId: requestId }),
      });
      notifications.show({ message: 'Request closed', color: 'teal' });
      setRequests((prev) => prev.filter((r) => r.id !== requestId));
    } catch {
      notifications.show({ message: 'Failed to close request', color: 'red' });
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title="Sound Requests (Admin)" size="lg">
      {/* Independent condition blocks instead of a nested ternary (S3358) */}
      {loading && <Loader />}
      {!loading && requests.length === 0 && <Text c="dimmed">No pending requests.</Text>}
      {!loading && requests.length > 0 && (
        <Stack gap="sm">
          {requests.map((req) => (
            <Paper key={req.id} p="sm" withBorder radius="sm">
              <Group justify="space-between" align="flex-start" wrap="nowrap">
                <Stack gap={4} style={{ minWidth: 0 }}>
                  <Group gap="xs" wrap="wrap">
                    <Text fw={600} style={{ wordBreak: 'break-all' }}>
                      {req.file}
                    </Text>
                    <Badge size="sm" variant="light" color="violet">
                      {categoryBadgeLabel(req.category)}
                    </Badge>
                    <Badge size="sm" variant="light" color={STATUS_COLOR[req.status] ?? 'gray'}>
                      {req.status}
                    </Badge>
                  </Group>
                  <Text size="xs" c="dimmed">
                    {formatRelativeDate(req.created_at)}
                    {req.requested_by ? ` — by ${req.requested_by}` : ''}
                  </Text>
                  {req.sound_url && (
                    <Anchor
                      href={req.sound_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      size="xs"
                      style={{ wordBreak: 'break-all' }}
                    >
                      {req.sound_url}
                    </Anchor>
                  )}
                </Stack>
                <Group gap="xs" wrap="nowrap">
                  {req.sound_url && (
                    <CopyButton value={req.sound_url} timeout={2000}>
                      {({ copied, copy }) => (
                        <Tooltip label={copied ? 'Copied' : 'Copy link'} withArrow>
                          <ActionIcon
                            variant="subtle"
                            color={copied ? 'teal' : 'gray'}
                            onClick={copy}
                            aria-label="Copy source link"
                          >
                            {copied ? <IconCheck size={16} /> : <IconLink size={16} />}
                          </ActionIcon>
                        </Tooltip>
                      )}
                    </CopyButton>
                  )}
                  <Button
                    size="xs"
                    color="green"
                    onClick={() => closeRequest(req.id)}
                    disabled={req.status === 'closed'}
                  >
                    Close
                  </Button>
                </Group>
              </Group>
            </Paper>
          ))}
        </Stack>
      )}
    </Modal>
  );
}

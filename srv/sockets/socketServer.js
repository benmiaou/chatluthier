// In srv/sockets/socketServer.js
const WebSocket = require('ws');
const logger = require('../utils/logger');

let wsServer = null;
const subscribers = new Map(); // Map of sessionId -> Set of WebSocket connections
const sessionParticipants = new Map(); // Map of sessionId -> Map of clientId -> {pseudo, isAnonymous}
const participantToWs = new Map(); // Map of participantId -> WebSocket connection
const sessionLeaders = new Map(); // Map of sessionId -> leaderParticipantId
const sessionPlaylists = new Map(); // Map of sessionId -> playlist array
const sessionCurrentTrackIndex = new Map(); // Map of sessionId -> current track index
const MAX_MESSAGES_PER_SECOND = 10;
const messageTimestamps = new Map();

function isRateLimited(clientId) {
  const now = Date.now();
  const timestamps = messageTimestamps.get(clientId) || [];
  const recentTimestamps = timestamps.filter((timestamp) => now - timestamp < 1000);

  if (recentTimestamps.length >= MAX_MESSAGES_PER_SECOND) {
    return true;
  }

  recentTimestamps.push(now);
  messageTimestamps.set(clientId, recentTimestamps);
  return false;
}

function initializeWebSocketServer(httpServer, httpPort, wsPort = null) {
  // Determine the WebSocket port
  const websocketPort = wsPort !== null ? wsPort : httpPort + 1;

  // Always create a standalone WebSocket server on the specified port
  try {
    wsServer = new WebSocket.Server({ port: websocketPort });
    logger.debug(`WebSocket server initialized on port ${websocketPort}`);
  } catch (error) {
    logger.error(`Failed to start WebSocket server on port ${websocketPort}:`, error.message);
    throw error;
  }

  function handleSubscribe(data, ws) {
    const connectedId = data.id;
    const participantId = data.participantId || Math.random().toString(36).substring(2, 10);
    // Return the assigned participantId so the caller can sync the closure variable

    if (!subscribers.has(connectedId)) {
      subscribers.set(connectedId, new Set());
      sessionParticipants.set(connectedId, new Map());
    }

    const participantsMap = sessionParticipants.get(connectedId);
    const isReconnecting = participantsMap.has(participantId);

    const participantInfo = {
      pseudo: data.pseudo || null,
      isAnonymous: !data.pseudo,
      id: participantId,
    };
    participantsMap.set(participantId, participantInfo);
    subscribers.get(connectedId).add(ws);
    participantToWs.set(participantId, ws);

    const participants = Array.from(participantsMap.values());
    ws.send(
      JSON.stringify({
        type: 'subscribed',
        id: connectedId,
        participantId: participantId,
        participants: participants,
      })
    );

    if (isReconnecting) {
      logger.debug(
        `Client reconnected to ID: ${connectedId} with pseudo: ${data.pseudo || 'Anonymous'}`
      );
    } else {
      const newParticipantMsg = JSON.stringify({
        type: 'participantJoined',
        participant: participantInfo,
      });
      subscribers.get(connectedId).forEach((subscriberWs) => {
        if (subscriberWs !== ws && subscriberWs.readyState === WebSocket.OPEN) {
          subscriberWs.send(newParticipantMsg);
        }
      });
      logger.debug(
        `New client joined ID: ${connectedId} with pseudo: ${data.pseudo || 'Anonymous'}`
      );
    }
    return participantId;
  }

  function handleBroadcast(data, ws, connectedId) {
    if (!connectedId) {
      ws.send(JSON.stringify({ type: 'error', message: 'Client not connected to any ID.' }));
      return;
    }

    const subs = subscribers.get(connectedId);
    if (!subs) return;

    // Get the participant ID for the sender
    const participantId = Array.from(participantToWs.entries()).find(
      ([_, wsEntry]) => wsEntry === ws
    )?.[0];

    // Check if this is a background music related message
    if (
      data.type === 'backgroundMusicChange' ||
      data.type === 'backgroundMusicStop' ||
      data.type === 'backgroundMusicVolumeChange'
    ) {
      // Only leaders can broadcast background music changes
      const currentLeader = sessionLeaders.get(connectedId);

      if (participantId !== currentLeader) {
        ws.send(
          JSON.stringify({
            type: 'error',
            message: 'Only the leader can broadcast background music changes.',
          })
        );
        return;
      }
    }

    // Log background music changes for debugging
    if (data.type === 'backgroundMusicChange' || data.type === 'backgroundMusicStop') {
      logger.info(`Broadcasting ${data.type} from participant ${participantId || 'unknown'}`, {
        sessionId: connectedId,
        participantCount: subs.size,
        contentType: data.content?.filename ? 'local' : 'unknown',
      });
    }

    // Handle playlist management for background music changes
    if (data.type === 'backgroundMusicChange' && data.content) {
      // Initialize playlist if it doesn't exist
      if (!sessionPlaylists.has(connectedId)) {
        sessionPlaylists.set(connectedId, []);
      }

      const playlist = sessionPlaylists.get(connectedId);

      // Add the track to playlist if it's not already there
      const trackKey = data.content.filename;

      if (trackKey && !playlist.includes(trackKey)) {
        playlist.push(trackKey);
      }

      // Update current track index
      if (trackKey) {
        const currentIndex = playlist.indexOf(trackKey);
        /* istanbul ignore else -- dead branch: trackKey truthy means it was just pushed or already present, so indexOf(trackKey) >= 0 always */
        if (currentIndex !== -1) {
          sessionCurrentTrackIndex.set(connectedId, currentIndex);
        }
      }
    }

    subs.forEach((subscriberWs) => {
      if (subscriberWs !== ws && subscriberWs.readyState === WebSocket.OPEN) {
        subscriberWs.send(
          JSON.stringify({
            type: data.type,
            id: connectedId,
            content: data.content,
          })
        );
      }
    });
  }

  function handleSetLeader(data, ws, connectedId) {
    if (!connectedId) {
      ws.send(JSON.stringify({ type: 'error', message: 'Client not connected to any ID.' }));
      return;
    }

    // Get the participant ID for the requester
    const participantId = Array.from(participantToWs.entries()).find(
      ([_, wsEntry]) => wsEntry === ws
    )?.[0];

    if (!participantId) {
      ws.send(JSON.stringify({ type: 'error', message: 'Participant not found.' }));
      return;
    }

    // Set this participant as the leader for the session
    sessionLeaders.set(connectedId, participantId);

    // Notify all participants about the new leader
    const subs = subscribers.get(connectedId);
    if (subs) {
      subs.forEach((subscriberWs) => {
        if (subscriberWs.readyState === WebSocket.OPEN) {
          subscriberWs.send(
            JSON.stringify({
              type: 'leaderChange',
              id: connectedId,
              content: {
                leaderId: participantId,
              },
            })
          );
        }
      });
    }

    ws.send(
      JSON.stringify({
        type: 'leaderStatus',
        id: connectedId,
        content: {
          isLeader: true,
        },
      })
    );
  }

  function handleGetLeaderStatus(data, ws, connectedId) {
    if (!connectedId) {
      ws.send(JSON.stringify({ type: 'error', message: 'Client not connected to any ID.' }));
      return;
    }

    // Get the participant ID for the requester
    const participantId = Array.from(participantToWs.entries()).find(
      ([_, wsEntry]) => wsEntry === ws
    )?.[0];

    if (!participantId) {
      ws.send(JSON.stringify({ type: 'error', message: 'Participant not found.' }));
      return;
    }

    const currentLeader = sessionLeaders.get(connectedId);
    const isLeader = participantId === currentLeader;

    ws.send(
      JSON.stringify({
        type: 'leaderStatus',
        id: connectedId,
        content: {
          isLeader: isLeader,
          leaderId: currentLeader,
        },
      })
    );
  }

  function handleSetPlaylist(data, ws, connectedId) {
    if (!connectedId) {
      ws.send(JSON.stringify({ type: 'error', message: 'Client not connected to any ID.' }));
      return;
    }

    // Get the participant ID for the requester
    const participantId = Array.from(participantToWs.entries()).find(
      ([_, wsEntry]) => wsEntry === ws
    )?.[0];

    // Check if this participant is the leader
    const currentLeader = sessionLeaders.get(connectedId);

    if (participantId !== currentLeader) {
      ws.send(
        JSON.stringify({
          type: 'error',
          message: 'Only the leader can set the playlist.',
        })
      );
      return;
    }

    // Validate and set the playlist
    if (data.content?.playlist && Array.isArray(data.content.playlist)) {
      sessionPlaylists.set(connectedId, data.content.playlist);

      if (typeof data.content.currentTrackIndex === 'number') {
        sessionCurrentTrackIndex.set(connectedId, data.content.currentTrackIndex);
      } else {
        sessionCurrentTrackIndex.set(connectedId, 0);
      }

      logger.debug(`Playlist set for session ${connectedId}:`, data.content.playlist);

      ws.send(
        JSON.stringify({
          type: 'playlistStatus',
          id: connectedId,
          content: {
            playlist: data.content.playlist,
            currentTrackIndex: sessionCurrentTrackIndex.get(connectedId) || 0,
          },
        })
      );
    } else {
      ws.send(
        JSON.stringify({
          type: 'error',
          message: 'Invalid playlist data.',
        })
      );
    }
  }

  function handleGetPlaylist(data, ws, connectedId) {
    if (!connectedId) {
      ws.send(JSON.stringify({ type: 'error', message: 'Client not connected to any ID.' }));
      return;
    }

    const playlist = sessionPlaylists.get(connectedId) || [];
    const currentIndex = sessionCurrentTrackIndex.get(connectedId) || 0;

    ws.send(
      JSON.stringify({
        type: 'playlistStatus',
        id: connectedId,
        content: {
          playlist: playlist,
          currentTrackIndex: currentIndex,
        },
      })
    );
  }

  function handleTrackEnded(data, ws, connectedId) {
    logger.debug(`[Server] TrackEnded received for session: ${connectedId}`);

    if (!connectedId) {
      logger.warn(`[Server] TrackEnded: No connectedId`);
      ws.send(JSON.stringify({ type: 'error', message: 'Client not connected to any ID.' }));
      return;
    }

    // Get the participant ID for the requester
    const participantId = Array.from(participantToWs.entries()).find(
      ([_, wsEntry]) => wsEntry === ws
    )?.[0];

    logger.debug(`[Server] TrackEnded: Participant ${participantId} in session ${connectedId}`);

    // Check if this participant is the leader
    const currentLeader = sessionLeaders.get(connectedId);

    logger.debug(
      `[Server] TrackEnded: Current leader for session ${connectedId} is ${currentLeader}, participant is ${participantId}`
    );

    if (participantId !== currentLeader) {
      // Not the leader, just ignore or send error
      logger.warn(
        `[Server] TrackEnded: Participant ${participantId} is not leader ${currentLeader}`
      );
      ws.send(
        JSON.stringify({
          type: 'error',
          message: 'Only the leader can handle track ended events.',
        })
      );
      return;
    }

    // Get current playlist and index
    const playlist = sessionPlaylists.get(connectedId) || [];
    let currentIndex = sessionCurrentTrackIndex.get(connectedId) || 0;

    logger.debug(`[Server] TrackEnded: Current playlist for session ${connectedId}:`, playlist);
    logger.debug(`[Server] TrackEnded: Current index BEFORE increment: ${currentIndex}`);

    if (playlist.length === 0) {
      // No playlist, nothing to do
      logger.warn(`[Server] TrackEnded: No playlist for session ${connectedId}`);
      return;
    }

    // Move to next track (or loop to beginning)
    const previousIndex = currentIndex;
    currentIndex = (currentIndex + 1) % playlist.length;
    sessionCurrentTrackIndex.set(connectedId, currentIndex);

    const nextTrackKey = playlist[currentIndex];

    logger.debug(
      `[Track Ended] Session ${connectedId}: Advancing from track ${previousIndex} to ${currentIndex}, next track: ${nextTrackKey}`
    );
    logger.debug(
      `[Track Ended] Session ${connectedId}: Playlist length: ${playlist.length}, current index after update: ${currentIndex}`
    );

    // Broadcast the next track to all participants
    // Note: We only have the track key here, not the full track data.
    // The clients will need to look up the track details locally.
    const subs = subscribers.get(connectedId);
    /* istanbul ignore else -- dead branch: sessionPlaylists and subscribers are created/deleted together, so a non-empty playlist implies subs exists */
    if (subs) {
      subs.forEach((subscriberWs) => {
        if (subscriberWs.readyState === WebSocket.OPEN) {
          subscriberWs.send(
            JSON.stringify({
              type: 'backgroundMusicChange',
              id: connectedId,
              content: {
                trackKey: nextTrackKey,
                isAutoPlay: true,
              },
            })
          );
        }
      });
    } else {
      logger.warn(
        `[Track Ended] Session ${connectedId}: No subscribers to notify about next track`
      );
    }
  }

  function handleRequestStatus(data, ws, connectedId, participantId) {
    if (!connectedId || !data.content?.type) return;

    const { type: statusType, targetParticipantId } = data.content;
    if (!targetParticipantId) return;

    const targetWs = participantToWs.get(targetParticipantId);
    if (targetWs && targetWs.readyState === WebSocket.OPEN && targetWs !== ws) {
      targetWs.send(
        JSON.stringify({
          type: 'statusRequest',
          id: connectedId,
          content: {
            statusType,
            requesterId: participantId,
          },
        })
      );
    }
  }

  function handleStatusResponse(data, ws, connectedId) {
    if (!connectedId || !data.content) return;

    const { statusType, statusData, responderId } = data.content;
    const subs = subscribers.get(connectedId);
    if (subs) {
      subs.forEach((subscriberWs) => {
        if (subscriberWs.readyState === WebSocket.OPEN) {
          subscriberWs.send(
            JSON.stringify({
              type: 'statusResponse',
              id: connectedId,
              content: {
                statusType,
                statusData,
                responderId,
              },
            })
          );
        }
      });
    }
  }

  // If the leaving participant was the session leader, elect the oldest remaining
  // participant as the new leader and notify everyone (leader failover).
  function electNewLeaderIfNeeded(connectedId, leavingParticipantId) {
    if (sessionLeaders.get(connectedId) !== leavingParticipantId) return;

    const participants = sessionParticipants.get(connectedId);
    /* istanbul ignore next -- dead branch: both call sites (close handler guards with if(participants), handleUnsubscribe with participants?.has(...)) guarantee sessionParticipants has the session, so participants is never undefined here */
    const remaining = participants ? Array.from(participants.keys()) : [];

    if (remaining.length === 0) {
      sessionLeaders.delete(connectedId);
      return;
    }

    // Map preserves insertion order → remaining[0] is the oldest participant
    const newLeader = remaining[0];
    sessionLeaders.set(connectedId, newLeader);

    const subs = subscribers.get(connectedId);
    const leaderChangeMsg = JSON.stringify({
      type: 'leaderChange',
      id: connectedId,
      content: { leaderId: newLeader },
    });
    /* istanbul ignore else -- dead branch: subscribers and sessionParticipants are set/deleted together, and both callers already checked the participants map, so subs always exists here */
    if (subs) {
      subs.forEach((subscriberWs) => {
        if (subscriberWs.readyState === WebSocket.OPEN) {
          subscriberWs.send(leaderChangeMsg);
        }
      });
    }

    // Confirm leader status to the new leader directly
    const newLeaderWs = participantToWs.get(newLeader);
    if (newLeaderWs && newLeaderWs.readyState === WebSocket.OPEN) {
      newLeaderWs.send(
        JSON.stringify({
          type: 'leaderStatus',
          id: connectedId,
          content: { isLeader: true, leaderId: newLeader },
        })
      );
    }

    logger.info(
      `Leader failover in session ${connectedId}: ${leavingParticipantId} -> ${newLeader}`
    );
  }

  function handleUnsubscribe(connectedId, participantId) {
    if (!connectedId || !participantId) return;

    participantToWs.delete(participantId);

    const participants = sessionParticipants.get(connectedId);
    if (!participants?.has(participantId)) return;

    participants.delete(participantId);

    const leaveMsg = JSON.stringify({
      type: 'participantLeft',
      participantId: participantId,
    });

    const subs = subscribers.get(connectedId);
    /* istanbul ignore else -- dead branch: participants?.has(participantId) passed above, and subscribers/sessionParticipants are set/deleted together, so subs always exists here */
    if (subs) {
      subs.forEach((subscriberWs) => {
        if (subscriberWs.readyState === WebSocket.OPEN) {
          subscriberWs.send(leaveMsg);
        }
      });
    }

    electNewLeaderIfNeeded(connectedId, participantId);

    logger.debug(`Participant ${participantId} properly left session ${connectedId}`);
  }

  function handleUpdatePseudo(data, ws, connectedId) {
    if (!connectedId || !data.participantId) return;

    const participants = sessionParticipants.get(connectedId);
    if (!participants?.has(data.participantId)) return;

    const participantInfo = participants.get(data.participantId);

    // Update the participant's pseudo
    participantInfo.pseudo = data.pseudo || null;
    participantInfo.isAnonymous = !data.pseudo;
    participants.set(data.participantId, participantInfo);

    // Notify all participants about the pseudo update
    const subs = subscribers.get(connectedId);
    /* istanbul ignore else -- dead branch: participants?.has(data.participantId) passed above, and subscribers/sessionParticipants are set/deleted together, so subs always exists here */
    if (subs) {
      subs.forEach((subscriberWs) => {
        if (subscriberWs.readyState === WebSocket.OPEN) {
          subscriberWs.send(
            JSON.stringify({
              type: 'updatePseudo',
              participantId: data.participantId,
              pseudo: data.pseudo || null,
            })
          );
        }
      });
    }

    logger.debug(
      `Participant ${data.participantId} updated pseudo to: ${data.pseudo || 'Anonymous'}`
    );
  }

  wsServer.on('connection', function connection(ws) {
    let connectedId = null;
    let participantId = null;

    ws.on('message', function incoming(message) {
      try {
        const data = JSON.parse(message);
        // Before subscribe we have no session id — rate limit on the socket itself
        // (a shared "null" key would let all pre-subscribe clients share one bucket)
        const rateKey = connectedId ? `${connectedId}:${participantId}` : ws;

        if (isRateLimited(rateKey)) {
          ws.send(JSON.stringify({ type: 'error', message: 'Rate limit exceeded.' }));
          logger.warn('Rate limit exceeded for client:', rateKey);
          return;
        }

        switch (data.type) {
          case 'subscribe':
            connectedId = data.id;
            participantId = handleSubscribe(data, ws);
            break;

          case 'message':
          case 'ambianceStatusUpdate':
          case 'backgroundMusicChange':
          case 'backgroundMusicVolumeChange':
          case 'backgroundMusicStop':
          case 'playSoundboardSound':
            handleBroadcast(data, ws, connectedId);
            break;

          case 'setLeader':
            handleSetLeader(data, ws, connectedId);
            break;

          case 'getLeaderStatus':
            handleGetLeaderStatus(data, ws, connectedId);
            break;

          case 'setPlaylist':
            handleSetPlaylist(data, ws, connectedId);
            break;

          case 'getPlaylist':
            handleGetPlaylist(data, ws, connectedId);
            break;

          case 'trackEnded':
            handleTrackEnded(data, ws, connectedId);
            break;

          case 'requestStatus':
            handleRequestStatus(data, ws, connectedId, participantId);
            break;

          case 'statusResponse':
            handleStatusResponse(data, ws, connectedId);
            break;

          case 'unsubscribe':
            handleUnsubscribe(connectedId, participantId);
            break;

          case 'ping':
            break;

          case 'updatePseudo':
            handleUpdatePseudo(data, ws, connectedId);
            break;
          default:
            logger.warn('Unknown message type:', data.type);
        }
      } catch (error) {
        logger.error('Error processing message:', error);
      }
    });

    ws.on('close', function () {
      logger.debug('Connection closed');
      if (connectedId && participantId) {
        const subs = subscribers.get(connectedId);
        if (subs) {
          subs.delete(ws);

          // Clean up participant to WebSocket mapping
          participantToWs.delete(participantId);

          // Remove the specific participant
          const participants = sessionParticipants.get(connectedId);
          /* istanbul ignore else -- dead branch: we are inside if(subs), and subscribers/sessionParticipants are set/deleted together, so participants always exists here */
          if (participants) {
            participants.delete(participantId);

            // Notify other clients about the participant leaving
            const leaveMsg = JSON.stringify({
              type: 'participantLeft',
              participantId: participantId,
            });

            subs.forEach((subscriberWs) => {
              if (subscriberWs !== ws && subscriberWs.readyState === WebSocket.OPEN) {
                subscriberWs.send(leaveMsg);
              }
            });

            logger.debug(`Participant ${participantId} left session ${connectedId}`);
          }

          // If the disconnecting client was the leader, hand leadership to the
          // oldest remaining participant so background music keeps flowing
          electNewLeaderIfNeeded(connectedId, participantId);

          if (subs.size === 0) {
            subscribers.delete(connectedId);
            sessionParticipants.delete(connectedId);
            sessionLeaders.delete(connectedId);
            sessionPlaylists.delete(connectedId);
            sessionCurrentTrackIndex.delete(connectedId);
            logger.debug(`No more subscribers for ID: ${connectedId}, ID removed.`);
          }
        }
      }
      // Clean up the rate-limit bucket for pre-subscribe (socket-keyed) clients
      messageTimestamps.delete(ws);
      if (connectedId && participantId) {
        messageTimestamps.delete(`${connectedId}:${participantId}`);
      }
    });
  });

  return wsServer;
}

function _resetStateForTests() {
  subscribers.clear();
  sessionParticipants.clear();
  participantToWs.clear();
  sessionLeaders.clear();
  sessionPlaylists.clear();
  sessionCurrentTrackIndex.clear();
  messageTimestamps.clear();
}

module.exports = { initializeWebSocketServer, wsServer: () => wsServer, _resetStateForTests };

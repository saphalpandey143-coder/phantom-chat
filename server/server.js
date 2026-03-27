/**
 * PHANTOM CHAT - Ephemeral Communication Server
 * Node.js + Express + Socket.IO
 * No database - all state is in-memory only
 * All state cleared on disconnect
 */

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

// ─── In-Memory State ───────────────────────────────────────────────────────────
// No persistence. Everything lives here and dies on disconnect.
const onlineUsers = new Map();   // socketId → username
const groups = new Map();        // groupName → Set of socketIds

// ─── Serve Static Client Files ─────────────────────────────────────────────────
app.use(express.static(path.join(__dirname, '../client')));

// ─── Socket.IO Connection Handler ─────────────────────────────────────────────
io.on('connection', (socket) => {
  console.log(`[+] Socket connected: ${socket.id}`);

  // ── JOIN: User registers a username ──────────────────────────────────────────
  socket.on('join', (username) => {
    // Check if username already taken
    const taken = [...onlineUsers.values()].includes(username);
    if (taken) {
      socket.emit('join_error', 'Username already taken. Choose another.');
      return;
    }

    onlineUsers.set(socket.id, username);
    socket.emit('join_success', username);

    // Broadcast updated user list to all
    broadcastUserList();
    console.log(`[+] ${username} joined`);
  });

  // ── DIRECT MESSAGE ────────────────────────────────────────────────────────────
  // Messages are NOT stored - fire and forget
  socket.on('direct_message', ({ to, message }) => {
    const fromUsername = onlineUsers.get(socket.id);
    if (!fromUsername) return;

    // Find recipient socket id
    const toSocketId = [...onlineUsers.entries()]
      .find(([, name]) => name === to)?.[0];

    if (toSocketId) {
      io.to(toSocketId).emit('direct_message', {
        from: fromUsername,
        message,
        timestamp: Date.now()
      });
    }
    // If offline, message is silently dropped (ephemeral by design)
  });

  // ── GROUP: Create or Join a Room ─────────────────────────────────────────────
  socket.on('join_group', (groupName) => {
    const username = onlineUsers.get(socket.id);
    if (!username) return;

    if (!groups.has(groupName)) {
      groups.set(groupName, new Set());
    }

    groups.get(groupName).add(socket.id);
    socket.join(groupName);

    // Notify group members
    io.to(groupName).emit('group_user_joined', {
      groupName,
      username,
      members: getGroupMembers(groupName)
    });
  });

  // ── GROUP MESSAGE ─────────────────────────────────────────────────────────────
  socket.on('group_message', ({ groupName, message }) => {
    const username = onlineUsers.get(socket.id);
    if (!username) return;

    io.to(groupName).emit('group_message', {
      from: username,
      message,
      groupName,
      timestamp: Date.now()
    });
  });

  // ── LEAVE GROUP ───────────────────────────────────────────────────────────────
  socket.on('leave_group', (groupName) => {
    leaveGroup(socket, groupName);
  });

  // ── WEBRTC SIGNALING ──────────────────────────────────────────────────────────
  // All signaling is relayed via Socket.IO - no data stored

  // Initiate a call
  socket.on('call_user', ({ to, offer, callType }) => {
    const fromUsername = onlineUsers.get(socket.id);
    const toSocketId = [...onlineUsers.entries()]
      .find(([, name]) => name === to)?.[0];

    if (toSocketId) {
      io.to(toSocketId).emit('incoming_call', {
        from: fromUsername,
        offer,
        callType // 'audio' or 'video'
      });
    }
  });

  // Accept call - send answer back
  socket.on('call_answer', ({ to, answer }) => {
    const toSocketId = [...onlineUsers.entries()]
      .find(([, name]) => name === to)?.[0];

    if (toSocketId) {
      io.to(toSocketId).emit('call_answered', { answer });
    }
  });

  // Reject call
  socket.on('call_reject', ({ to }) => {
    const toSocketId = [...onlineUsers.entries()]
      .find(([, name]) => name === to)?.[0];

    if (toSocketId) {
      io.to(toSocketId).emit('call_rejected');
    }
  });

  // ICE Candidate exchange
  socket.on('ice_candidate', ({ to, candidate }) => {
    const toSocketId = [...onlineUsers.entries()]
      .find(([, name]) => name === to)?.[0];

    if (toSocketId) {
      io.to(toSocketId).emit('ice_candidate', { candidate });
    }
  });

  // End call
  socket.on('call_end', ({ to }) => {
    const toSocketId = [...onlineUsers.entries()]
      .find(([, name]) => name === to)?.[0];

    if (toSocketId) {
      io.to(toSocketId).emit('call_ended');
    }
  });

  // ── GROUP WEBRTC SIGNALING ────────────────────────────────────────────────────
  socket.on('group_call_offer', ({ groupName, to, offer }) => {
    const fromUsername = onlineUsers.get(socket.id);
    const toSocketId = [...onlineUsers.entries()]
      .find(([, name]) => name === to)?.[0];

    if (toSocketId) {
      io.to(toSocketId).emit('group_call_offer', {
        from: fromUsername,
        offer,
        groupName
      });
    }
  });

  socket.on('group_call_answer', ({ to, answer }) => {
    const fromUsername = onlineUsers.get(socket.id);
    const toSocketId = [...onlineUsers.entries()]
      .find(([, name]) => name === to)?.[0];

    if (toSocketId) {
      io.to(toSocketId).emit('group_call_answer', {
        from: fromUsername,
        answer
      });
    }
  });

  socket.on('group_ice_candidate', ({ to, candidate }) => {
    const fromUsername = onlineUsers.get(socket.id);
    const toSocketId = [...onlineUsers.entries()]
      .find(([, name]) => name === to)?.[0];

    if (toSocketId) {
      io.to(toSocketId).emit('group_ice_candidate', {
        from: fromUsername,
        candidate
      });
    }
  });

  // ── DISCONNECT: Clear all state for this user ─────────────────────────────────
  socket.on('disconnect', () => {
    const username = onlineUsers.get(socket.id);
    if (username) {
      console.log(`[-] ${username} disconnected`);

      // Remove from all groups
      groups.forEach((members, groupName) => {
        if (members.has(socket.id)) {
          leaveGroup(socket, groupName);
        }
      });

      // Remove from online users
      onlineUsers.delete(socket.id);
      broadcastUserList();
    }
  });

  // ─── Helpers ──────────────────────────────────────────────────────────────────

  function broadcastUserList() {
    const users = [...onlineUsers.values()];
    io.emit('user_list', users);
  }

  function getGroupMembers(groupName) {
    const group = groups.get(groupName);
    if (!group) return [];
    return [...group].map(id => onlineUsers.get(id)).filter(Boolean);
  }

  function leaveGroup(sock, groupName) {
    const username = onlineUsers.get(sock.id);
    const group = groups.get(groupName);
    if (!group) return;

    group.delete(sock.id);
    sock.leave(groupName);

    if (group.size === 0) {
      groups.delete(groupName);
    } else {
      io.to(groupName).emit('group_user_left', {
        groupName,
        username,
        members: getGroupMembers(groupName)
      });
    }
  }
});

// ─── Start Server ──────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🔮 Phantom Chat server running on http://localhost:${PORT}`);
});

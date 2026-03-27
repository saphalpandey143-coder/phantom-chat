/**
 * PHANTOM CHAT — Client App
 * Vanilla JS | Socket.IO | WebRTC
 * No frameworks. No persistence. Privacy-first.
 */

// ─── Socket Connection ────────────────────────────────────────────────────────
const socket = io();

// ─── App State ────────────────────────────────────────────────────────────────
const state = {
  myUsername: null,
  onlineUsers: [],
  currentChat: null,       // { type: 'direct'|'group', name: string }
  groups: [],
  myGroups: new Set(),
  // WebRTC
  peerConnection: null,
  localStream: null,
  currentCallPeer: null,
  callType: null,          // 'audio' | 'video'
  isMuted: false,
  isCamOff: false,
  // Group WebRTC: peer → RTCPeerConnection map
  groupPeers: new Map(),
};

// ─── WebRTC Config ─────────────────────────────────────────────────────────────
const RTC_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    // TURN server placeholder (Coturn-compatible)
    // {
    //   urls: 'turn:your.turn.server:3478',
    //   username: 'phantom',
    //   credential: 'secret'
    // }
  ]
};

// ─── DOM Refs ─────────────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);

const screens = {
  login: $('screen-login'),
  dashboard: $('screen-dashboard'),
};

// ─── Particle Background ──────────────────────────────────────────────────────
function initParticles() {
  const container = $('particles');
  for (let i = 0; i < 40; i++) {
    const p = document.createElement('div');
    p.className = 'particle';
    p.style.cssText = `
      left: ${Math.random() * 100}%;
      top: ${Math.random() * 100}%;
      --dur: ${4 + Math.random() * 8}s;
      --delay: ${Math.random() * 6}s;
      width: ${1 + Math.random() * 2}px;
      height: ${1 + Math.random() * 2}px;
      background: ${Math.random() > 0.5 ? '#00ffe5' : '#bf00ff'};
    `;
    container.appendChild(p);
  }
}
initParticles();

// ─── Screen Navigation ─────────────────────────────────────────────────────────
function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[name].classList.add('active');
}

// ═══════════════════════════════════════════════════════════════════════════════
// LOGIN
// ═══════════════════════════════════════════════════════════════════════════════

$('join-btn').addEventListener('click', doJoin);
$('username-input').addEventListener('keydown', e => { if (e.key === 'Enter') doJoin(); });

function doJoin() {
  const username = $('username-input').value.trim();
  if (!username) { showLoginError('Please enter a username.'); return; }
  if (username.length < 2) { showLoginError('Username must be at least 2 characters.'); return; }
  socket.emit('join', username);
}

function showLoginError(msg) {
  $('login-error').textContent = msg;
  setTimeout(() => $('login-error').textContent = '', 3000);
}

// ─── Join Success ─────────────────────────────────────────────────────────────
socket.on('join_success', (username) => {
  state.myUsername = username;
  $('my-username-display').textContent = username;
  $('my-avatar-letter').textContent = username[0].toUpperCase();
  showScreen('dashboard');
});

socket.on('join_error', (msg) => {
  showLoginError(msg);
});

// ═══════════════════════════════════════════════════════════════════════════════
// USER LIST
// ═══════════════════════════════════════════════════════════════════════════════

socket.on('user_list', (users) => {
  state.onlineUsers = users.filter(u => u !== state.myUsername);
  renderUserList();
});

function renderUserList() {
  const list = $('user-list');
  list.innerHTML = '';

  if (state.onlineUsers.length === 0) {
    list.innerHTML = '<li style="color:var(--text-muted);font-size:0.8rem;padding:12px;text-align:center;">No other users online</li>';
    return;
  }

  state.onlineUsers.forEach(username => {
    const li = document.createElement('li');
    if (state.currentChat?.type === 'direct' && state.currentChat.name === username) {
      li.classList.add('active-chat');
    }
    li.innerHTML = `
      <div class="u-avatar">${username[0].toUpperCase()}</div>
      <span class="u-name">${username}</span>
      <span class="u-dot"></span>
    `;
    li.addEventListener('click', () => openDirectChat(username));
    list.appendChild(li);
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// DIRECT CHAT
// ═══════════════════════════════════════════════════════════════════════════════

function openDirectChat(username) {
  state.currentChat = { type: 'direct', name: username };
  renderUserList(); // Update active state

  const main = document.querySelector('.main-area');
  const welcome = $('welcome-screen');
  if (welcome) welcome.remove();

  // Remove existing chat view
  const existing = document.getElementById('chat-view') || document.getElementById('group-view');
  if (existing) existing.remove();

  // Clone template
  const tpl = document.getElementById('chat-template').content.cloneNode(true);
  main.appendChild(tpl);

  // Set header info
  document.querySelector('.chat-peer-name').textContent = username;
  document.querySelector('.chat-peer-letter').textContent = username[0].toUpperCase();

  // Send message
  const msgInput = $('msg-input');
  $('send-btn').addEventListener('click', sendDirectMessage);
  msgInput.addEventListener('keydown', e => { if (e.key === 'Enter') sendDirectMessage(); });

  // Call buttons
  $('audio-call-btn').addEventListener('click', () => startCall(username, 'audio'));
  $('video-call-btn').addEventListener('click', () => startCall(username, 'video'));

  msgInput.focus();
}

function sendDirectMessage() {
  const input = $('msg-input');
  const text = input.value.trim();
  if (!text || !state.currentChat) return;

  socket.emit('direct_message', { to: state.currentChat.name, message: text });

  // Show own message immediately
  appendMessage('messages-area', {
    text,
    sent: true,
    time: now()
  });

  input.value = '';
}

// Receive direct message
socket.on('direct_message', ({ from, message, timestamp }) => {
  // If this chat is open
  if (state.currentChat?.type === 'direct' && state.currentChat.name === from) {
    appendMessage('messages-area', {
      text: message,
      sent: false,
      sender: from,
      time: formatTime(timestamp)
    });
  } else {
    // Flash notification
    showNotification(`💬 ${from}: ${message.slice(0, 40)}`);
  }
});

// ═══════════════════════════════════════════════════════════════════════════════
// GROUP CHAT
// ═══════════════════════════════════════════════════════════════════════════════

$('create-group-btn').addEventListener('click', createOrJoinGroup);
$('group-name-input').addEventListener('keydown', e => { if (e.key === 'Enter') createOrJoinGroup(); });

function createOrJoinGroup() {
  const name = $('group-name-input').value.trim();
  if (!name) return;
  $('group-name-input').value = '';
  joinGroup(name);
}

function joinGroup(groupName) {
  socket.emit('join_group', groupName);
  state.myGroups.add(groupName);

  // Add to sidebar list if not there
  if (!document.querySelector(`[data-group="${groupName}"]`)) {
    addGroupToSidebar(groupName, [state.myUsername]);
  }
}

function addGroupToSidebar(groupName, members) {
  const list = $('group-list');
  // Remove placeholder
  const empty = list.querySelector('.empty-groups');
  if (empty) empty.remove();

  const li = document.createElement('li');
  li.dataset.group = groupName;
  li.innerHTML = `
    <div class="u-avatar" style="border-color:var(--neon-purple);color:var(--neon-purple);">🔮</div>
    <span class="u-name">${groupName}</span>
  `;
  li.addEventListener('click', () => openGroupChat(groupName));
  list.appendChild(li);
}

socket.on('group_user_joined', ({ groupName, username, members }) => {
  // Update member display if in this group chat
  const memberDisplay = document.querySelector('.group-members-display');
  if (state.currentChat?.type === 'group' && state.currentChat.name === groupName && memberDisplay) {
    memberDisplay.textContent = members.join(', ');
  }
  if (state.currentChat?.type === 'group' && state.currentChat.name === groupName) {
    appendMessage('group-messages-area', {
      text: `${username} joined the room`,
      system: true
    });
  }
});

socket.on('group_user_left', ({ groupName, username, members }) => {
  const memberDisplay = document.querySelector('.group-members-display');
  if (state.currentChat?.type === 'group' && state.currentChat.name === groupName && memberDisplay) {
    memberDisplay.textContent = members.join(', ');
  }
  if (state.currentChat?.type === 'group' && state.currentChat.name === groupName) {
    appendMessage('group-messages-area', {
      text: `${username} left the room`,
      system: true
    });
  }
});

function openGroupChat(groupName) {
  state.currentChat = { type: 'group', name: groupName };

  const main = document.querySelector('.main-area');
  const welcome = $('welcome-screen');
  if (welcome) welcome.remove();

  const existing = document.getElementById('chat-view') || document.getElementById('group-view');
  if (existing) existing.remove();

  const tpl = document.getElementById('group-template').content.cloneNode(true);
  main.appendChild(tpl);

  document.querySelector('.group-room-name').textContent = groupName;

  // Send message
  const input = $('group-msg-input');
  $('group-send-btn').addEventListener('click', sendGroupMessage);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') sendGroupMessage(); });

  $('leave-group-btn').addEventListener('click', () => leaveGroup(groupName));
  $('group-call-btn').addEventListener('click', () => startGroupCall(groupName));

  input.focus();
}

function sendGroupMessage() {
  const input = $('group-msg-input');
  const text = input.value.trim();
  if (!text || !state.currentChat) return;

  socket.emit('group_message', { groupName: state.currentChat.name, message: text });

  appendMessage('group-messages-area', {
    text,
    sent: true,
    time: now()
  });

  input.value = '';
}

socket.on('group_message', ({ from, message, groupName, timestamp }) => {
  if (state.currentChat?.type === 'group' && state.currentChat.name === groupName) {
    appendMessage('group-messages-area', {
      text: message,
      sent: false,
      sender: from,
      time: formatTime(timestamp)
    });
  } else {
    showNotification(`🔮 [${groupName}] ${from}: ${message.slice(0, 30)}`);
  }
});

function leaveGroup(groupName) {
  socket.emit('leave_group', groupName);
  state.myGroups.delete(groupName);

  // Remove from sidebar
  const li = document.querySelector(`[data-group="${groupName}"]`);
  if (li) li.remove();

  // Clear main area
  const existing = document.getElementById('group-view');
  if (existing) existing.remove();

  state.currentChat = null;
  const main = document.querySelector('.main-area');
  main.innerHTML = `
    <div class="welcome-screen" id="welcome-screen">
      <div class="welcome-icon">◈</div>
      <h2>Select a contact or group</h2>
      <p>Messages vanish on disconnect. No logs. No history.</p>
    </div>`;
}

// ═══════════════════════════════════════════════════════════════════════════════
// SIDEBAR TABS
// ═══════════════════════════════════════════════════════════════════════════════

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    btn.classList.add('active');
    $(`tab-${btn.dataset.tab}`).classList.add('active');
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// WEBRTC — 1-on-1 CALLS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Start a call to a peer
 * @param {string} username - peer username
 * @param {string} type - 'audio' | 'video'
 */
async function startCall(username, type) {
  state.currentCallPeer = username;
  state.callType = type;

  try {
    // Get local media stream
    state.localStream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: type === 'video'
    });

    showCallOverlay(username, 'Calling...', type);
    $('local-video').srcObject = state.localStream;

    // Create RTCPeerConnection
    state.peerConnection = createPeerConnection(username);

    // Add local tracks
    state.localStream.getTracks().forEach(track => {
      state.peerConnection.addTrack(track, state.localStream);
    });

    // Create and send offer
    const offer = await state.peerConnection.createOffer();
    await state.peerConnection.setLocalDescription(offer);

    socket.emit('call_user', { to: username, offer, callType: type });
  } catch (err) {
    console.error('Call error:', err);
    alert('Could not access camera/microphone.');
  }
}

/**
 * Create a new RTCPeerConnection with ICE handlers
 */
function createPeerConnection(peerUsername) {
  const pc = new RTCPeerConnection(RTC_CONFIG);

  // Send ICE candidates to peer via signaling server
  pc.onicecandidate = ({ candidate }) => {
    if (candidate) {
      socket.emit('ice_candidate', { to: peerUsername, candidate });
    }
  };

  // Receive remote stream
  pc.ontrack = ({ streams }) => {
    $('remote-video').srcObject = streams[0];
  };

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
      endCall();
    }
  };

  return pc;
}

// ── Incoming Call ─────────────────────────────────────────────────────────────
socket.on('incoming_call', async ({ from, offer, callType }) => {
  state.currentCallPeer = from;
  state.callType = callType;

  // Show incoming call toast
  $('toast-caller-name').textContent = from;
  $('toast-call-type').textContent = callType === 'video' ? '📹 Video Call' : '📞 Audio Call';
  $('incoming-call-toast').classList.remove('hidden');

  // Store offer for when user accepts
  state._pendingOffer = offer;
});

$('accept-call-btn').addEventListener('click', async () => {
  $('incoming-call-toast').classList.add('hidden');
  await acceptCall();
});

$('reject-call-btn').addEventListener('click', () => {
  $('incoming-call-toast').classList.add('hidden');
  socket.emit('call_reject', { to: state.currentCallPeer });
  state.currentCallPeer = null;
  state._pendingOffer = null;
});

async function acceptCall() {
  try {
    state.localStream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: state.callType === 'video'
    });

    showCallOverlay(state.currentCallPeer, 'Connected', state.callType);
    $('local-video').srcObject = state.localStream;

    state.peerConnection = createPeerConnection(state.currentCallPeer);

    state.localStream.getTracks().forEach(track => {
      state.peerConnection.addTrack(track, state.localStream);
    });

    await state.peerConnection.setRemoteDescription(state._pendingOffer);
    const answer = await state.peerConnection.createAnswer();
    await state.peerConnection.setLocalDescription(answer);

    socket.emit('call_answer', { to: state.currentCallPeer, answer });
  } catch (err) {
    console.error('Accept call error:', err);
  }
}

// ── Signaling responses ───────────────────────────────────────────────────────
socket.on('call_answered', async ({ answer }) => {
  if (state.peerConnection) {
    await state.peerConnection.setRemoteDescription(answer);
    $('call-status-label').textContent = 'CONNECTED';
  }
});

socket.on('call_rejected', () => {
  endCall();
  showNotification('❌ Call rejected.');
});

socket.on('ice_candidate', async ({ candidate }) => {
  if (state.peerConnection && candidate) {
    await state.peerConnection.addIceCandidate(candidate);
  }
});

socket.on('call_ended', () => {
  endCall();
});

// ── Call Controls ─────────────────────────────────────────────────────────────
$('end-call-btn').addEventListener('click', () => {
  socket.emit('call_end', { to: state.currentCallPeer });
  endCall();
});

$('mute-btn').addEventListener('click', () => {
  state.isMuted = !state.isMuted;
  if (state.localStream) {
    state.localStream.getAudioTracks().forEach(t => t.enabled = !state.isMuted);
  }
  $('mute-btn').textContent = state.isMuted ? '🔇' : '🎤';
  $('mute-btn').classList.toggle('muted', state.isMuted);
});

$('cam-btn').addEventListener('click', () => {
  state.isCamOff = !state.isCamOff;
  if (state.localStream) {
    state.localStream.getVideoTracks().forEach(t => t.enabled = !state.isCamOff);
  }
  $('cam-btn').textContent = state.isCamOff ? '🚫' : '📷';
  $('cam-btn').classList.toggle('muted', state.isCamOff);
});

function endCall() {
  if (state.peerConnection) {
    state.peerConnection.close();
    state.peerConnection = null;
  }
  if (state.localStream) {
    state.localStream.getTracks().forEach(t => t.stop());
    state.localStream = null;
  }
  $('call-overlay').classList.add('hidden');
  $('local-video').srcObject = null;
  $('remote-video').srcObject = null;
  state.currentCallPeer = null;
  state.isMuted = false;
  state.isCamOff = false;
}

function showCallOverlay(peerName, status, type) {
  $('call-peer-name').textContent = peerName;
  $('call-status-label').textContent = status.toUpperCase();
  $('video-grid').style.display = type === 'audio' ? 'none' : 'flex';
  $('call-overlay').classList.remove('hidden');
}

// ═══════════════════════════════════════════════════════════════════════════════
// GROUP WEBRTC (Mesh, max 4 users)
// Each peer connects directly to every other peer in the group
// Future: replace with SFU (Mediasoup/Jitsi) for scalability
// ═══════════════════════════════════════════════════════════════════════════════

async function startGroupCall(groupName) {
  try {
    state.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
    $('local-video').srcObject = state.localStream;
    showCallOverlay(groupName, 'Group Call', 'video');

    // Signal each group member
    socket.emit('group_call_start', { groupName });
  } catch (err) {
    console.error('Group call error:', err);
    alert('Could not access camera/microphone.');
  }
}

async function createGroupPeerConnection(peerUsername) {
  const pc = new RTCPeerConnection(RTC_CONFIG);

  if (state.localStream) {
    state.localStream.getTracks().forEach(track => {
      pc.addTrack(track, state.localStream);
    });
  }

  pc.onicecandidate = ({ candidate }) => {
    if (candidate) {
      socket.emit('group_ice_candidate', { to: peerUsername, candidate });
    }
  };

  pc.ontrack = ({ streams }) => {
    // For mesh: create video element per peer
    let vid = document.getElementById(`peer-vid-${peerUsername}`);
    if (!vid) {
      vid = document.createElement('video');
      vid.id = `peer-vid-${peerUsername}`;
      vid.autoplay = true; vid.playsinline = true;
      const wrap = document.createElement('div');
      wrap.className = 'video-wrap';
      wrap.appendChild(vid);
      const label = document.createElement('div');
      label.className = 'video-label'; label.textContent = peerUsername;
      wrap.appendChild(label);
      $('video-grid').appendChild(wrap);
    }
    vid.srcObject = streams[0];
  };

  state.groupPeers.set(peerUsername, pc);
  return pc;
}

socket.on('group_call_offer', async ({ from, offer }) => {
  const pc = await createGroupPeerConnection(from);
  await pc.setRemoteDescription(offer);
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  socket.emit('group_call_answer', { to: from, answer });
});

socket.on('group_call_answer', async ({ from, answer }) => {
  const pc = state.groupPeers.get(from);
  if (pc) await pc.setRemoteDescription(answer);
});

socket.on('group_ice_candidate', async ({ from, candidate }) => {
  const pc = state.groupPeers.get(from);
  if (pc && candidate) await pc.addIceCandidate(candidate);
});

// ═══════════════════════════════════════════════════════════════════════════════
// LOGOUT
// ═══════════════════════════════════════════════════════════════════════════════

$('logout-btn').addEventListener('click', () => {
  endCall();
  socket.disconnect();
  state.myUsername = null;
  state.currentChat = null;
  state.onlineUsers = [];
  state.myGroups.clear();
  $('username-input').value = '';
  $('user-list').innerHTML = '';
  $('group-list').innerHTML = '';
  const main = document.querySelector('.main-area');
  if (main) main.innerHTML = `
    <div class="welcome-screen" id="welcome-screen">
      <div class="welcome-icon">◈</div>
      <h2>Select a contact or group</h2>
      <p>Messages vanish on disconnect. No logs. No history.</p>
    </div>`;
  showScreen('login');
  // Reconnect socket for next login
  socket.connect();
});

// ═══════════════════════════════════════════════════════════════════════════════
// UTILITIES
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Append a message bubble to a messages container
 */
function appendMessage(containerId, { text, sent, sender, time, system }) {
  const area = $(containerId);
  if (!area) return;

  if (system) {
    const div = document.createElement('div');
    div.className = 'msg-notice';
    div.textContent = text;
    area.appendChild(div);
    area.scrollTop = area.scrollHeight;
    return;
  }

  const bubble = document.createElement('div');
  bubble.className = `msg-bubble ${sent ? 'sent' : 'received'}`;

  let html = '';
  if (!sent && sender) {
    html += `<div class="msg-sender">${sender}</div>`;
  }
  html += `<div class="msg-text">${escapeHTML(text)}</div>`;
  html += `<div class="msg-time">${time || now()}</div>`;
  bubble.innerHTML = html;

  area.appendChild(bubble);
  area.scrollTop = area.scrollHeight;
}

/**
 * Show a temporary notification banner
 */
function showNotification(text) {
  const notif = document.createElement('div');
  notif.style.cssText = `
    position:fixed; top:16px; left:50%; transform:translateX(-50%);
    background:var(--bg-card); border:1px solid var(--neon-cyan);
    color:var(--text-primary); padding:10px 20px; border-radius:20px;
    font-size:0.85rem; z-index:9999; white-space:nowrap;
    box-shadow:0 0 20px rgba(0,255,229,0.2);
    animation: msgIn 0.3s ease-out;
  `;
  notif.textContent = text;
  document.body.appendChild(notif);
  setTimeout(() => notif.remove(), 3000);
}

function escapeHTML(str) {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

function now() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

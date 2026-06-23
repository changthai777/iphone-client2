const connectScreen = document.getElementById('connectScreen');
const screenView = document.getElementById('screenView');
const codeInput = document.getElementById('codeInput');
const pinInput = document.getElementById('pinInput');
const rememberCheck = document.getElementById('rememberCheck');
const connectBtn = document.getElementById('connectBtn');
const connError = document.getElementById('connError');
const remoteVideo = document.getElementById('remoteVideo');
const videoWrap = document.getElementById('videoWrap');
const cursorDot = document.getElementById('cursorDot');
const statusBar = document.getElementById('statusBar');
const hiddenInput = document.getElementById('hiddenInput');
const extraPanel = document.getElementById('extraPanel');
const monitorSelect = document.getElementById('monitorSelect');
const fileInput = document.getElementById('fileInput');
const fileStatus = document.getElementById('fileStatus');

let peer = null;
let dataConn = null;

// ----- โหลดโค้ด/PIN ที่จำไว้ (ถ้ามี) เพื่อให้ใช้งานง่ายขึ้น -----
(function restoreSaved() {
  const saved = localStorage.getItem('rc_saved');
  if (saved) {
    try {
      const { code, pin } = JSON.parse(saved);
      codeInput.value = code || '';
      pinInput.value = pin || '';
      rememberCheck.checked = true;
    } catch (e) {}
  }
})();

function myRandomId() {
  return 'iphone-' + Math.floor(Math.random() * 1000000);
}

connectBtn.addEventListener('click', () => {
  const code = codeInput.value.trim();
  const pin = pinInput.value.trim();
  if (code.length !== 6) {
    connError.textContent = 'กรุณาใส่โค้ด 6 หลักให้ถูกต้อง';
    return;
  }
  if (pin.length === 0) {
    connError.textContent = 'กรุณาใส่ PIN';
    return;
  }
  if (rememberCheck.checked) {
    localStorage.setItem('rc_saved', JSON.stringify({ code, pin }));
  } else {
    localStorage.removeItem('rc_saved');
  }
  connectToAgent(code, pin);
});

function connectToAgent(agentId, pin) {
  connError.textContent = 'กำลังเชื่อมต่อ...';
  peer = new Peer(myRandomId(), { debug: 1 });

  peer.on('open', () => {
    dataConn = peer.connect(agentId, { reliable: true });

    dataConn.on('open', () => {
      connError.textContent = 'กำลังยืนยัน PIN...';
      dataConn.send({ type: 'auth', pin });
    });

    dataConn.on('data', handleAgentData);

    dataConn.on('error', (err) => {
      connError.textContent = 'เชื่อมต่อไม่สำเร็จ: ' + err;
    });

    dataConn.on('close', () => {
      statusBar.textContent = '⚠️ การเชื่อมต่อหลุด';
    });
  });

  peer.on('call', (call) => {
    call.answer();
    call.on('stream', (remoteStream) => {
      remoteVideo.srcObject = remoteStream;
    });
  });

  peer.on('error', (err) => {
    connError.textContent = 'เกิดข้อผิดพลาด: ' + err.type;
  });
}

function handleAgentData(msg) {
  if (!msg || !msg.type) return;
  switch (msg.type) {
    case 'auth-result':
      if (msg.ok) {
        connError.textContent = '';
        showScreenView();
      } else if (msg.locked) {
        connError.textContent = 'ใส่ PIN ผิดหลายครั้ง — กรุณารออีก 1 นาทีแล้วลองใหม่';
        dataConn.close(); peer.destroy();
      } else {
        connError.textContent = 'PIN ไม่ถูกต้อง — กรุณาลองใหม่';
        dataConn.close(); peer.destroy();
      }
      break;
    case 'monitor-list':
      monitorSelect.innerHTML = '';
      msg.sources.forEach((s) => {
        const opt = document.createElement('option');
        opt.value = s.id;
        opt.textContent = s.name;
        monitorSelect.appendChild(opt);
      });
      break;
    case 'clipboard-data':
      navigator.clipboard.writeText(msg.text || '').then(() => {
        statusBar.textContent = '📋 คัดลอกข้อความจาก PC แล้ว (วางได้เลย)';
        setTimeout(() => statusBar.textContent = 'เชื่อมต่อแล้ว', 2000);
      }).catch(() => {
        statusBar.textContent = '⚠️ คัดลอกอัตโนมัติไม่ได้ (สิทธิ์ clipboard)';
      });
      break;
  }
}

function showScreenView() {
  connectScreen.style.display = 'none';
  screenView.style.display = 'block';
}

function sendEvent(payload) {
  if (dataConn && dataConn.open) {
    dataConn.send(payload);
  }
}

// ----- แปลงพิกัด touch บนจอ iPhone -> สัดส่วน 0..1 บนวิดีโอ -----
function getNormalizedCoords(touch) {
  const rect = remoteVideo.getBoundingClientRect();
  let x = (touch.clientX - rect.left) / rect.width;
  let y = (touch.clientY - rect.top) / rect.height;
  x = Math.min(Math.max(x, 0), 1);
  y = Math.min(Math.max(y, 0), 1);
  return { x, y };
}

function showCursor(x, y) {
  const rect = remoteVideo.getBoundingClientRect();
  cursorDot.style.left = (rect.left + x * rect.width) + 'px';
  cursorDot.style.top = (rect.top + y * rect.height) + 'px';
  cursorDot.style.display = 'block';
}

// ----- Touch: 1 นิ้ว = คลิก/ลาก, 2 นิ้ว = scroll หรือ pinch zoom -----
let touchState = { startX: 0, startY: 0, startTime: 0, moved: false, isDragging: false };
let zoomLevel = 1;
let lastPinchDist = null;
let lastTwoFingerY = null;

function distance(t1, t2) {
  return Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
}

videoWrap.addEventListener('touchstart', (e) => {
  if (e.touches.length === 2) {
    lastPinchDist = distance(e.touches[0], e.touches[1]);
    lastTwoFingerY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
    return;
  }
  const t = e.touches[0];
  const { x, y } = getNormalizedCoords(t);
  touchState.startX = t.clientX;
  touchState.startY = t.clientY;
  touchState.startTime = Date.now();
  touchState.moved = false;
  touchState.isDragging = false;
  showCursor(x, y);
}, { passive: true });

videoWrap.addEventListener('touchmove', (e) => {
  if (e.touches.length === 2) {
    const newDist = distance(e.touches[0], e.touches[1]);
    const distDelta = newDist - lastPinchDist;

    if (Math.abs(distDelta) > 6) {
      // pinch zoom
      zoomLevel = Math.min(Math.max(zoomLevel + distDelta * 0.003, 1), 3);
      remoteVideo.style.transform = `scale(${zoomLevel})`;
      lastPinchDist = newDist;
    } else {
      // two-finger pan = scroll
      const avgY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      const dy = avgY - lastTwoFingerY;
      sendEvent({ type: 'scroll', dx: 0, dy: -Math.round(dy) });
      lastTwoFingerY = avgY;
    }
    return;
  }

  const t = e.touches[0];
  const dx = t.clientX - touchState.startX;
  const dy = t.clientY - touchState.startY;
  const { x, y } = getNormalizedCoords(t);
  showCursor(x, y);

  if (!touchState.moved && Math.hypot(dx, dy) > 8) {
    touchState.moved = true;
    touchState.isDragging = true;
    sendEvent({ type: 'mousedown', x, y, button: 'left' });
  }
  if (touchState.isDragging) {
    sendEvent({ type: 'move', x, y });
  }
}, { passive: true });

videoWrap.addEventListener('touchend', (e) => {
  lastPinchDist = null;
  lastTwoFingerY = null;
  if (e.touches.length > 0) return; // ยังมีนิ้วเหลืออยู่ (กรณีปล่อยนิ้วไม่พร้อมกัน)

  const t = e.changedTouches[0];
  const { x, y } = getNormalizedCoords(t);
  cursorDot.style.display = 'none';

  if (touchState.isDragging) {
    sendEvent({ type: 'mouseup', x, y, button: 'left' });
  } else {
    const elapsed = Date.now() - touchState.startTime;
    if (elapsed < 400) {
      sendEvent({ type: 'click', x, y, button: 'left' });
    }
  }
  touchState.isDragging = false;
  touchState.moved = false;
}, { passive: true });

// ----- toolbar หลัก -----
document.getElementById('btnKeyboard').addEventListener('click', () => {
  hiddenInput.value = '';
  hiddenInput.focus();
});
document.getElementById('btnEsc').addEventListener('click', () => sendEvent({ type: 'keytap', key: 'escape' }));
document.getElementById('btnEnter').addEventListener('click', () => sendEvent({ type: 'keytap', key: 'enter' }));
document.getElementById('btnRightClick').addEventListener('click', () => sendEvent({ type: 'click', x: 0.5, y: 0.5, button: 'right' }));
document.getElementById('btnMore').addEventListener('click', () => extraPanel.classList.toggle('show'));
document.getElementById('btnShutdown').addEventListener('click', () => {
  if (confirm('ยืนยันปิดเครื่อง PC?\n\n(เครื่องจะปิดใน 5 วินาที)')) {
    sendEvent({ type: 'power', action: 'shutdown' });
    statusBar.textContent = '⏻ กำลังปิดเครื่อง... (5 วินาที)';
  }
});
document.getElementById('btnDisconnect').addEventListener('click', () => {
  if (dataConn) dataConn.close();
  if (peer) peer.destroy();
  location.reload();
});

// ----- แผงเพิ่มเติม: จอภาพ -----
monitorSelect.addEventListener('change', () => {
  sendEvent({ type: 'switch-monitor', sourceId: monitorSelect.value });
});

// ----- แผงเพิ่มเติม: คุณภาพ -----
document.getElementById('btnQualityHigh').addEventListener('click', () => sendEvent({ type: 'set-quality', quality: 'high' }));
document.getElementById('btnQualityLow').addEventListener('click', () => sendEvent({ type: 'set-quality', quality: 'low' }));

// ----- แผงเพิ่มเติม: clipboard -----
document.getElementById('btnClipboardFromPC').addEventListener('click', () => sendEvent({ type: 'clipboard-request' }));
document.getElementById('btnClipboardToPC').addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    sendEvent({ type: 'clipboard-set', text });
    statusBar.textContent = '📤 ส่ง clipboard ไป PC แล้ว';
    setTimeout(() => statusBar.textContent = 'เชื่อมต่อแล้ว', 2000);
  } catch (err) {
    statusBar.textContent = '⚠️ อ่าน clipboard ไม่ได้ (ต้องอนุญาตสิทธิ์ก่อน)';
  }
});

// ----- แผงเพิ่มเติม: ส่งไฟล์ไป PC -----
document.getElementById('btnPickFile').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  const file = fileInput.files[0];
  if (!file) return;
  if (file.size > 8 * 1024 * 1024) {
    fileStatus.textContent = '⚠️ ไฟล์ใหญ่เกิน 8MB (MVP ยังไม่รองรับไฟล์ใหญ่)';
    return;
  }
  fileStatus.textContent = 'กำลังส่ง ' + file.name + ' ...';
  const reader = new FileReader();
  reader.onload = () => {
    const base64Data = reader.result.split(',')[1];
    sendEvent({ type: 'file', fileName: file.name, base64Data });
    fileStatus.textContent = '✅ ส่ง ' + file.name + ' แล้ว (เช็คที่ Desktop/RemoteControlReceived บน PC)';
  };
  reader.readAsDataURL(file);
});

// ----- แผงเพิ่มเติม: ปุ่มลัด -----
document.getElementById('btnWin').addEventListener('click', () => sendEvent({ type: 'shortcut', name: 'win' }));
document.getElementById('btnAltTab').addEventListener('click', () => sendEvent({ type: 'shortcut', name: 'alttab' }));
document.getElementById('btnTaskManager').addEventListener('click', () => sendEvent({ type: 'shortcut', name: 'taskmanager' }));
document.getElementById('btnAltF4').addEventListener('click', () => sendEvent({ type: 'shortcut', name: 'altf4' }));
document.getElementById('btnWinD').addEventListener('click', () => sendEvent({ type: 'shortcut', name: 'winD' }));

// ----- แผงเพิ่มเติม: เพาเวอร์ -----
document.getElementById('btnRestart').addEventListener('click', () => {
  if (confirm('ยืนยัน Restart PC?')) sendEvent({ type: 'power', action: 'restart' });
});
document.getElementById('btnSleep').addEventListener('click', () => sendEvent({ type: 'power', action: 'sleep' }));
document.getElementById('btnLock').addEventListener('click', () => sendEvent({ type: 'power', action: 'lock' }));

// ----- พิมพ์ข้อความผ่าน hidden input -----
hiddenInput.addEventListener('input', (e) => {
  const inputType = e.inputType;
  if (inputType === 'deleteContentBackward') {
    sendEvent({ type: 'keytap', key: 'backspace' });
  } else if (hiddenInput.value.length > 0) {
    sendEvent({ type: 'typestring', text: hiddenInput.value });
  }
  hiddenInput.value = '';
});
hiddenInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    sendEvent({ type: 'keytap', key: 'enter' });
    e.preventDefault();
  }
});

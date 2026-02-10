const commentInput = document.getElementById('userComment');
const status = document.getElementById('status');
const previewButton = document.getElementById('previewCapture');
const submitButton = document.getElementById('submitComment');
const sendToPlaygroundButton = document.getElementById('sendToPlayground');
const clearSelectionButton = document.getElementById('clearSelection');
const previewArea = document.getElementById('previewArea');
const previewContainer = document.getElementById('previewContainer');
const previewImage = document.getElementById('previewImage');
const selectionBox = document.getElementById('selectionBox');
const selectionCoords = document.getElementById('selectionCoords');
const debugLine = document.getElementById('debugLine');
const queueInfo = document.getElementById('queueInfo');
const promptStyle = document.getElementById('promptStyle');
const policyStatus = document.getElementById('policyStatus');
const rulesList = document.getElementById('rulesList');
const selectionStatus = document.getElementById('selectionStatus');

let previewDataUrl = null;
let selection = null;
let pendingUserCrop = null;
let isSelecting = false;
let startX = 0;
let startY = 0;

function formatCropCoords(crop) {
  if (!crop) {
    return '';
  }
  return `x1=${crop.x1}, y1=${crop.y1}, x2=${crop.x2}, y2=${crop.y2}`;
}

function setSelectionCoords(crop, sourceLabel = '') {
  if (!selectionCoords) {
    return;
  }

  if (!crop) {
    selectionCoords.textContent = '';
    selectionCoords.classList.add('hidden');
    return;
  }

  const suffix = sourceLabel ? ` (${sourceLabel})` : '';
  selectionCoords.textContent = `Selected crop${suffix}: ${formatCropCoords(crop)} (0-1000)`;
  selectionCoords.classList.remove('hidden');
}

function renderSelectionStatus() {
  if (!selectionStatus) {
    return;
  }

  if (!pendingUserCrop) {
    selectionStatus.textContent = '';
    selectionStatus.classList.add('hidden');
    setSelectionCoords(getNormalizedUserCrop(), 'preview');
    return;
  }

  selectionStatus.textContent = `Selection attached (from page): ${formatCropCoords(pendingUserCrop)}.`;
  selectionStatus.classList.remove('hidden');
  if (!selection) {
    setSelectionCoords(pendingUserCrop, 'page');
  }
}

function clearPendingSelectionUiState() {
  pendingUserCrop = null;
  renderSelectionStatus();
}

function applyPendingDraft(draft) {
  if (!draft || typeof draft !== 'object' || typeof draft.dataUrl !== 'string') {
    return;
  }

  previewDataUrl = draft.dataUrl;
  previewImage.onload = () => {
    previewArea.classList.remove('hidden');
    resetSelection();
    renderPendingCropOverlay();
    if (draft.trigger === 'shortcut') {
      setStatus('Region selected on page. Add notes and Save.', '');
    } else if (draft.trigger === 'context-menu') {
      setStatus('Quoted selection attached. Add notes and Save.', '');
    } else {
      setStatus('Draft screenshot ready. Add notes, then Save & Capture.', '');
    }
  };
  previewImage.src = previewDataUrl;
}

function renderPendingCropOverlay() {
  if (!pendingUserCrop || !previewImage.complete) {
    return;
  }

  const displayWidth = previewImage.clientWidth;
  const displayHeight = previewImage.clientHeight;
  if (!displayWidth || !displayHeight) {
    return;
  }

  const left = (pendingUserCrop.x1 / 1000) * displayWidth;
  const top = (pendingUserCrop.y1 / 1000) * displayHeight;
  const width = ((pendingUserCrop.x2 - pendingUserCrop.x1) / 1000) * displayWidth;
  const height = ((pendingUserCrop.y2 - pendingUserCrop.y1) / 1000) * displayHeight;
  if (width <= 0 || height <= 0) {
    return;
  }

  updateSelectionBox(left, top, width, height);
  clearSelectionButton.disabled = false;
  setSelectionCoords(pendingUserCrop, 'page');
}

function loadPendingCaptureState() {
  chrome.storage.local.get(
    ['pendingUserComment', 'pendingUserCrop', 'pendingManualDraft'],
    ({pendingUserComment, pendingUserCrop: crop, pendingManualDraft}) => {
    if (!commentInput.value && typeof pendingUserComment === 'string' && pendingUserComment.length > 0) {
      commentInput.value = pendingUserComment;
    }
    pendingUserCrop = crop && typeof crop === 'object' ? crop : null;
    renderSelectionStatus();
    applyPendingDraft(pendingManualDraft);
  });
}

function updateDebugLine() {
  chrome.storage.local.get(
    [
      'lastOpenAttempt',
      'lastError',
      'lastCaptureAt',
      'lastCaptureSource',
      'captureQueueLength',
      'captureQueueProcessing',
      'lastAutoAttemptReason',
      'lastAutoSkipReason',
      'lastAutoResult',
      'lastCaptureScrollY',
      'lastAutoCapturedScrollY',
      'lastAutoScrollDelta',
      'lastSelectionSource'
    ],
    ({
      lastOpenAttempt,
      lastError,
      lastCaptureAt,
      lastCaptureSource,
      captureQueueLength,
      captureQueueProcessing,
      lastAutoAttemptReason,
      lastAutoSkipReason,
      lastAutoResult,
      lastCaptureScrollY,
      lastAutoCapturedScrollY,
      lastAutoScrollDelta,
      lastSelectionSource
    }) => {
    const sidePanelAvailable = !!chrome.sidePanel;
    const captureText = lastCaptureAt
      ? `capture: ${new Date(lastCaptureAt).toLocaleTimeString()} (${lastCaptureSource || 'unknown'})`
      : 'capture: none';
    const errorText = lastError ? `error: ${lastError}` : 'error: none';
    const queueText = `queue: ${captureQueueLength || 0}${captureQueueProcessing ? ' (working)' : ''}`;
    const autoText = `auto: ${lastAutoResult || 'n/a'}${lastAutoAttemptReason ? ` (${lastAutoAttemptReason})` : ''}${lastAutoSkipReason ? ` skip=${lastAutoSkipReason}` : ''}${typeof lastAutoScrollDelta === 'number' ? ` delta=${lastAutoScrollDelta}px` : ''}${typeof lastAutoCapturedScrollY === 'number' ? ` y=${lastAutoCapturedScrollY}` : ''}${lastSelectionSource ? ` sel=${lastSelectionSource}` : ''}`;
    const scrollText = typeof lastCaptureScrollY === 'number' ? `scrollY: ${lastCaptureScrollY}` : 'scrollY: n/a';

    if (!lastOpenAttempt) {
      debugLine.textContent = `Side panel: ${sidePanelAvailable ? 'available' : 'unsupported'} • ${queueText} • ${autoText} • ${captureText} • ${scrollText} • ${errorText}`;
      return;
    }

    const time = lastOpenAttempt.at ? new Date(lastOpenAttempt.at).toLocaleTimeString() : 'unknown';
    const statusText = lastOpenAttempt.error ? `error: ${lastOpenAttempt.error}` : 'opened';
    const mode = lastOpenAttempt.mode ? `uiMode: ${lastOpenAttempt.mode}` : 'uiMode: unknown';
    const trigger = lastOpenAttempt.trigger ? `openTrigger: ${lastOpenAttempt.trigger}` : 'openTrigger: unknown';
    debugLine.textContent = `Side panel: ${sidePanelAvailable ? 'available' : 'unsupported'} • ${mode} • ${trigger} • last: ${time} • ${statusText} • ${queueText} • ${autoText} • ${captureText} • ${scrollText} • ${errorText}`;
  });
}

updateDebugLine();
loadDiagnostics();
loadPendingCaptureState();
window.setInterval(loadDiagnostics, 20000);

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (
    areaName === 'local' &&
    (
      changes.lastOpenAttempt ||
      changes.lastError ||
      changes.lastCaptureAt ||
      changes.lastCaptureSource ||
      changes.captureQueueLength ||
      changes.captureQueueProcessing ||
      changes.lastAutoAttemptReason ||
      changes.lastAutoSkipReason ||
      changes.lastAutoResult ||
      changes.lastCaptureScrollY ||
      changes.lastAutoCapturedScrollY ||
      changes.lastAutoScrollDelta ||
      changes.pendingUserCrop ||
      changes.pendingUserComment ||
      changes.pendingManualDraft
    )
  ) {
    updateDebugLine();
    loadDiagnostics();
    loadPendingCaptureState();
  }
});

function setDiagnosticsFallback(message) {
  if (queueInfo) {
    queueInfo.textContent = 'Queue info unavailable.';
  }
  if (promptStyle) {
    promptStyle.textContent = 'Prompt style unavailable.';
  }
  if (policyStatus) {
    policyStatus.textContent = message || 'Policy fetch unavailable.';
  }
  if (rulesList) {
    rulesList.innerHTML = '';
  }
}

function renderDiagnostics(response) {
  if (!queueInfo || !promptStyle || !policyStatus || !rulesList) {
    return;
  }

  const queue = response?.queue || {};
  const queueSummary = [
    `length=${queue.length ?? 0}`,
    `processing=${queue.processing ? 'yes' : 'no'}`,
    queue.lastQueueJobAt ? `lastJob=${new Date(queue.lastQueueJobAt).toLocaleTimeString()}` : 'lastJob=n/a',
    queue.lastAutoResult ? `auto=${queue.lastAutoResult}` : 'auto=n/a',
    queue.lastAutoSkipReason ? `skip=${queue.lastAutoSkipReason}` : null
  ].filter(Boolean).join(' | ');
  queueInfo.textContent = queueSummary;

  if (!response?.policies?.available) {
    promptStyle.textContent = 'Policy prompt style unavailable.';
    policyStatus.textContent = response?.policies?.error || 'Policy fetch unavailable.';
    rulesList.innerHTML = '';
    return;
  }

  promptStyle.textContent = response.policies.promptStyle || 'No prompt style reported.';
  const policyGeneratedAt = response.policies.generatedAt
    ? new Date(response.policies.generatedAt).toLocaleTimeString()
    : 'unknown';
  policyStatus.textContent = `Version ${response.policies.version || 'n/a'} • updated ${policyGeneratedAt}`;

  rulesList.innerHTML = '';
  const rules = Array.isArray(response.policies.rules) ? response.policies.rules : [];
  rules.forEach((rule) => {
    const card = document.createElement('article');
    card.className = 'rule-card';

    const title = document.createElement('h3');
    title.textContent = `${rule.site}/${rule.pageType}`;
    card.appendChild(title);

    const decision = document.createElement('p');
    decision.className = 'rule-decision';
    decision.textContent = rule.skip
      ? `Skip (${rule.skipReason || 'capture_skipped'})`
      : 'Capture';
    card.appendChild(decision);

    const hintList = document.createElement('ul');
    hintList.className = 'rule-hints';
    const hints = Array.isArray(rule.promptHints) ? rule.promptHints : [];
    hints.forEach((hint) => {
      const item = document.createElement('li');
      item.textContent = hint;
      hintList.appendChild(item);
    });
    card.appendChild(hintList);

    rulesList.appendChild(card);
  });
}

function loadDiagnostics() {
  chrome.runtime.sendMessage({type: 'getDiagnostics'}, (response) => {
    if (!response || response.success === false) {
      setDiagnosticsFallback(response?.error || 'Policy fetch unavailable.');
      return;
    }
    renderDiagnostics(response);
  });
}

function setStatus(message, type = '') {
  status.textContent = message;
  status.className = type ? `status ${type}` : 'status';
}

function resetSelection() {
  selection = null;
  selectionBox.classList.add('hidden');
  clearSelectionButton.disabled = true;
  if (pendingUserCrop) {
    setSelectionCoords(pendingUserCrop, 'page');
  } else {
    setSelectionCoords(null);
  }
}

function updateSelectionBox(x, y, width, height) {
  selectionBox.style.left = `${x}px`;
  selectionBox.style.top = `${y}px`;
  selectionBox.style.width = `${width}px`;
  selectionBox.style.height = `${height}px`;
  selectionBox.classList.remove('hidden');
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function getNormalizedUserCrop() {
  if (!selection || !previewImage.complete) {
    return null;
  }

  const displayWidth = previewImage.clientWidth;
  const displayHeight = previewImage.clientHeight;
  if (!displayWidth || !displayHeight) {
    return null;
  }

  const scaleX = previewImage.naturalWidth / displayWidth;
  const scaleY = previewImage.naturalHeight / displayHeight;

  const x1 = selection.x * scaleX;
  const y1 = selection.y * scaleY;
  const x2 = (selection.x + selection.width) * scaleX;
  const y2 = (selection.y + selection.height) * scaleY;

  const normalize = (value, max) => Math.round((value / max) * 1000);
  const nx1 = clamp(normalize(x1, previewImage.naturalWidth), 0, 1000);
  const ny1 = clamp(normalize(y1, previewImage.naturalHeight), 0, 1000);
  const nx2 = clamp(normalize(x2, previewImage.naturalWidth), 0, 1000);
  const ny2 = clamp(normalize(y2, previewImage.naturalHeight), 0, 1000);

  if (nx2 <= nx1 || ny2 <= ny1) {
    return null;
  }

  return {x1: nx1, y1: ny1, x2: nx2, y2: ny2};
}

previewButton.addEventListener('click', () => {
  setStatus('Capturing preview...');
  chrome.runtime.sendMessage({type: 'requestScreenshot'}, response => {
    if (!response?.dataUrl) {
      setStatus('Failed to capture preview.', 'error');
      return;
    }

    previewDataUrl = response.dataUrl;
    previewImage.onload = () => {
      previewArea.classList.remove('hidden');
      resetSelection();
      renderPendingCropOverlay();
      setStatus('');
    };
    previewImage.src = previewDataUrl;
  });
});

clearSelectionButton.addEventListener('click', () => {
  if (pendingUserCrop) {
    pendingUserCrop = null;
    chrome.storage.local.remove('pendingUserCrop');
    renderSelectionStatus();
  }
  resetSelection();
});

previewContainer.addEventListener('mousedown', event => {
  if (!previewDataUrl) {
    return;
  }

  const rect = previewImage.getBoundingClientRect();
  if (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  ) {
    return;
  }

  isSelecting = true;
  startX = clamp(event.clientX - rect.left, 0, rect.width);
  startY = clamp(event.clientY - rect.top, 0, rect.height);
  updateSelectionBox(startX, startY, 0, 0);
});

document.addEventListener('mousemove', event => {
  if (!isSelecting) {
    return;
  }

  const rect = previewImage.getBoundingClientRect();
  const currentX = clamp(event.clientX - rect.left, 0, rect.width);
  const currentY = clamp(event.clientY - rect.top, 0, rect.height);
  const x = Math.min(startX, currentX);
  const y = Math.min(startY, currentY);
  const width = Math.abs(currentX - startX);
  const height = Math.abs(currentY - startY);

  updateSelectionBox(x, y, width, height);
  selection = {x, y, width, height};
  setSelectionCoords(getNormalizedUserCrop(), 'preview');
});

document.addEventListener('mouseup', () => {
  if (!isSelecting) {
    return;
  }
  isSelecting = false;

  if (!selection || selection.width < 5 || selection.height < 5) {
    resetSelection();
    return;
  }

  clearSelectionButton.disabled = false;
  setSelectionCoords(getNormalizedUserCrop(), 'preview');
});

submitButton.addEventListener('click', () => {
  const comment = commentInput.value || '';
  const userCrop = getNormalizedUserCrop() || pendingUserCrop;
  setStatus('Queued capture. Processing...', '');
  submitButton.disabled = true;

  chrome.runtime.sendMessage(
    {
      type: 'manualCapture',
      comment,
      dataUrl: previewDataUrl || undefined,
      userCrop: userCrop || undefined
    },
    response => {
      if (response?.success) {
        chrome.storage.local.remove(['pendingUserComment', 'pendingUserCrop', 'pendingManualDraft']);
        clearPendingSelectionUiState();
        if (response?.skipped) {
          setStatus(`Skipped: ${response.reason || 'capture_skipped'}.`, '');
          commentInput.value = '';
          previewDataUrl = null;
          previewImage.src = '';
          previewArea.classList.add('hidden');
        } else {
          setStatus('Captured! Your memory is saved.', 'success');
          commentInput.value = '';
          previewDataUrl = null;
          previewImage.src = '';
          previewArea.classList.add('hidden');
          resetSelection();
          setTimeout(() => {
            setStatus('');
          }, 3000);
        }
      } else {
        setStatus(response?.error || 'Capture failed.', 'error');
      }
      submitButton.disabled = false;
    }
  );
});

sendToPlaygroundButton?.addEventListener('click', () => {
  sendToPlaygroundButton.disabled = true;
  setStatus('Sending candidate to playground...');
  chrome.runtime.sendMessage({type: 'sendToPlayground'}, (response) => {
    if (response?.success) {
      setStatus('Playground candidate created.', 'success');
    } else {
      setStatus(response?.error || 'Failed to send candidate to playground.', 'error');
    }
    sendToPlaygroundButton.disabled = false;
  });
});

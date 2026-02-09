const commentInput = document.getElementById('userComment');
const status = document.getElementById('status');
const previewButton = document.getElementById('previewCapture');
const submitButton = document.getElementById('submitComment');
const clearSelectionButton = document.getElementById('clearSelection');
const previewArea = document.getElementById('previewArea');
const previewContainer = document.getElementById('previewContainer');
const previewImage = document.getElementById('previewImage');
const selectionBox = document.getElementById('selectionBox');
const debugLine = document.getElementById('debugLine');

let previewDataUrl = null;
let selection = null;
let isSelecting = false;
let startX = 0;
let startY = 0;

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
      'lastAutoResult'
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
      lastAutoResult
    }) => {
    const sidePanelAvailable = !!chrome.sidePanel;
    const captureText = lastCaptureAt
      ? `capture: ${new Date(lastCaptureAt).toLocaleTimeString()} (${lastCaptureSource || 'unknown'})`
      : 'capture: none';
    const errorText = lastError ? `error: ${lastError}` : 'error: none';
    const queueText = `queue: ${captureQueueLength || 0}${captureQueueProcessing ? ' (working)' : ''}`;
    const autoText = `auto: ${lastAutoResult || 'n/a'}${lastAutoAttemptReason ? ` (${lastAutoAttemptReason})` : ''}${lastAutoSkipReason ? ` skip=${lastAutoSkipReason}` : ''}`;

    if (!lastOpenAttempt) {
      debugLine.textContent = `Side panel: ${sidePanelAvailable ? 'available' : 'unsupported'} • ${queueText} • ${autoText} • ${captureText} • ${errorText}`;
      return;
    }

    const time = lastOpenAttempt.at ? new Date(lastOpenAttempt.at).toLocaleTimeString() : 'unknown';
    const statusText = lastOpenAttempt.error ? `error: ${lastOpenAttempt.error}` : 'opened';
    const mode = lastOpenAttempt.mode ? `mode: ${lastOpenAttempt.mode}` : 'mode: unknown';
    debugLine.textContent = `Side panel: ${sidePanelAvailable ? 'available' : 'unsupported'} • ${mode} • last: ${time} • ${statusText} • ${queueText} • ${autoText} • ${captureText} • ${errorText}`;
  });
}

updateDebugLine();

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
      changes.lastAutoResult
    )
  ) {
    updateDebugLine();
  }
});

function setStatus(message, type = '') {
  status.textContent = message;
  status.className = type ? `status ${type}` : 'status';
}

function resetSelection() {
  selection = null;
  selectionBox.classList.add('hidden');
  clearSelectionButton.disabled = true;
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
      setStatus('');
    };
    previewImage.src = previewDataUrl;
  });
});

clearSelectionButton.addEventListener('click', () => {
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
});

submitButton.addEventListener('click', () => {
  const comment = commentInput.value || '';
  const userCrop = getNormalizedUserCrop();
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
        setStatus('Captured! Your memory is saved.', 'success');
        commentInput.value = '';
        previewDataUrl = null;
        previewImage.src = '';
        previewArea.classList.add('hidden');
        resetSelection();
        setTimeout(() => {
          setStatus('');
        }, 3000);
      } else {
        setStatus(response?.error || 'Capture failed.', 'error');
      }
      submitButton.disabled = false;
    }
  );
});

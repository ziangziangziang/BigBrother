const AUTO_ALARM_NAME = 'capture';
const AUTO_INTERVAL_MINUTES = 5;
const AUTO_MIN_INTERVAL_MS = 60 * 1000;
const AUTO_DUPLICATE_URL_WINDOW_MS = 3 * 60 * 1000;
const AUTO_SCROLL_DELTA_THRESHOLD_PX = 30;
const DEFAULT_CAPTURE_ENDPOINT = 'http://localhost:9999/api/capture';
const CONTEXT_MENU_SAVE_SELECTION = 'save-selection-to-bigbrother';
const PENDING_COMMENT_MAX_LENGTH = 1500;

const captureQueue = [];
let isQueueProcessing = false;
let lastAutoCaptureAt = 0;
let lastAutoCapturedUrl = '';
let lastAutoCapturedScrollY = null;

function isHttpUrl(url) {
  return typeof url === 'string' && /^https?:\/\//.test(url);
}

function isOwnUiPage(url) {
  if (!isHttpUrl(url)) {
    return false;
  }

  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname.toLowerCase();
    const isLocalUiHost = hostname === 'localhost' || hostname === '127.0.0.1';
    if (!isLocalUiHost) {
      return false;
    }
    return pathname === '/ui' || pathname.startsWith('/ui/');
  } catch {
    return false;
  }
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

async function setRuntimeDebugState(extra = {}) {
  await chrome.storage.local.set({
    captureQueueLength: captureQueue.length,
    captureQueueProcessing: isQueueProcessing,
    ...extra
  });
}

function hasPendingAutoCapture() {
  if (captureQueue.some((item) => item.payload?.source === 'auto')) {
    return true;
  }
  return false;
}

function enqueueCaptureJob(payload) {
  return new Promise((resolve) => {
    captureQueue.push({
      payload,
      resolve,
      enqueuedAt: new Date().toISOString()
    });
    void setRuntimeDebugState();
    void processCaptureQueue();
  });
}

async function processCaptureQueue() {
  if (isQueueProcessing) {
    return;
  }

  isQueueProcessing = true;
  await setRuntimeDebugState();

  while (captureQueue.length > 0) {
    const job = captureQueue.shift();
    await setRuntimeDebugState({lastQueueJobAt: new Date().toISOString()});
    const result = await performCapture(job.payload);
    job.resolve(result);
  }

  isQueueProcessing = false;
  await setRuntimeDebugState();
}

function scheduleAutomaticCapture() {
  if (!chrome.alarms || !chrome.alarms.create) {
    console.warn('chrome.alarms API unavailable. Automatic capture disabled.');
    return;
  }

  chrome.alarms.create(AUTO_ALARM_NAME, {periodInMinutes: AUTO_INTERVAL_MINUTES});
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== AUTO_ALARM_NAME) {
      return;
    }

    void maybeCaptureFromActivity('alarm');
  });
}

async function ensureAutomaticCaptureAlarm() {
  if (!chrome.alarms?.get) {
    return;
  }
  const alarm = await chrome.alarms.get(AUTO_ALARM_NAME);
  if (!alarm) {
    chrome.alarms.create(AUTO_ALARM_NAME, {periodInMinutes: AUTO_INTERVAL_MINUTES});
  }
}

async function maybeCaptureFromActivity(reason) {
  await setRuntimeDebugState({
    lastAutoAttemptAt: new Date().toISOString(),
    lastAutoAttemptReason: reason
  });

  const now = Date.now();
  if (now - lastAutoCaptureAt < AUTO_MIN_INTERVAL_MS) {
    await setRuntimeDebugState({lastAutoSkipReason: 'throttled'});
    return;
  }
  if (hasPendingAutoCapture()) {
    await setRuntimeDebugState({lastAutoSkipReason: 'queue-has-auto'});
    return;
  }

  const tab = await resolveCaptureTab();
  if (!tab || !isHttpUrl(tab.url)) {
    await setRuntimeDebugState({lastAutoSkipReason: 'no-http-tab'});
    return;
  }

  if (isOwnUiPage(tab.url)) {
    await setRuntimeDebugState({
      lastAutoSkipReason: 'bigbrother_ui_page',
      lastAutoResult: 'skipped: bigbrother_ui_page'
    });
    return;
  }

  const observedScrollY = await getTabScrollY(tab.id);

  if (tab.url === lastAutoCapturedUrl) {
    if (isFiniteNumber(observedScrollY) && isFiniteNumber(lastAutoCapturedScrollY)) {
      const scrollDelta = Math.abs(observedScrollY - lastAutoCapturedScrollY);
      if (scrollDelta < AUTO_SCROLL_DELTA_THRESHOLD_PX) {
        await setRuntimeDebugState({
          lastAutoSkipReason: 'duplicate-scroll-threshold',
          lastAutoScrollDelta: scrollDelta,
          lastAutoObservedScrollY: observedScrollY
        });
        return;
      }
    } else if (now - lastAutoCaptureAt < AUTO_DUPLICATE_URL_WINDOW_MS) {
      await setRuntimeDebugState({lastAutoSkipReason: 'duplicate-url-window'});
      return;
    }
  }

  lastAutoCaptureAt = now;
  lastAutoCapturedUrl = tab.url;
  lastAutoCapturedScrollY = observedScrollY;
  await setRuntimeDebugState({
    autoCaptureReason: reason,
    autoCaptureQueuedAt: new Date().toISOString(),
    autoCaptureUrl: tab.url,
    autoCaptureScrollY: observedScrollY
  });

  void enqueueCaptureJob({
    source: 'auto',
    reason,
    tabHint: tab,
    scrollY: observedScrollY
  });
}

function setupActivityWatchers() {
  if (chrome.tabs?.onActivated) {
    chrome.tabs.onActivated.addListener(() => {
      void maybeCaptureFromActivity('tab-activated');
    });
  }

  if (chrome.tabs?.onUpdated) {
    chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
      if (changeInfo.status === 'complete' && tab?.active) {
        void maybeCaptureFromActivity('tab-updated');
      }
    });
  }

  if (chrome.windows?.onFocusChanged) {
    chrome.windows.onFocusChanged.addListener((windowId) => {
      if (windowId !== chrome.windows.WINDOW_ID_NONE) {
        void maybeCaptureFromActivity('window-focus');
      }
    });
  }
}

scheduleAutomaticCapture();
setupActivityWatchers();
void ensureAutomaticCaptureAlarm();
void ensureSelectionContextMenu();
chrome.runtime?.onInstalled?.addListener(() => {
  void ensureAutomaticCaptureAlarm();
  void ensureSelectionContextMenu();
});
chrome.runtime?.onStartup?.addListener(() => {
  void ensureAutomaticCaptureAlarm();
  void ensureSelectionContextMenu();
});

async function enableSidePanelOnClick() {
  if (chrome.sidePanel?.setPanelBehavior) {
    try {
      await chrome.sidePanel.setPanelBehavior({openPanelOnActionClick: true});
    } catch (error) {
      console.warn('Failed to set side panel behavior', error);
    }
  }
}

enableSidePanelOnClick();

async function openPopupFallback() {
  if (!chrome.windows?.create) {
    return;
  }
  return chrome.windows.create({
    url: chrome.runtime.getURL('sidePanel/panel.html'),
    type: 'popup',
    width: 380,
    height: 640
  });
}

async function openCaptureUi(windowId, trigger = 'action') {
  const openAttempt = {at: new Date().toISOString(), trigger};
  await chrome.storage.local.set({lastOpenAttempt: openAttempt});

  if (chrome.sidePanel?.open && windowId) {
    try {
      await chrome.sidePanel.open({windowId});
      await chrome.storage.local.set({lastOpenAttempt: {...openAttempt, mode: 'sidepanel'}});
      return {success: true, mode: 'sidepanel'};
    } catch (error) {
      await chrome.storage.local.set({
        lastOpenAttempt: {...openAttempt, error: error?.message || String(error), mode: 'sidepanel'}
      });
      return {success: false, mode: 'sidepanel', error: error?.message || String(error)};
    }
  }

  try {
    await openPopupFallback();
    await chrome.storage.local.set({lastOpenAttempt: {...openAttempt, mode: 'popup'}});
    return {success: true, mode: 'popup'};
  } catch (error) {
    await chrome.storage.local.set({
      lastOpenAttempt: {...openAttempt, error: error?.message || String(error), mode: 'popup'}
    });
    return {success: false, mode: 'popup', error: error?.message || String(error)};
  }
}

async function openPopupCaptureUi(trigger = 'shortcut') {
  const openAttempt = {at: new Date().toISOString(), trigger};
  await chrome.storage.local.set({lastOpenAttempt: openAttempt});

  try {
    await openPopupFallback();
    await chrome.storage.local.set({lastOpenAttempt: {...openAttempt, mode: 'popup'}});
    return {success: true, mode: 'popup'};
  } catch (error) {
    await chrome.storage.local.set({
      lastOpenAttempt: {...openAttempt, error: error?.message || String(error), mode: 'popup'}
    });
    return {success: false, mode: 'popup', error: error?.message || String(error)};
  }
}

async function prepareManualDraft(tabHint = null, trigger = 'action') {
  const hintedTabValid = tabHint && isHttpUrl(tabHint.url);
  const tab = hintedTabValid ? tabHint : await resolveCaptureTab();
  if (!tab || !isHttpUrl(tab.url) || isOwnUiPage(tab.url)) {
    await chrome.storage.local.set({lastError: 'No supported webpage tab for manual draft'});
    return {success: false, error: 'No supported webpage tab for manual draft'};
  }

  try {
    const [dataUrl, scrollY] = await Promise.all([
      captureScreenshot(tab),
      getTabScrollY(tab.id)
    ]);

    await chrome.storage.local.set({
      pendingManualDraft: {
        dataUrl,
        url: tab.url,
        title: tab.title || '',
        scrollY: isFiniteNumber(scrollY) ? scrollY : null,
        createdAt: new Date().toISOString(),
        trigger
      },
      lastError: null
    });
    return {success: true};
  } catch (error) {
    const message = error?.message || String(error);
    await chrome.storage.local.set({lastError: `Draft capture failed: ${message}`});
    return {success: false, error: message};
  }
}

function toSelectionErrorMessage(reason) {
  if (reason === 'too_small') {
    return 'Selection is too small. Drag a larger region.';
  }
  if (reason === 'cancelled') {
    return 'Selection cancelled.';
  }
  if (reason === 'busy') {
    return 'Selection tool is already active.';
  }
  return 'Unable to start on-page selection.';
}

function normalizeSelectionToCrop(selection) {
  if (!selection || !selection.viewportWidth || !selection.viewportHeight) {
    return null;
  }
  const x1 = Math.max(0, Math.min(1000, Math.round((selection.x / selection.viewportWidth) * 1000)));
  const y1 = Math.max(0, Math.min(1000, Math.round((selection.y / selection.viewportHeight) * 1000)));
  const x2 = Math.max(0, Math.min(1000, Math.round(((selection.x + selection.width) / selection.viewportWidth) * 1000)));
  const y2 = Math.max(0, Math.min(1000, Math.round(((selection.y + selection.height) / selection.viewportHeight) * 1000)));
  if (x2 <= x1 || y2 <= y1) {
    return null;
  }
  return {x1, y1, x2, y2};
}

async function startRangeSelectionFlow(trigger = 'shortcut', options = {}) {
  const {tabHint = null, openUiAfterSelection = true, openPopupUi = false} = options;
  const hintedTabValid = tabHint && isHttpUrl(tabHint.url);
  const tab = hintedTabValid ? tabHint : await resolveCaptureTab();
  if (!tab || !isHttpUrl(tab.url) || isOwnUiPage(tab.url)) {
    await chrome.storage.local.set({lastError: 'No supported webpage tab for selection'});
    return {success: false, error: 'No supported webpage tab for selection'};
  }
  if (!tab.id) {
    await chrome.storage.local.set({lastError: 'Missing tab id for selection'});
    return {success: false, error: 'Missing tab id for selection'};
  }

  try {
    await chrome.scripting.executeScript({
      target: {tabId: tab.id},
      files: ['content/selectionOverlay.js']
    });

    const [selectionResult] = await chrome.scripting.executeScript({
      target: {tabId: tab.id},
      func: async () => {
        if (typeof window.__bigbrotherSelectRegion !== 'function') {
          return {ok: false, reason: 'unsupported'};
        }
        return window.__bigbrotherSelectRegion();
      }
    });

    const selection = selectionResult?.result;
    if (!selection?.ok) {
      const message = toSelectionErrorMessage(selection?.reason);
      await chrome.storage.local.set({lastError: message});
      return {success: false, error: message};
    }

    const userCrop = normalizeSelectionToCrop(selection);
    if (!userCrop) {
      await chrome.storage.local.set({lastError: 'Invalid selection coordinates'});
      return {success: false, error: 'Invalid selection coordinates'};
    }

    let pendingManualDraft = null;
    let draftErrorMessage = null;
    try {
      const [dataUrl, scrollY] = await Promise.all([
        captureScreenshot(tab),
        getTabScrollY(tab.id)
      ]);
      pendingManualDraft = {
        dataUrl,
        url: tab.url,
        title: tab.title || '',
        scrollY: isFiniteNumber(scrollY) ? scrollY : null,
        createdAt: new Date().toISOString(),
        trigger
      };
    } catch (draftError) {
      draftErrorMessage = draftError?.message || String(draftError);
    }

    const storagePayload = {
      pendingUserCrop: userCrop,
      lastSelectionAt: new Date().toISOString(),
      lastSelectionSource: trigger,
      lastError: draftErrorMessage ? `Draft capture failed: ${draftErrorMessage}` : null
    };
    if (pendingManualDraft) {
      storagePayload.pendingManualDraft = pendingManualDraft;
    }
    await chrome.storage.local.set(storagePayload);
    if (!pendingManualDraft) {
      await chrome.storage.local.remove(['pendingManualDraft']);
    }

    if (openUiAfterSelection) {
      if (openPopupUi) {
        await openPopupCaptureUi(trigger);
      } else {
        await openCaptureUi(tab.windowId, trigger);
      }
    }
    return {success: true, userCrop, hasDraft: Boolean(pendingManualDraft)};
  } catch (error) {
    const message = error?.message || String(error);
    await chrome.storage.local.set({lastError: `Selection failed: ${message}`});
    return {success: false, error: `Selection failed: ${message}`};
  }
}

async function ensureSelectionContextMenu() {
  if (!chrome.contextMenus?.create) {
    return;
  }
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({
    id: CONTEXT_MENU_SAVE_SELECTION,
    title: 'Save to BigBrother',
    contexts: ['selection']
  });
}

chrome.action?.onClicked?.addListener(async (tab) => {
  await openCaptureUi(tab?.windowId, 'action');
  await prepareManualDraft(tab, 'action');
});

chrome.commands?.onCommand?.addListener(async (command) => {
  if (command === 'startSelectionCapture') {
    const tab = await resolveCaptureTab();
    if (!tab || !isHttpUrl(tab.url) || isOwnUiPage(tab.url)) {
      await chrome.storage.local.set({lastError: 'No supported webpage tab for selection'});
      return;
    }

    await startRangeSelectionFlow('shortcut', {tabHint: tab, openUiAfterSelection: true, openPopupUi: true});
  }
});

chrome.contextMenus?.onClicked?.addListener(async (info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_SAVE_SELECTION) {
    return;
  }

  const text = typeof info.selectionText === 'string' ? info.selectionText.trim() : '';
  const clipped = text.slice(0, PENDING_COMMENT_MAX_LENGTH);
  await chrome.storage.local.set({
    pendingUserComment: clipped ? `\"${clipped}\"` : '',
    lastSelectionSource: 'context-menu-text',
    lastError: null
  });

  await prepareManualDraft(tab, 'context-menu');
  await openPopupCaptureUi('context-menu');
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'manualCapture') {
    enqueueCaptureJob({
      source: 'manual',
      comment: message.comment,
      dataUrl: message.dataUrl,
      userCrop: message.userCrop
    }).then(sendResponse);
    return true;
  }

  if (message.type === 'requestScreenshot') {
    captureScreenshot()
      .then((dataUrl) => sendResponse({dataUrl}))
      .catch((error) => sendResponse({error: error?.message || 'Failed to capture'}));
    return true;
  }

  if (message.type === 'getDiagnostics') {
    getDiagnosticsPayload()
      .then(sendResponse)
      .catch((error) => sendResponse({success: false, error: error?.message || 'Failed to load diagnostics'}));
    return true;
  }

  if (message.type === 'sendToPlayground') {
    sendCurrentTabToPlayground()
      .then(sendResponse)
      .catch((error) => sendResponse({success: false, error: error?.message || 'Failed to send to playground'}));
    return true;
  }
});

async function resolveCaptureTab() {
  const [currentWindowTab] = await chrome.tabs.query({active: true, currentWindow: true});
  if (isHttpUrl(currentWindowTab?.url)) {
    return currentWindowTab;
  }

  const [lastFocusedTab] = await chrome.tabs.query({active: true, lastFocusedWindow: true});
  if (isHttpUrl(lastFocusedTab?.url)) {
    return lastFocusedTab;
  }

  const normalActiveTabs = await chrome.tabs.query({active: true, windowType: 'normal'});
  const normalActiveHttp = normalActiveTabs.find((tab) => isHttpUrl(tab?.url));
  if (normalActiveHttp) {
    return normalActiveHttp;
  }

  const normalTabs = await chrome.tabs.query({windowType: 'normal'});
  const anyHttpTab = normalTabs.find((tab) => isHttpUrl(tab?.url));
  if (anyHttpTab) {
    return anyHttpTab;
  }

  await chrome.storage.local.set({lastError: 'No captureable http(s) tab found'});
  return null;
}

async function getTabScrollY(tabId) {
  if (!tabId || !chrome.scripting?.executeScript) {
    return null;
  }

  try {
    const [result] = await chrome.scripting.executeScript({
      target: {tabId},
      func: () => window.scrollY
    });
    if (!isFiniteNumber(result?.result)) {
      return null;
    }
    return Math.max(0, Math.round(result.result));
  } catch (error) {
    return null;
  }
}

async function captureScreenshot(tab = null) {
  const targetTab = tab || (await resolveCaptureTab());
  if (!targetTab) {
    throw new Error('No captureable http(s) tab found');
  }
  try {
    return await chrome.tabs.captureVisibleTab(targetTab.windowId, {format: 'png'});
  } catch (error) {
    const message = error?.message || String(error);
    await chrome.storage.local.set({lastError: message});
    throw error;
  }
}

async function getBackendCaptureUrl() {
  return new Promise((resolve) => {
    chrome.storage.sync.get('backendUrl', ({backendUrl}) => {
      resolve(backendUrl || DEFAULT_CAPTURE_ENDPOINT);
    });
  });
}

async function getBackendBaseUrl() {
  const captureUrl = await getBackendCaptureUrl();
  try {
    const parsed = new URL(captureUrl);
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return 'http://localhost:9999';
  }
}

async function sendCurrentTabToPlayground(source = 'sidebar_playground_button') {
  const tab = await resolveCaptureTab();
  if (!tab || !isHttpUrl(tab.url) || isOwnUiPage(tab.url)) {
    const message = 'No supported webpage tab for playground capture';
    await chrome.storage.local.set({lastError: message});
    return {success: false, error: message};
  }

  try {
    const [dataUrl, scrollY, backendBaseUrl] = await Promise.all([
      captureScreenshot(tab),
      getTabScrollY(tab.id),
      getBackendBaseUrl()
    ]);

    const response = await fetch(`${backendBaseUrl}/api/playground/candidates`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        dataUrl,
        url: tab.url,
        title: tab.title || '',
        scrollY: isFiniteNumber(scrollY) ? scrollY : undefined,
        source
      })
    });

    const raw = await response.text();
    let payload = null;
    try {
      payload = raw ? JSON.parse(raw) : null;
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const detail = payload?.error || raw || `Playground request failed (${response.status})`;
      throw new Error(detail);
    }

    await chrome.storage.local.set({lastError: null});
    return {
      success: true,
      id: payload?.id || payload?.candidate?._id || null
    };
  } catch (error) {
    const message = error?.message || String(error);
    await chrome.storage.local.set({lastError: `Playground capture failed: ${message}`});
    return {success: false, error: message};
  }
}

async function getDiagnosticsPayload() {
  const [
    backendBaseUrl,
    {
      captureQueueLength = captureQueue.length,
      captureQueueProcessing = isQueueProcessing,
      lastQueueJobAt = null,
      lastAutoAttemptAt = null,
      lastAutoAttemptReason = null,
      lastAutoSkipReason = null,
      lastAutoResult = null,
      lastError = null
    }
  ] = await Promise.all([
    getBackendBaseUrl(),
    chrome.storage.local.get([
      'captureQueueLength',
      'captureQueueProcessing',
      'lastQueueJobAt',
      'lastAutoAttemptAt',
      'lastAutoAttemptReason',
      'lastAutoSkipReason',
      'lastAutoResult',
      'lastError'
    ])
  ]);

  const diagnostics = {
    success: true,
    generatedAt: new Date().toISOString(),
    queue: {
      length: captureQueueLength,
      processing: captureQueueProcessing,
      inMemoryLength: captureQueue.length,
      lastQueueJobAt,
      lastAutoAttemptAt,
      lastAutoAttemptReason,
      lastAutoSkipReason,
      lastAutoResult,
      lastError
    },
    policies: {
      available: false,
      error: null,
      promptStyle: null,
      rules: []
    }
  };

  try {
    const response = await fetch(`${backendBaseUrl}/api/policies`);
    if (!response.ok) {
      throw new Error(`Policy endpoint failed (${response.status})`);
    }
    const payload = await response.json();
    diagnostics.policies = {
      available: true,
      error: null,
      promptStyle: payload?.promptStyle || null,
      rules: Array.isArray(payload?.rules) ? payload.rules : [],
      version: payload?.version || null,
      generatedAt: payload?.generatedAt || null
    };
  } catch (error) {
    diagnostics.policies = {
      available: false,
      error: error?.message || 'Policy fetch unavailable',
      promptStyle: null,
      rules: []
    };
  }

  return diagnostics;
}

async function performCapture({
  source = 'manual',
  reason = null,
  comment = '',
  dataUrl = null,
  userCrop = null,
  tabHint = null,
  scrollY = null
} = {}) {
  const hintedTabValid = tabHint && isHttpUrl(tabHint.url);
  const tab = hintedTabValid ? tabHint : await resolveCaptureTab();
  if (!tab) {
    return {success: false, error: 'No captureable http(s) tab found'};
  }

  if (isOwnUiPage(tab.url)) {
    const reason = 'bigbrother_ui_page';
    const skippedState = {
      lastError: null,
      lastCaptureAt: new Date().toISOString(),
      lastCaptureSource: source,
      lastCaptureReason: reason
    };
    if (source === 'auto') {
      skippedState.lastAutoResult = `skipped: ${reason}`;
      skippedState.lastAutoSkipReason = reason;
    }
    await chrome.storage.local.set(skippedState);
    return {success: true, skipped: true, reason};
  }

  try {
    const resolvedScrollY = isFiniteNumber(scrollY) ? scrollY : await getTabScrollY(tab.id);
    const screenshotDataUrl = dataUrl || (await captureScreenshot(tab));
    const backendUrl = await getBackendCaptureUrl();
    const payload = {
      dataUrl: screenshotDataUrl,
      comment,
      url: tab.url,
      title: tab.title
    };
    if (userCrop && typeof userCrop === 'object') {
      payload.userCrop = userCrop;
    }
    if (isFiniteNumber(resolvedScrollY)) {
      payload.scrollY = resolvedScrollY;
    }

    const response = await fetch(backendUrl, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(payload)
    });

    let responsePayload = null;
    let responseText = '';
    try {
      responseText = await response.text();
      responsePayload = responseText ? JSON.parse(responseText) : null;
    } catch {
      responsePayload = null;
    }

    if (!response.ok) {
      let detailMessage = '';
      if (Array.isArray(responsePayload?.details) && responsePayload.details.length > 0) {
        detailMessage = responsePayload.details
          .map((item) => `${item.path || 'request'}: ${item.message || 'invalid'}`)
          .join('; ');
      } else if (typeof responsePayload?.error === 'string') {
        detailMessage = responsePayload.error;
      } else if (responseText) {
        detailMessage = responseText;
      }

      const suffix = detailMessage ? ` - ${detailMessage}` : '';
      throw new Error(`Capture request failed (${response.status})${suffix}`);
    }

    if (responsePayload?.skipped) {
      const reason = responsePayload.reason || 'capture_skipped';
      const skippedState = {
        lastError: null,
        lastCaptureAt: new Date().toISOString(),
        lastCaptureSource: source,
        lastCaptureReason: reason,
        lastCaptureScrollY: resolvedScrollY
      };
      if (source === 'auto') {
        skippedState.lastAutoResult = `skipped: ${reason}`;
        skippedState.lastAutoSkipReason = reason;
        skippedState.lastAutoCapturedScrollY = resolvedScrollY;
      }
      await chrome.storage.local.set(skippedState);
      if (source === 'manual') {
        await chrome.storage.local.remove(['pendingManualDraft', 'pendingUserComment', 'pendingUserCrop']);
      }
      return {success: true, skipped: true, reason};
    }

    const successState = {
      lastError: null,
      lastCaptureAt: new Date().toISOString(),
      lastCaptureSource: source,
      lastCaptureReason: reason,
      lastCaptureScrollY: resolvedScrollY
    };
    if (source === 'auto') {
      successState.lastAutoResult = 'success';
      successState.lastAutoSkipReason = null;
      successState.lastAutoCapturedScrollY = resolvedScrollY;
    }
    await chrome.storage.local.set(successState);
    if (source === 'manual') {
      await chrome.storage.local.remove(['pendingManualDraft', 'pendingUserComment', 'pendingUserCrop']);
    }
    return {success: true};
  } catch (error) {
    const message = error?.message || String(error);
    const errorState = {lastError: message};
    if (source === 'auto') {
      errorState.lastAutoResult = `error: ${message}`;
    }
    await chrome.storage.local.set(errorState);
    return {success: false, error: message};
  }
}

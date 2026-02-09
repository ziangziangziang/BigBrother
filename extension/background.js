const AUTO_ALARM_NAME = 'capture';
const AUTO_INTERVAL_MINUTES = 5;
const AUTO_MIN_INTERVAL_MS = 60 * 1000;
const AUTO_DUPLICATE_URL_WINDOW_MS = 3 * 60 * 1000;

const captureQueue = [];
let isQueueProcessing = false;
let lastAutoCaptureAt = 0;
let lastAutoCapturedUrl = '';

function isHttpUrl(url) {
  return typeof url === 'string' && /^https?:\/\//.test(url);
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

  if (tab.url === lastAutoCapturedUrl && now - lastAutoCaptureAt < AUTO_DUPLICATE_URL_WINDOW_MS) {
    await setRuntimeDebugState({lastAutoSkipReason: 'duplicate-url-window'});
    return;
  }

  lastAutoCaptureAt = now;
  lastAutoCapturedUrl = tab.url;
  await setRuntimeDebugState({
    autoCaptureReason: reason,
    autoCaptureQueuedAt: new Date().toISOString(),
    autoCaptureUrl: tab.url
  });

  void enqueueCaptureJob({
    source: 'auto',
    reason,
    tabHint: tab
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
chrome.runtime?.onInstalled?.addListener(() => {
  void ensureAutomaticCaptureAlarm();
});
chrome.runtime?.onStartup?.addListener(() => {
  void ensureAutomaticCaptureAlarm();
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

chrome.action?.onClicked?.addListener(async (tab) => {
  const openAttempt = {at: new Date().toISOString()};
  await chrome.storage.local.set({lastOpenAttempt: openAttempt});
  if (chrome.sidePanel?.open && tab?.windowId) {
    try {
      await chrome.sidePanel.open({windowId: tab.windowId});
      await chrome.storage.local.set({lastOpenAttempt: {...openAttempt, mode: 'sidepanel'}});
    } catch (error) {
      await chrome.storage.local.set({
        lastOpenAttempt: {...openAttempt, error: error?.message || String(error), mode: 'sidepanel'}
      });
    }
  } else {
    try {
      await openPopupFallback();
      await chrome.storage.local.set({lastOpenAttempt: {...openAttempt, mode: 'popup'}});
    } catch (error) {
      await chrome.storage.local.set({
        lastOpenAttempt: {...openAttempt, error: error?.message || String(error), mode: 'popup'}
      });
    }
  }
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

async function getBackendUrl() {
  return new Promise((resolve) => {
    chrome.storage.sync.get('backendUrl', ({backendUrl}) => {
      resolve(backendUrl || 'http://localhost:9999/api/capture');
    });
  });
}

async function performCapture({
  source = 'manual',
  reason = null,
  comment = '',
  dataUrl = null,
  userCrop = null,
  tabHint = null
} = {}) {
  const hintedTabValid = tabHint && isHttpUrl(tabHint.url);
  const tab = hintedTabValid ? tabHint : await resolveCaptureTab();
  if (!tab) {
    return {success: false, error: 'No captureable http(s) tab found'};
  }

  try {
    const screenshotDataUrl = dataUrl || (await captureScreenshot(tab));
    const backendUrl = await getBackendUrl();
    const payload = {
      dataUrl: screenshotDataUrl,
      comment,
      url: tab.url,
      title: tab.title
    };
    if (userCrop && typeof userCrop === 'object') {
      payload.userCrop = userCrop;
    }

    const response = await fetch(backendUrl, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      let detailMessage = '';
      try {
        const payload = await response.json();
        if (Array.isArray(payload?.details) && payload.details.length > 0) {
          detailMessage = payload.details
            .map((item) => `${item.path || 'request'}: ${item.message || 'invalid'}`)
            .join('; ');
        } else if (typeof payload?.error === 'string') {
          detailMessage = payload.error;
        }
      } catch {
        try {
          const text = await response.text();
          if (text) {
            detailMessage = text;
          }
        } catch {
          detailMessage = '';
        }
      }

      const suffix = detailMessage ? ` - ${detailMessage}` : '';
      throw new Error(`Capture request failed (${response.status})${suffix}`);
    }

    const successState = {
      lastError: null,
      lastCaptureAt: new Date().toISOString(),
      lastCaptureSource: source,
      lastCaptureReason: reason
    };
    if (source === 'auto') {
      successState.lastAutoResult = 'success';
      successState.lastAutoSkipReason = null;
    }
    await chrome.storage.local.set(successState);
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

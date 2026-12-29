'use strict';

const OFFSCREEN_PATH = 'offscreen.html';
const SESSION_KEY = 'tabStates';
const PREF_LIMITER_KEY = 'defaultLimiter';

const DEFAULT_EQ = [0, 0, 0, 0, 0];

const DEFAULT_TAB_STATE = {
  volume: 100,
  muted: false,
  bassBoost: false,
  vocalBoost: false,
  nightMode: false,
  limiter: true,
  mono: false,
  balance: 0,
  eq: [...DEFAULT_EQ],
  active: false,
};

function normalizeEq(eq) {
  if (!Array.isArray(eq) || eq.length !== 5) {
    return [...DEFAULT_EQ];
  }
  return eq.map((v) => Math.max(-12, Math.min(12, Math.round(Number(v) || 0))));
}

function mergeTabState(base, updates = {}) {
  return {
    ...base,
    volume: typeof updates.volume === 'number' ? Math.max(0, Math.min(2000, Math.round(updates.volume))) : base.volume,
    muted: typeof updates.muted === 'boolean' ? updates.muted : base.muted,
    bassBoost: typeof updates.bassBoost === 'boolean' ? updates.bassBoost : base.bassBoost,
    vocalBoost: typeof updates.vocalBoost === 'boolean' ? updates.vocalBoost : base.vocalBoost,
    nightMode: typeof updates.nightMode === 'boolean' ? updates.nightMode : base.nightMode,
    limiter: typeof updates.limiter === 'boolean' ? updates.limiter : base.limiter,
    mono: typeof updates.mono === 'boolean' ? updates.mono : base.mono,
    balance: typeof updates.balance === 'number' ? Math.max(-100, Math.min(100, Math.round(updates.balance))) : base.balance,
    eq: Array.isArray(updates.eq) ? normalizeEq(updates.eq) : normalizeEq(base.eq),
  };
}

let creatingOffscreen = null;
let tabStates = new Map(); // tabId -> state
let stateLoaded = false;

async function loadState() {
  if (stateLoaded) return;
  const data = await chrome.storage.session.get(SESSION_KEY);
  const raw = data?.[SESSION_KEY] || {};
  tabStates = new Map();
  for (const [idStr, st] of Object.entries(raw)) {
    tabStates.set(Number(idStr), { ...DEFAULT_TAB_STATE, ...st });
  }
  stateLoaded = true;
}

async function saveState() {
  const obj = {};
  for (const [tabId, st] of tabStates.entries()) {
    obj[String(tabId)] = st;
  }
  await chrome.storage.session.set({ [SESSION_KEY]: obj });
}

async function getDefaultLimiter() {
  const data = await chrome.storage.local.get(PREF_LIMITER_KEY);
  return typeof data[PREF_LIMITER_KEY] === 'boolean' ? data[PREF_LIMITER_KEY] : true;
}

async function setDefaultLimiter(enabled) {
  await chrome.storage.local.set({ [PREF_LIMITER_KEY]: Boolean(enabled) });
}

function getTabState(tabId) {
  return tabStates.get(tabId) || { ...DEFAULT_TAB_STATE };
}

async function updateBadge(tabId, state) {
  try {
    if (!state || !state.active) {
      await chrome.action.setBadgeText({ tabId, text: '' });
      return;
    }

    if (state.muted || state.volume === 0) {
      await chrome.action.setBadgeText({ tabId, text: 'MUTE' });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: '#ef4444' });
      return;
    }

    const text = `${Math.round(state.volume)}`;
    await chrome.action.setBadgeText({ tabId, text });

    let color = '#0ea5e9'; // <= 100%
    if (state.volume > 1200) {
      color = '#ef4444';
    } else if (state.volume > 600) {
      color = '#f97316';
    } else if (state.volume > 100) {
      color = '#6366f1';
    }
    await chrome.action.setBadgeBackgroundColor({ tabId, color });
  } catch (_) {
    // Tab may have been closed.
  }
}

async function hasOffscreenDocument() {
  const url = chrome.runtime.getURL(OFFSCREEN_PATH);
  if (chrome.runtime.getContexts) {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [url],
    });
    return contexts.length > 0;
  }
  return false;
}

async function ensureOffscreenDocument() {
  if (await hasOffscreenDocument()) {
    return;
  }

  if (creatingOffscreen) {
    await creatingOffscreen;
    return;
  }

  creatingOffscreen = chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: ['USER_MEDIA'],
    justification: 'Boost and process tab audio using Web Audio API GainNode.',
  });

  try {
    await creatingOffscreen;
  } finally {
    creatingOffscreen = null;
  }
}

async function maybeCloseOffscreenDocument() {
  const hasActive = Array.from(tabStates.values()).some((st) => st.active);
  if (hasActive) return;

  try {
    if (await hasOffscreenDocument()) {
      await chrome.offscreen.closeDocument();
    }
  } catch (_) {
    // Ignore close races.
  }
}

async function sendToOffscreen(payload) {
  await ensureOffscreenDocument();
  return chrome.runtime.sendMessage({ target: 'offscreen', ...payload });
}

async function syncWithOffscreen() {
  await loadState();
  if (!(await hasOffscreenDocument())) {
    // Offscreen doc is gone, so no active captures exist anymore.
    let changed = false;
    for (const [tabId, st] of tabStates.entries()) {
      if (st.active) {
        tabStates.delete(tabId);
        await updateBadge(tabId, null);
        changed = true;
      }
    }
    if (changed) await saveState();
    return;
  }

  try {
    const res = await chrome.runtime.sendMessage({
      target: 'offscreen',
      action: 'get-active-tabs',
    });
    if (res?.ok && Array.isArray(res.tabIds)) {
      const liveSet = new Set(res.tabIds);
      let changed = false;
      for (const [tabId, st] of tabStates.entries()) {
        if (st.active && !liveSet.has(tabId)) {
          tabStates.delete(tabId);
          await updateBadge(tabId, null);
          changed = true;
        }
      }
      if (changed) await saveState();
    }
  } catch (_) {
    // Ignore temporary wake-up errors.
  }
}

function isRestrictedUrl(url = '') {
  if (!url) return false;
  return (
    url.startsWith('chrome://') ||
    url.startsWith('edge://') ||
    url.startsWith('about:') ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('https://chromewebstore.google.com') ||
    url.startsWith('https://chrome.google.com/webstore')
  );
}

function t(key, substitutions) {
  return chrome.i18n.getMessage(key, substitutions) || key;
}

async function startAndApplyTab(tabId, streamId, updates) {
  await loadState();
  const defaultLimiter = await getDefaultLimiter();
  const current = tabStates.get(tabId) || { ...DEFAULT_TAB_STATE, limiter: defaultLimiter };
  const next = {
    ...mergeTabState(current, updates),
    active: true,
  };

  if (typeof updates.limiter === 'boolean') {
    await setDefaultLimiter(updates.limiter);
  }

  const res = await sendToOffscreen({
    action: 'start-capture',
    tabId,
    streamId,
    volume: next.volume,
    muted: next.muted,
    bassBoost: next.bassBoost,
    vocalBoost: next.vocalBoost,
    nightMode: next.nightMode,
    limiter: next.limiter,
    mono: next.mono,
    balance: next.balance,
    eq: next.eq,
  });

  if (!res?.ok) {
    throw new Error(res?.error || t('errStartCapture'));
  }

  tabStates.set(tabId, next);
  await saveState();
  await updateBadge(tabId, next);
  return next;
}

async function updateTabParams(tabId, updates) {
  await loadState();
  const current = tabStates.get(tabId);
  if (!current || !current.active) {
    return { ok: false, error: 'NOT_ACTIVE' };
  }

  const next = mergeTabState(current, updates);

  if (typeof updates.limiter === 'boolean') {
    await setDefaultLimiter(updates.limiter);
  }

  const res = await sendToOffscreen({
    action: 'update-params',
    tabId,
    volume: next.volume,
    muted: next.muted,
    bassBoost: next.bassBoost,
    vocalBoost: next.vocalBoost,
    nightMode: next.nightMode,
    limiter: next.limiter,
    mono: next.mono,
    balance: next.balance,
    eq: next.eq,
  });

  if (!res?.ok) {
    if (res?.error === 'NOT_CAPTURED') {
      tabStates.delete(tabId);
      await saveState();
      await updateBadge(tabId, null);
    }
    return res;
  }

  tabStates.set(tabId, next);
  await saveState();
  await updateBadge(tabId, next);
  return { ok: true, state: next };
}

async function stopTab(tabId) {
  await loadState();
  if (await hasOffscreenDocument()) {
    try {
      await chrome.runtime.sendMessage({
        target: 'offscreen',
        action: 'stop-capture',
        tabId,
      });
    } catch (_) {
      // Ignore if offscreen closed.
    }
  }

  tabStates.delete(tabId);
  await saveState();
  await updateBadge(tabId, null);
  await maybeCloseOffscreenDocument();
  return { ok: true };
}

async function getTabsOverview() {
  await syncWithOffscreen();
  const allTabs = await chrome.tabs.query({});
  const result = [];

  for (const tab of allTabs) {
    const st = tabStates.get(tab.id);
    const isBoosted = Boolean(st?.active);
    if (isBoosted || tab.audible) {
      result.push({
        id: tab.id,
        windowId: tab.windowId,
        title: tab.title || t('untitledTab'),
        url: tab.url || '',
        favIconUrl: tab.favIconUrl || '',
        audible: Boolean(tab.audible),
        active: Boolean(tab.active),
        boosted: isBoosted,
        volume: isBoosted ? st.volume : 100,
        muted: isBoosted ? st.muted : false,
        bassBoost: isBoosted ? st.bassBoost : false,
      });
    }
  }

  // Sort boosted tabs first, then audible tabs
  result.sort((a, b) => Number(b.boosted) - Number(a.boosted));
  return result;
}

// Clean up when a tab is closed.
chrome.tabs.onRemoved.addListener((tabId) => {
  loadState().then(async () => {
    if (tabStates.has(tabId)) {
      await stopTab(tabId);
    }
  });
});

// Keyboard shortcuts
chrome.commands.onCommand.addListener(async (command) => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab?.id || isRestrictedUrl(tab.url)) return;

    await syncWithOffscreen();
    const current = getTabState(tab.id);
    const defaultLimiter = await getDefaultLimiter();

    let nextUpdates = null;
    if (command === 'volume-up') {
      nextUpdates = { volume: Math.min(2000, current.volume + 25), muted: false };
    } else if (command === 'volume-down') {
      nextUpdates = { volume: Math.max(0, current.volume - 25), muted: false };
    } else if (command === 'toggle-mute') {
      if (current.muted || current.volume === 0) {
        nextUpdates = { muted: false, volume: current.volume === 0 ? 100 : current.volume };
      } else {
        nextUpdates = { muted: true };
      }
    }

    if (!nextUpdates) return;

    if (current.active) {
      await updateTabParams(tab.id, nextUpdates);
    } else {
      const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
      await startAndApplyTab(tab.id, streamId, { ...nextUpdates, limiter: defaultLimiter });
    }
  } catch (_) {
    // Some pages or shortcut contexts cannot be captured without popup gesture.
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.target !== 'background') {
    return false;
  }

  (async () => {
    try {
      switch (message.action) {
        case 'get-state': {
          await syncWithOffscreen();
          const defaultLimiter = await getDefaultLimiter();
          const stored = tabStates.get(message.tabId);
          const state = stored || { ...DEFAULT_TAB_STATE, limiter: defaultLimiter };
          sendResponse({ ok: true, state });
          break;
        }
        case 'start-and-apply': {
          const state = await startAndApplyTab(message.tabId, message.streamId, message.updates || {});
          sendResponse({ ok: true, state });
          break;
        }
        case 'update-tab': {
          const res = await updateTabParams(message.tabId, message.updates || {});
          sendResponse(res);
          break;
        }
        case 'stop-tab': {
          const res = await stopTab(message.tabId);
          sendResponse(res);
          break;
        }
        case 'get-level': {
          if (!(await hasOffscreenDocument())) {
            sendResponse({ ok: true, active: false, level: 0, peak: 0, clipping: false });
            break;
          }
          const res = await chrome.runtime.sendMessage({
            target: 'offscreen',
            action: 'get-level',
            tabId: message.tabId,
          });
          sendResponse(res || { ok: true, active: false, level: 0, peak: 0, clipping: false });
          break;
        }
        case 'get-tabs-overview': {
          const tabs = await getTabsOverview();
          sendResponse({ ok: true, tabs });
          break;
        }
        case 'focus-tab': {
          await chrome.tabs.update(message.tabId, { active: true });
          if (typeof message.windowId === 'number') {
            await chrome.windows.update(message.windowId, { focused: true });
          }
          sendResponse({ ok: true });
          break;
        }
        case 'stream-ended': {
          await loadState();
          tabStates.delete(message.tabId);
          await saveState();
          await updateBadge(message.tabId, null);
          await maybeCloseOffscreenDocument();
          sendResponse({ ok: true });
          break;
        }
        default:
          sendResponse({ ok: false, error: 'UNKNOWN_ACTION' });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();

  return true;
});

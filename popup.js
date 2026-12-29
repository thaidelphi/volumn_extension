'use strict';

function t(key, substitutions) {
  return chrome.i18n.getMessage(key, substitutions) || key;
}

function applyI18n() {
  const uiLang = chrome.i18n.getUILanguage?.();
  if (uiLang) {
    document.documentElement.lang = uiLang;
  }

  document.querySelectorAll('[data-i18n]').forEach((node) => {
    const key = node.dataset.i18n;
    const msg = chrome.i18n.getMessage(key);
    if (msg) {
      node.textContent = msg;
    }
  });

  document.querySelectorAll('[data-i18n-title]').forEach((node) => {
    const key = node.dataset.i18nTitle;
    const msg = chrome.i18n.getMessage(key);
    if (msg) {
      node.title = msg;
    }
  });

  document.querySelectorAll('[data-i18n-aria-label]').forEach((node) => {
    const key = node.dataset.i18nAriaLabel;
    const msg = chrome.i18n.getMessage(key);
    if (msg) {
      node.setAttribute('aria-label', msg);
    }
  });
}

const el = {
  statusBadge: document.getElementById('statusBadge'),
  tabFavicon: document.getElementById('tabFavicon'),
  tabFaviconFallback: document.getElementById('tabFaviconFallback'),
  tabTitle: document.getElementById('tabTitle'),
  tabHost: document.getElementById('tabHost'),
  restrictedBanner: document.getElementById('restrictedBanner'),
  errorBanner: document.getElementById('errorBanner'),
  controlsArea: document.getElementById('controlsArea'),
  togglesArea: document.getElementById('togglesArea'),
  volumeValue: document.getElementById('volumeValue'),
  meterBar: document.getElementById('meterBar'),
  clipDot: document.getElementById('clipDot'),
  volumeSlider: document.getElementById('volumeSlider'),
  presets: document.querySelectorAll('.preset-btn'),
  muteBtn: document.getElementById('muteBtn'),
  muteIcon: document.getElementById('muteIcon'),
  muteText: document.getElementById('muteText'),
  resetBtn: document.getElementById('resetBtn'),
  bassToggle: document.getElementById('bassToggle'),
  limiterToggle: document.getElementById('limiterToggle'),
  tabsList: document.getElementById('tabsList'),
  activeCountBadge: document.getElementById('activeCountBadge'),
};

let currentTab = null;
let isRestricted = false;
let state = {
  volume: 100,
  muted: false,
  bassBoost: false,
  limiter: true,
  active: false,
};

let startPromise = null;
let pendingUpdates = null;
let meterTimer = null;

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

function getHostname(url = '') {
  try {
    return new URL(url).hostname || url;
  } catch (_) {
    return url;
  }
}

function showError(msg) {
  if (!msg) {
    el.errorBanner.classList.add('hidden');
    el.errorBanner.textContent = '';
    return;
  }
  el.errorBanner.textContent = msg;
  el.errorBanner.classList.remove('hidden');
}

function updateSliderFill(value) {
  const pct = (Math.max(0, Math.min(2000, value)) / 2000) * 100;
  let fillColor = 'linear-gradient(90deg, #0ea5e9, #6366f1)';
  if (value > 1200) {
    fillColor = 'linear-gradient(90deg, #f97316, #ef4444)';
  } else if (value > 600) {
    fillColor = 'linear-gradient(90deg, #6366f1, #f97316)';
  }
  el.volumeSlider.style.background = `${fillColor} 0 / ${pct}% 100% no-repeat, #27354f`;
}

function renderState() {
  const vol = Math.round(state.volume);
  el.volumeSlider.value = String(vol);
  updateSliderFill(vol);

  el.volumeValue.classList.remove('is-muted', 'boost-mid', 'boost-high');
  if (state.muted || vol === 0) {
    el.volumeValue.textContent = t('statusMuted');
    el.volumeValue.classList.add('is-muted');
  } else {
    el.volumeValue.innerHTML = `${vol}<span>%</span>`;
    if (vol > 1200) {
      el.volumeValue.classList.add('boost-high');
    } else if (vol > 100) {
      el.volumeValue.classList.add('boost-mid');
    }
  }

  el.presets.forEach((btn) => {
    const presetVol = Number(btn.dataset.vol);
    btn.classList.toggle('selected', !state.muted && vol === presetVol);
  });

  el.muteBtn.classList.toggle('active-mute', state.muted);
  el.muteIcon.textContent = state.muted ? '🔊' : '🔇';
  el.muteText.textContent = state.muted ? t('btnUnmute') : t('btnMute');

  el.bassToggle.checked = Boolean(state.bassBoost);
  el.limiterToggle.checked = Boolean(state.limiter);

  el.resetBtn.disabled = !state.active && vol === 100 && !state.muted && !state.bassBoost;

  el.statusBadge.classList.remove('active', 'muted');
  if (!state.active) {
    el.statusBadge.textContent = t('statusNormal');
  } else if (state.muted || vol === 0) {
    el.statusBadge.textContent = t('statusMuted');
    el.statusBadge.classList.add('muted');
  } else {
    el.statusBadge.textContent = t('statusActive');
    el.statusBadge.classList.add('active');
  }
}

async function sendBg(message) {
  return chrome.runtime.sendMessage({ target: 'background', ...message });
}

function getTabStreamId(tabId) {
  return new Promise((resolve, reject) => {
    chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }, (streamId) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!streamId) {
        reject(new Error(t('errNoPermission')));
        return;
      }
      resolve(streamId);
    });
  });
}

async function applyUpdates(updates) {
  if (!currentTab?.id || isRestricted) return;
  showError('');

  state = { ...state, ...updates };
  renderState();

  // If already capturing, push updates directly.
  if (state.active && !startPromise) {
    const res = await sendBg({
      action: 'update-tab',
      tabId: currentTab.id,
      updates,
    });
    if (res?.ok && res.state) {
      state = res.state;
      renderState();
      refreshTabsOverview();
      return;
    }
    if (res?.error === 'NOT_CAPTURED' || res?.error === 'NOT_ACTIVE') {
      state.active = false;
    } else if (res?.error) {
      showError(t('errGeneric', [res.error]));
      return;
    }
  }

  // If a capture start is currently in flight, queue latest updates.
  if (startPromise) {
    pendingUpdates = { ...(pendingUpdates || {}), ...updates };
    return;
  }

  // Start capturing this tab for the first time.
  startPromise = (async () => {
    try {
      const streamId = await getTabStreamId(currentTab.id);
      const initialUpdates = {
        volume: state.volume,
        muted: state.muted,
        bassBoost: state.bassBoost,
        limiter: state.limiter,
        ...updates,
      };
      const res = await sendBg({
        action: 'start-and-apply',
        tabId: currentTab.id,
        streamId,
        updates: initialUpdates,
      });
      if (!res?.ok) {
        throw new Error(res?.error || t('errStartCapture'));
      }
      state = res.state;
      renderState();
      startMeterPolling();
      refreshTabsOverview();

      // Apply any queued slider/toggle updates made while initializing.
      if (pendingUpdates) {
        const queued = pendingUpdates;
        pendingUpdates = null;
        const qRes = await sendBg({
          action: 'update-tab',
          tabId: currentTab.id,
          updates: queued,
        });
        if (qRes?.ok && qRes.state) {
          state = qRes.state;
          renderState();
        }
      }
    } catch (err) {
      state.active = false;
      renderState();
      showError(t('errCaptureFailed', [err?.message || String(err)]));
    } finally {
      startPromise = null;
      pendingUpdates = null;
    }
  })();

  await startPromise;
}

async function stopCurrentTab() {
  if (!currentTab?.id) return;
  showError('');
  await sendBg({ action: 'stop-tab', tabId: currentTab.id });
  state = {
    ...state,
    volume: 100,
    muted: false,
    bassBoost: false,
    active: false,
  };
  el.meterBar.style.width = '0%';
  el.clipDot.classList.add('hidden');
  renderState();
  refreshTabsOverview();
}

function startMeterPolling() {
  if (meterTimer) return;
  meterTimer = setInterval(async () => {
    if (!currentTab?.id || !state.active) {
      el.meterBar.style.width = '0%';
      el.clipDot.classList.add('hidden');
      return;
    }
    try {
      const res = await sendBg({ action: 'get-level', tabId: currentTab.id });
      if (res?.ok && res.active) {
        el.meterBar.style.width = `${Math.round(res.level * 100)}%`;
        el.clipDot.classList.toggle('hidden', !res.clipping);
      } else {
        el.meterBar.style.width = '0%';
        el.clipDot.classList.add('hidden');
      }
    } catch (_) {
      // Popup closing or worker idle.
    }
  }, 85);
}

async function refreshTabsOverview() {
  try {
    const res = await sendBg({ action: 'get-tabs-overview' });
    if (!res?.ok) return;

    const tabs = res.tabs || [];
    el.activeCountBadge.textContent = String(tabs.length);

    if (tabs.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = t('tabsEmpty');
      el.tabsList.replaceChildren(empty);
      return;
    }

    el.tabsList.innerHTML = '';
    for (const tab of tabs) {
      const row = document.createElement('div');
      row.className = `tab-row${tab.id === currentTab?.id ? ' current' : ''}`;
      row.title = t('tabRowSwitchTitle');

      if (tab.favIconUrl && !tab.favIconUrl.startsWith('chrome://')) {
        const img = document.createElement('img');
        img.src = tab.favIconUrl;
        img.alt = '';
        img.addEventListener('error', () => img.remove());
        row.appendChild(img);
      }

      const title = document.createElement('div');
      title.className = 'tab-row-title';
      title.textContent = tab.title;
      row.appendChild(title);

      const badge = document.createElement('span');
      if (tab.boosted) {
        if (tab.muted || tab.volume === 0) {
          badge.className = 'tab-row-vol muted';
          badge.textContent = 'MUTE';
        } else {
          badge.className = 'tab-row-vol';
          badge.textContent = `${tab.volume}%`;
        }
      } else {
        badge.className = 'tab-row-vol native';
        badge.textContent = '🔊';
      }
      row.appendChild(badge);

      if (tab.boosted) {
        const stopBtn = document.createElement('button');
        stopBtn.type = 'button';
        stopBtn.className = 'tab-stop-btn';
        stopBtn.textContent = t('btnStop');
        stopBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          await sendBg({ action: 'stop-tab', tabId: tab.id });
          if (tab.id === currentTab?.id) {
            state = { ...state, volume: 100, muted: false, bassBoost: false, active: false };
            renderState();
          }
          refreshTabsOverview();
        });
        row.appendChild(stopBtn);
      }

      row.addEventListener('click', () => {
        sendBg({ action: 'focus-tab', tabId: tab.id, windowId: tab.windowId });
      });

      el.tabsList.appendChild(row);
    }
  } catch (_) {
    // Ignore transient errors.
  }
}

function bindEvents() {
  el.volumeSlider.addEventListener('input', () => {
    const vol = Number(el.volumeSlider.value);
    applyUpdates({ volume: vol, muted: vol === 0 ? true : false });
  });

  el.presets.forEach((btn) => {
    btn.addEventListener('click', () => {
      const vol = Number(btn.dataset.vol);
      applyUpdates({ volume: vol, muted: false });
    });
  });

  el.muteBtn.addEventListener('click', () => {
    if (state.muted || state.volume === 0) {
      applyUpdates({ muted: false, volume: state.volume === 0 ? 100 : state.volume });
    } else {
      applyUpdates({ muted: true });
    }
  });

  el.resetBtn.addEventListener('click', () => {
    stopCurrentTab();
  });

  el.bassToggle.addEventListener('change', () => {
    applyUpdates({ bassBoost: el.bassToggle.checked });
  });

  el.limiterToggle.addEventListener('change', () => {
    if (state.active) {
      applyUpdates({ limiter: el.limiterToggle.checked });
    } else {
      // Save preference for future captures without starting capture immediately.
      chrome.storage.local.set({ defaultLimiter: el.limiterToggle.checked });
      state.limiter = el.limiterToggle.checked;
    }
  });

  window.addEventListener('pagehide', () => {
    if (meterTimer) {
      clearInterval(meterTimer);
      meterTimer = null;
    }
  });
}

async function init() {
  applyI18n();
  bindEvents();

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTab = tab || null;

  if (!currentTab) {
    el.tabTitle.textContent = t('noActiveTab');
    el.controlsArea.classList.add('disabled-area');
    el.togglesArea.classList.add('disabled-area');
    return;
  }

  el.tabTitle.textContent = currentTab.title || t('untitledTab');
  el.tabHost.textContent = getHostname(currentTab.url || '');

  if (currentTab.favIconUrl && !currentTab.favIconUrl.startsWith('chrome://')) {
    el.tabFavicon.src = currentTab.favIconUrl;
    el.tabFavicon.classList.remove('hidden');
    el.tabFaviconFallback.classList.add('hidden');
    el.tabFavicon.addEventListener('error', () => {
      el.tabFavicon.classList.add('hidden');
      el.tabFaviconFallback.classList.remove('hidden');
    });
  }

  isRestricted = isRestrictedUrl(currentTab.url || '');
  if (isRestricted) {
    el.restrictedBanner.classList.remove('hidden');
    el.controlsArea.classList.add('disabled-area');
    el.togglesArea.classList.add('disabled-area');
  } else {
    const res = await sendBg({ action: 'get-state', tabId: currentTab.id });
    if (res?.ok && res.state) {
      state = res.state;
    }
    if (state.active) {
      startMeterPolling();
    }
  }

  renderState();
  refreshTabsOverview();
}

init();

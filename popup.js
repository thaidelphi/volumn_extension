'use strict';

const LANG_PREF_KEY = 'uiLocale';
const DEFAULT_EQ = [0, 0, 0, 0, 0];

const EQ_PRESETS = {
  flat: [0, 0, 0, 0, 0],
  music: [4, 2, -1, 3, 5],
  voice: [-3, 1, 5, 4, 1],
  movie: [5, 2, 0, 3, 4],
  bass: [8, 5, 0, -1, -1],
  night: [-2, 1, 4, 2, -3],
};

let customMessages = null; // null = use chrome.i18n (auto)
let activeLocale = 'auto';

function t(key, substitutions) {
  if (customMessages && customMessages[key]?.message) {
    let msg = customMessages[key].message;
    const entry = customMessages[key];
    if (substitutions && entry.placeholders) {
      const list = Array.isArray(substitutions) ? substitutions : [substitutions];
      for (const [name, meta] of Object.entries(entry.placeholders)) {
        const match = String(meta?.content || '').match(/^\$(\d+)$/);
        if (match) {
          const val = list[Number(match[1]) - 1] ?? '';
          msg = msg.replace(new RegExp(`\\$${name}\\$`, 'gi'), String(val));
        }
      }
    }
    return msg;
  }
  return chrome.i18n.getMessage(key, substitutions) || key;
}

async function loadLocale(locale) {
  activeLocale = locale || 'auto';
  if (activeLocale === 'auto') {
    customMessages = null;
  } else {
    try {
      const url = chrome.runtime.getURL(`_locales/${activeLocale}/messages.json`);
      const res = await fetch(url);
      if (!res.ok) throw new Error('Locale fetch failed');
      customMessages = await res.json();
    } catch (_) {
      customMessages = null;
      activeLocale = 'auto';
    }
  }
  applyI18n();
}

function applyI18n() {
  const uiLang = activeLocale === 'auto'
    ? (chrome.i18n.getUILanguage?.() || 'en')
    : activeLocale.replace('_', '-');
  document.documentElement.lang = uiLang;

  document.querySelectorAll('[data-i18n]').forEach((node) => {
    const key = node.dataset.i18n;
    const msg = t(key);
    if (msg && msg !== key) {
      node.textContent = msg;
    }
  });

  document.querySelectorAll('[data-i18n-title]').forEach((node) => {
    const key = node.dataset.i18nTitle;
    const msg = t(key);
    if (msg && msg !== key) {
      node.title = msg;
    }
  });

  document.querySelectorAll('[data-i18n-aria-label]').forEach((node) => {
    const key = node.dataset.i18nAriaLabel;
    const msg = t(key);
    if (msg && msg !== key) {
      node.setAttribute('aria-label', msg);
    }
  });
}

const el = {
  langSelect: document.getElementById('langSelect'),
  statusBadge: document.getElementById('statusBadge'),
  tabFavicon: document.getElementById('tabFavicon'),
  tabFaviconFallback: document.getElementById('tabFaviconFallback'),
  tabTitle: document.getElementById('tabTitle'),
  tabHost: document.getElementById('tabHost'),
  restrictedBanner: document.getElementById('restrictedBanner'),
  errorBanner: document.getElementById('errorBanner'),
  navTabs: document.querySelectorAll('.nav-tab'),
  panelMain: document.getElementById('panelMain'),
  panelEq: document.getElementById('panelEq'),
  controlsArea: document.getElementById('controlsArea'),
  togglesArea: document.getElementById('togglesArea'),
  eqArea: document.getElementById('eqArea'),
  channelArea: document.getElementById('channelArea'),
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
  vocalToggle: document.getElementById('vocalToggle'),
  nightToggle: document.getElementById('nightToggle'),
  limiterToggle: document.getElementById('limiterToggle'),
  eqResetBtn: document.getElementById('eqResetBtn'),
  eqPresetBtns: document.querySelectorAll('.eq-preset-btn'),
  eqSliders: document.querySelectorAll('.eq-slider'),
  stereoBtn: document.getElementById('stereoBtn'),
  monoBtn: document.getElementById('monoBtn'),
  balanceSlider: document.getElementById('balanceSlider'),
  balanceVal: document.getElementById('balanceVal'),
  balanceResetBtn: document.getElementById('balanceResetBtn'),
  tabsList: document.getElementById('tabsList'),
  activeCountBadge: document.getElementById('activeCountBadge'),
};

let currentTab = null;
let isRestricted = false;
let state = {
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

function isEqEqual(a, b) {
  return Array.isArray(a) && a.length === 5 && b.every((v, i) => Number(a[i]) === v);
}

function formatBalance(val) {
  const n = Math.round(Number(val) || 0);
  if (n === 0) return t('balanceCenter');
  if (n < 0) return `${t('balanceLeft')} ${Math.abs(n)}%`;
  return `${t('balanceRight')} ${n}%`;
}

function updateBalanceFill(val) {
  const n = Math.max(-100, Math.min(100, Number(val) || 0));
  const left = Math.min(50, 50 + n / 2);
  const right = Math.max(50, 50 + n / 2);
  el.balanceSlider.style.background =
    `linear-gradient(90deg, #27354f 0%, #27354f ${left}%, #38bdf8 ${left}%, #6366f1 ${right}%, #27354f ${right}%, #27354f 100%)`;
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
  el.vocalToggle.checked = Boolean(state.vocalBoost);
  el.nightToggle.checked = Boolean(state.nightMode);
  el.limiterToggle.checked = Boolean(state.limiter);

  const eq = Array.isArray(state.eq) && state.eq.length === 5 ? state.eq : DEFAULT_EQ;
  el.eqSliders.forEach((slider) => {
    const idx = Number(slider.dataset.band);
    const val = Math.round(Number(eq[idx]) || 0);
    slider.value = String(val);
    const label = document.getElementById(`eqVal${idx}`);
    if (label) {
      label.textContent = `${val > 0 ? '+' : ''}${val}dB`;
    }
    const pct = ((val + 12) / 24) * 100;
    slider.style.background = `linear-gradient(90deg, #0ea5e9, #6366f1) 0 / ${pct}% 100% no-repeat, #27354f`;
  });

  el.eqPresetBtns.forEach((btn) => {
    const preset = EQ_PRESETS[btn.dataset.eq];
    btn.classList.toggle('selected', Boolean(preset && isEqEqual(eq, preset)));
  });

  el.stereoBtn.classList.toggle('active', !state.mono);
  el.monoBtn.classList.toggle('active', Boolean(state.mono));

  const bal = Math.round(Number(state.balance) || 0);
  el.balanceSlider.value = String(bal);
  el.balanceVal.textContent = formatBalance(bal);
  updateBalanceFill(bal);

  const hasEffect =
    vol !== 100 ||
    state.muted ||
    state.bassBoost ||
    state.vocalBoost ||
    state.nightMode ||
    state.mono ||
    bal !== 0 ||
    !isEqEqual(eq, DEFAULT_EQ);
  el.resetBtn.disabled = !state.active && !hasEffect;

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

  if (startPromise) {
    pendingUpdates = { ...(pendingUpdates || {}), ...updates };
    return;
  }

  startPromise = (async () => {
    try {
      const streamId = await getTabStreamId(currentTab.id);
      const initialUpdates = {
        volume: state.volume,
        muted: state.muted,
        bassBoost: state.bassBoost,
        vocalBoost: state.vocalBoost,
        nightMode: state.nightMode,
        limiter: state.limiter,
        mono: state.mono,
        balance: state.balance,
        eq: state.eq,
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
    vocalBoost: false,
    nightMode: false,
    mono: false,
    balance: 0,
    eq: [...DEFAULT_EQ],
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
            state = {
              ...state,
              volume: 100,
              muted: false,
              bassBoost: false,
              vocalBoost: false,
              nightMode: false,
              mono: false,
              balance: 0,
              eq: [...DEFAULT_EQ],
              active: false,
            };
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

function switchTab(name) {
  const showEq = name === 'eq';
  el.panelMain.classList.toggle('hidden', showEq);
  el.panelEq.classList.toggle('hidden', !showEq);
  el.navTabs.forEach((btn) => {
    const active = btn.dataset.tab === name;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
}

function bindEvents() {
  el.langSelect.addEventListener('change', async () => {
    const chosen = el.langSelect.value;
    await chrome.storage.local.set({ [LANG_PREF_KEY]: chosen });
    await loadLocale(chosen);
    if (!currentTab) {
      el.tabTitle.textContent = t('noActiveTab');
    } else if (!currentTab.title) {
      el.tabTitle.textContent = t('untitledTab');
    }
    renderState();
    refreshTabsOverview();
  });

  el.navTabs.forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  el.volumeSlider.addEventListener('input', () => {
    const vol = Number(el.volumeSlider.value);
    applyUpdates({ volume: vol, muted: vol === 0 });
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

  el.vocalToggle.addEventListener('change', () => {
    applyUpdates({ vocalBoost: el.vocalToggle.checked });
  });

  el.nightToggle.addEventListener('change', () => {
    applyUpdates({ nightMode: el.nightToggle.checked });
  });

  el.limiterToggle.addEventListener('change', () => {
    if (state.active) {
      applyUpdates({ limiter: el.limiterToggle.checked });
    } else {
      chrome.storage.local.set({ defaultLimiter: el.limiterToggle.checked });
      state.limiter = el.limiterToggle.checked;
    }
  });

  el.eqSliders.forEach((slider) => {
    slider.addEventListener('input', () => {
      const idx = Number(slider.dataset.band);
      const nextEq = [...(state.eq || DEFAULT_EQ)];
      nextEq[idx] = Number(slider.value);
      applyUpdates({ eq: nextEq });
    });
  });

  el.eqPresetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const preset = EQ_PRESETS[btn.dataset.eq];
      if (preset) {
        applyUpdates({ eq: [...preset] });
      }
    });
  });

  el.eqResetBtn.addEventListener('click', () => {
    applyUpdates({ eq: [...DEFAULT_EQ] });
  });

  el.stereoBtn.addEventListener('click', () => {
    applyUpdates({ mono: false });
  });

  el.monoBtn.addEventListener('click', () => {
    applyUpdates({ mono: true });
  });

  el.balanceSlider.addEventListener('input', () => {
    applyUpdates({ balance: Number(el.balanceSlider.value) });
  });

  el.balanceResetBtn.addEventListener('click', () => {
    applyUpdates({ balance: 0 });
  });

  window.addEventListener('pagehide', () => {
    if (meterTimer) {
      clearInterval(meterTimer);
      meterTimer = null;
    }
  });
}

async function init() {
  const pref = await chrome.storage.local.get(LANG_PREF_KEY);
  const savedLocale = pref?.[LANG_PREF_KEY] || 'auto';
  el.langSelect.value = savedLocale;
  await loadLocale(savedLocale);

  bindEvents();

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTab = tab || null;

  if (!currentTab) {
    el.tabTitle.textContent = t('noActiveTab');
    el.controlsArea.classList.add('disabled-area');
    el.togglesArea.classList.add('disabled-area');
    el.eqArea.classList.add('disabled-area');
    el.channelArea.classList.add('disabled-area');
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
    el.eqArea.classList.add('disabled-area');
    el.channelArea.classList.add('disabled-area');
  } else {
    const res = await sendBg({ action: 'get-state', tabId: currentTab.id });
    if (res?.ok && res.state) {
      state = {
        ...state,
        ...res.state,
        eq: Array.isArray(res.state.eq) && res.state.eq.length === 5 ? res.state.eq : [...DEFAULT_EQ],
      };
    }
    if (state.active) {
      startMeterPolling();
    }
  }

  renderState();
  refreshTabsOverview();
}

init();

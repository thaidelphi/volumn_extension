'use strict';

const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000];
const EQ_TYPES = ['lowshelf', 'peaking', 'peaking', 'peaking', 'highshelf'];
const DEFAULT_EQ = [0, 0, 0, 0, 0];

let audioCtx = null;
const tabNodes = new Map();

function ensureAudioContext() {
  if (!audioCtx || audioCtx.state === 'closed') {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioContextClass({ latencyHint: 'interactive' });
  }
  return audioCtx;
}

async function resumeAudioContext() {
  const ctx = ensureAudioContext();
  if (ctx.state === 'suspended') {
    await ctx.resume();
  }
  return ctx;
}

function normalizeEq(eq) {
  if (!Array.isArray(eq) || eq.length !== EQ_FREQUENCIES.length) {
    return [...DEFAULT_EQ];
  }
  return eq.map((v) => Math.max(-12, Math.min(12, Number(v) || 0)));
}

function connectGraph(entry) {
  const {
    source,
    bassFilter,
    vocalFilter,
    eqFilters,
    gainNode,
    nightCompressor,
    nightMakeup,
    monoNode,
    panner,
    limiter,
    analyser,
    nightMode,
    mono,
    limiterEnabled,
  } = entry;
  const ctx = ensureAudioContext();

  const allNodes = [
    source,
    bassFilter,
    vocalFilter,
    ...eqFilters,
    gainNode,
    nightCompressor,
    nightMakeup,
    monoNode,
    panner,
    limiter,
    analyser,
  ];
  for (const node of allNodes) {
    try { node.disconnect(); } catch (_) {}
  }

  let current = source;
  current.connect(bassFilter);
  current = bassFilter;

  current.connect(vocalFilter);
  current = vocalFilter;

  for (const eq of eqFilters) {
    current.connect(eq);
    current = eq;
  }

  current.connect(gainNode);
  current = gainNode;

  if (nightMode) {
    current.connect(nightCompressor);
    nightCompressor.connect(nightMakeup);
    current = nightMakeup;
  }

  if (mono) {
    current.connect(monoNode);
    current = monoNode;
  }

  current.connect(panner);
  current = panner;

  if (limiterEnabled) {
    current.connect(limiter);
    current = limiter;
  }

  current.connect(analyser);
  analyser.connect(ctx.destination);
}

function applyParams(entry, params) {
  const ctx = ensureAudioContext();
  const now = ctx.currentTime;
  let needsReconnect = false;

  if (typeof params.volume === 'number' || typeof params.muted === 'boolean') {
    const muted = Boolean(params.muted);
    const volume = Math.max(0, Math.min(2000, Number(params.volume ?? 100)));
    const targetGain = muted ? 0 : volume / 100;
    entry.gainNode.gain.setTargetAtTime(targetGain, now, 0.015);
  }

  if (typeof params.bassBoost === 'boolean') {
    entry.bassFilter.gain.setTargetAtTime(params.bassBoost ? 9 : 0, now, 0.02);
  }

  if (typeof params.vocalBoost === 'boolean') {
    entry.vocalFilter.gain.setTargetAtTime(params.vocalBoost ? 7 : 0, now, 0.02);
  }

  if (Array.isArray(params.eq)) {
    const gains = normalizeEq(params.eq);
    gains.forEach((g, idx) => {
      entry.eqFilters[idx].gain.setTargetAtTime(g, now, 0.02);
    });
  }

  if (typeof params.balance === 'number') {
    const pan = Math.max(-1, Math.min(1, params.balance / 100));
    entry.panner.pan.setTargetAtTime(pan, now, 0.015);
  }

  if (typeof params.nightMode === 'boolean' && params.nightMode !== entry.nightMode) {
    entry.nightMode = params.nightMode;
    needsReconnect = true;
  }

  if (typeof params.mono === 'boolean' && params.mono !== entry.mono) {
    entry.mono = params.mono;
    needsReconnect = true;
  }

  if (typeof params.limiter === 'boolean' && params.limiter !== entry.limiterEnabled) {
    entry.limiterEnabled = params.limiter;
    needsReconnect = true;
  }

  if (needsReconnect) {
    connectGraph(entry);
  }
}

async function startCapture({
  tabId,
  streamId,
  volume = 100,
  muted = false,
  bassBoost = false,
  vocalBoost = false,
  nightMode = false,
  limiter = true,
  mono = false,
  balance = 0,
  eq = DEFAULT_EQ,
}) {
  if (tabNodes.has(tabId)) {
    const existing = tabNodes.get(tabId);
    applyParams(existing, { volume, muted, bassBoost, vocalBoost, nightMode, limiter, mono, balance, eq });
    return { ok: true, alreadyActive: true };
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: 'tab',
        chromeMediaSourceId: streamId,
      },
    },
    video: false,
  });

  const ctx = await resumeAudioContext();
  const source = ctx.createMediaStreamSource(stream);

  const bassFilter = ctx.createBiquadFilter();
  bassFilter.type = 'lowshelf';
  bassFilter.frequency.value = 120;
  bassFilter.gain.value = bassBoost ? 9 : 0;

  const vocalFilter = ctx.createBiquadFilter();
  vocalFilter.type = 'peaking';
  vocalFilter.frequency.value = 2400;
  vocalFilter.Q.value = 1.1;
  vocalFilter.gain.value = vocalBoost ? 7 : 0;

  const normalizedEq = normalizeEq(eq);
  const eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
    const f = ctx.createBiquadFilter();
    f.type = EQ_TYPES[idx];
    f.frequency.value = freq;
    if (EQ_TYPES[idx] === 'peaking') {
      f.Q.value = 1.0;
    }
    f.gain.value = normalizedEq[idx];
    return f;
  });

  const gainNode = ctx.createGain();
  gainNode.gain.value = muted ? 0 : Math.max(0, Math.min(2000, volume)) / 100;

  // Night mode dynamic range compressor: brings quiet dialogue up and tames loud peaks.
  const nightCompressor = ctx.createDynamicsCompressor();
  nightCompressor.threshold.value = -28;
  nightCompressor.knee.value = 18;
  nightCompressor.ratio.value = 10;
  nightCompressor.attack.value = 0.005;
  nightCompressor.release.value = 0.25;

  const nightMakeup = ctx.createGain();
  nightMakeup.gain.value = 1.45;

  // Mono downmix node using speaker channel interpretation.
  const monoNode = ctx.createGain();
  monoNode.channelCount = 1;
  monoNode.channelCountMode = 'explicit';
  monoNode.channelInterpretation = 'speakers';

  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, Number(balance) / 100 || 0));

  const limiterNode = ctx.createDynamicsCompressor();
  limiterNode.threshold.value = -1.5;
  limiterNode.knee.value = 4;
  limiterNode.ratio.value = 16;
  limiterNode.attack.value = 0.002;
  limiterNode.release.value = 0.12;

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.72;
  const dataArray = new Uint8Array(analyser.frequencyBinCount);

  const entry = {
    stream,
    source,
    bassFilter,
    vocalFilter,
    eqFilters,
    gainNode,
    nightCompressor,
    nightMakeup,
    monoNode,
    panner,
    limiter: limiterNode,
    analyser,
    dataArray,
    nightMode: Boolean(nightMode),
    mono: Boolean(mono),
    limiterEnabled: Boolean(limiter),
  };

  connectGraph(entry);
  tabNodes.set(tabId, entry);

  for (const track of stream.getAudioTracks()) {
    track.addEventListener('ended', () => {
      if (tabNodes.get(tabId) === entry) {
        stopCapture(tabId);
        chrome.runtime.sendMessage({
          target: 'background',
          action: 'stream-ended',
          tabId,
        }).catch(() => {});
      }
    });
  }

  return { ok: true, alreadyActive: false };
}

function stopCapture(tabId) {
  const entry = tabNodes.get(tabId);
  if (!entry) {
    return { ok: true, activeCount: tabNodes.size };
  }

  tabNodes.delete(tabId);

  const allNodes = [
    entry.source,
    entry.bassFilter,
    entry.vocalFilter,
    ...entry.eqFilters,
    entry.gainNode,
    entry.nightCompressor,
    entry.nightMakeup,
    entry.monoNode,
    entry.panner,
    entry.limiter,
    entry.analyser,
  ];
  for (const node of allNodes) {
    try { node.disconnect(); } catch (_) {}
  }

  for (const track of entry.stream.getTracks()) {
    try { track.stop(); } catch (_) {}
  }

  return { ok: true, activeCount: tabNodes.size };
}

function getLevel(tabId) {
  const entry = tabNodes.get(tabId);
  if (!entry) {
    return { ok: true, active: false, level: 0, peak: 0, clipping: false };
  }

  entry.analyser.getByteTimeDomainData(entry.dataArray);
  let sumSquares = 0;
  let maxAbs = 0;
  for (let i = 0; i < entry.dataArray.length; i++) {
    const sample = (entry.dataArray[i] - 128) / 128;
    const abs = Math.abs(sample);
    if (abs > maxAbs) maxAbs = abs;
    sumSquares += sample * sample;
  }

  const rms = Math.sqrt(sumSquares / entry.dataArray.length);
  const level = Math.min(1, rms * 2.2);
  return {
    ok: true,
    active: true,
    level,
    peak: maxAbs,
    clipping: maxAbs >= 0.98,
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.target !== 'offscreen') {
    return false;
  }

  (async () => {
    try {
      switch (message.action) {
        case 'start-capture': {
          const result = await startCapture(message);
          sendResponse(result);
          break;
        }
        case 'update-params': {
          const entry = tabNodes.get(message.tabId);
          if (!entry) {
            sendResponse({ ok: false, error: 'NOT_CAPTURED' });
            break;
          }
          await resumeAudioContext();
          applyParams(entry, message);
          sendResponse({ ok: true });
          break;
        }
        case 'stop-capture': {
          const result = stopCapture(message.tabId);
          sendResponse(result);
          break;
        }
        case 'get-level': {
          sendResponse(getLevel(message.tabId));
          break;
        }
        case 'get-active-tabs': {
          sendResponse({ ok: true, tabIds: Array.from(tabNodes.keys()) });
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

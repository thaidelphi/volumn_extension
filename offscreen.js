'use strict';

let audioCtx = null;
const tabNodes = new Map(); // tabId -> { stream, source, bassFilter, gainNode, limiter, analyser, dataArray, limiterEnabled }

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

function connectGraph(entry) {
  const { source, bassFilter, gainNode, limiter, analyser, limiterEnabled } = entry;
  const ctx = ensureAudioContext();

  try { source.disconnect(); } catch (_) {}
  try { bassFilter.disconnect(); } catch (_) {}
  try { gainNode.disconnect(); } catch (_) {}
  try { limiter.disconnect(); } catch (_) {}
  try { analyser.disconnect(); } catch (_) {}

  source.connect(bassFilter);
  bassFilter.connect(gainNode);

  if (limiterEnabled) {
    gainNode.connect(limiter);
    limiter.connect(analyser);
  } else {
    gainNode.connect(analyser);
  }

  analyser.connect(ctx.destination);
}

function applyParams(entry, params) {
  const ctx = ensureAudioContext();
  const now = ctx.currentTime;

  if (typeof params.volume === 'number' || typeof params.muted === 'boolean') {
    const muted = Boolean(params.muted);
    const volume = Math.max(0, Math.min(2000, Number(params.volume ?? 100)));
    const targetGain = muted ? 0 : volume / 100;
    entry.gainNode.gain.setTargetAtTime(targetGain, now, 0.015);
  }

  if (typeof params.bassBoost === 'boolean') {
    const targetBass = params.bassBoost ? 9 : 0;
    entry.bassFilter.gain.setTargetAtTime(targetBass, now, 0.02);
  }

  if (typeof params.limiter === 'boolean' && params.limiter !== entry.limiterEnabled) {
    entry.limiterEnabled = params.limiter;
    connectGraph(entry);
  }
}

async function startCapture({ tabId, streamId, volume = 100, muted = false, bassBoost = false, limiter = true }) {
  // If already captured, just update parameters.
  if (tabNodes.has(tabId)) {
    const existing = tabNodes.get(tabId);
    applyParams(existing, { volume, muted, bassBoost, limiter });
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

  const gainNode = ctx.createGain();
  gainNode.gain.value = muted ? 0 : Math.max(0, Math.min(2000, volume)) / 100;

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
    gainNode,
    limiter: limiterNode,
    analyser,
    dataArray,
    limiterEnabled: Boolean(limiter),
  };

  connectGraph(entry);
  tabNodes.set(tabId, entry);

  // Clean up if Chrome terminates the tab capture track externally.
  const audioTracks = stream.getAudioTracks();
  for (const track of audioTracks) {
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

  try { entry.source.disconnect(); } catch (_) {}
  try { entry.bassFilter.disconnect(); } catch (_) {}
  try { entry.gainNode.disconnect(); } catch (_) {}
  try { entry.limiter.disconnect(); } catch (_) {}
  try { entry.analyser.disconnect(); } catch (_) {}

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
  // Scale RMS slightly for a responsive visual bar (0..1)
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

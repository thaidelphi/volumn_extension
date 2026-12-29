# Privacy Policy — Volume Booster

**Last updated:** December 29, 2026

Volume Booster ("the Extension") is committed to protecting your privacy.

## Data Collection & Transmission
- **No personal data collected:** The Extension does not collect, store, transmit, sell, or share any personally identifiable information, browsing history, audio recordings, or usage analytics.
- **100% local audio processing:** All audio captured via the browser's `tabCapture` API is processed strictly in memory on your local device using the Web Audio API (`GainNode`, `BiquadFilterNode`, `DynamicsCompressorNode`, and `AnalyserNode`). No audio is ever recorded, saved to disk, or sent over the network.
- **No external servers or third-party trackers:** The Extension makes zero network requests and contains no ads, analytics SDKs, or remote code.

## Local Browser Storage
The Extension stores only minimal functional data inside your browser:
- **Session storage (`chrome.storage.session`):** Temporary per-tab volume level, mute, Bass Boost, Vocal Boost, Night Mode, EQ, Mono, Balance, and Limiter states while the browser session is active. Automatically cleared when tabs or the browser close.
- **Local storage (`chrome.storage.local`):** Your preferred default toggle for the Limiter (`defaultLimiter`) and optional interface language override (`uiLocale`).

## Permissions Used
- **`tabCapture` & `activeTab`:** Capture the active tab's audio stream only after user action to amplify volume and apply audio filters.
- **`offscreen`:** Run the Web Audio API engine continuously while the popup is closed.
- **`tabs`:** Display tab titles, favicons, and audible status in the popup's tab switcher list, and stop audio processing automatically when tabs close.
- **`storage`:** Store per-tab session states and your default Limiter preference locally.

## Contact
If you have any questions about this Privacy Policy, please open an issue or contact the developer at: https://github.com/thaidelphi/volumn_extension/issues

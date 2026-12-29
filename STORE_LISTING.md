# คู่มือส่งขึ้น Chrome Web Store (และ Edge Add-ons)

ไฟล์แพ็กเกจพร้อมอัปโหลดอยู่ที่:
- `dist/volume-booster-v1.1.0.zip`

รูปภาพสำหรับหน้าร้านค้าอยู่ที่:
- `store-assets/promo-small-440x280.png` — Small promo tile (440×280, PNG 24-bit ไม่มี alpha)
- `store-assets/screenshot-1-main-1280x800.png` — Screenshot หน้าควบคุมหลัก (1280×800, PNG 24-bit ไม่มี alpha)
- `store-assets/screenshot-2-eq-1280x800.png` — Screenshot หน้า Equalizer 5 แบนด์ & Mono/Balance (1280×800)
- `store-assets/screenshot-3-multilang-1280x800.png` — Screenshot หน้าภาษาไทย & Night Mode (1280×800)
- `icons/icon128.png` — Store icon (128×128 PNG)

---

## ขั้นตอนการส่งเข้า Chrome Web Store
1. สมัครบัญชีนักพัฒนาที่ [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole)  
   *(มีค่าลงทะเบียนครั้งเดียว \$5 USD จาก Google)*
2. กด **+ New Item** แล้วอัปโหลดไฟล์ `dist/volume-booster-v1.0.0.zip`
3. กรอกข้อมูลตามด้านล่างในแท็บ **Store Listing**, **Privacy**, และ **Distribution**
4. *(แนะนำ)* อัปโหลด `PRIVACY.md` ขึ้น GitHub / GitHub Pages หรือเว็บไซต์ของคุณ แล้วนำลิงก์ URL ไปใส่ในช่อง **Privacy policy URL** (เปลี่ยนอีเมลติดต่อท้ายไฟล์ก่อน)
5. กด **Save draft** → **Submit for review** (โดยปกติใช้เวลาตรวจสอบ 1–3 วันทำการ)

> **หมายเหตุสำหรับ Microsoft Edge Add-ons:** สามารถใช้ไฟล์ `dist/volume-booster-v1.0.0.zip` เดียวกันส่งขึ้น [Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/overview) ได้ฟรี ไม่มีค่าลงทะเบียน

---

## ข้อความสำหรับคัดลอกไปวางในแท็บ Store Listing

### Category
`Productivity` → `Tools` *(หรือ `Accessibility`)*

### Single Purpose Description (แท็บ Privacy)
```
Boost and control audio volume per browser tab (0%–2000%) with optional Bass Boost and an anti-clipping Limiter using the Web Audio API.
```

### Detailed Description (English — Default)
```
Volume Booster lets you amplify website audio up to 2000% independently for each browser tab. Whether a video, livestream, podcast, or online meeting is too quiet, Volume Booster gives you crisp, real-time control right from your toolbar.

Key Features:
• Per-Tab Volume Boost (0% – 2000%): Adjust any tab independently with smooth real-time control and quick preset buttons (100%, 200%, 500%, 1000%, 1500%, 2000%).
• Works Across Websites: Powered by Chrome's official tabCapture and Web Audio API (compatible with YouTube, Twitch, Facebook, streaming sites, and cross-origin players).
• 5-Band Equalizer (60Hz – 14kHz, ±12 dB): Customize sound with presets (Flat, Music, Voice, Movie, Bass, Night).
• Stereo / Mono & Balance (L/R): Fix one-sided audio clips or adjust left/right balance effortlessly.
• Vocal Boost & Night Mode: Enhance speech clarity (2.4 kHz), lift quiet dialogue, and tame sudden loud spikes.
• Bass Boost: Enhance low frequencies (120 Hz low-shelf filter) for richer, deeper sound.
• Anti-Clipping Limiter: Built-in DynamicsCompressorNode helps prevent harsh distortion when boosting above 100%.
• Live Output Meter: Visualizes real-time output level with a clipping warning indicator.
• Audible & Boosted Tabs List: Quickly see which tabs are playing audio or boosted, jump to them, or stop boosting with one click.
• Keyboard Shortcuts: Alt+Shift+Up (+25%), Alt+Shift+Down (-25%), Alt+Shift+M (Mute/Unmute).
• Multi-Language Support + Popup Language Switcher: Auto-detects your browser language or switch manually between English, Thai, Simplified Chinese, Japanese, Korean, Spanish, German, and French.

Privacy First:
• 100% local audio processing in memory.
• Zero data collected, zero tracking, zero ads, and no external network requests.
• Automatically releases tab audio capture when you click Reset / Stop or close a tab.

Notes:
• Browser internal pages (chrome://, edge://, Chrome Web Store) cannot be captured due to browser security restrictions.
• Please enable the Limiter and use extreme boost levels carefully to protect your ears and speakers.
```

### คำอธิบายภาษาไทย (สำหรับกรณีต้องการเพิ่มในรายละเอียด)
```
Volume Booster — ตัวเร่งเสียงเว็บไซต์สูงสุด 2000% แยกอิสระตามแต่ละแท็บ
• เร่งเสียงได้ตั้งแต่ 0% ถึง 2000% พร้อมปุ่มลัด 100%, 200%, 500%, 1000%, 1500%, 2000%
• ใช้งานได้กับแทบทุกเว็บไซต์ เช่น YouTube, Twitch, Facebook และเว็บวิดีโอทั่วไป
• เพิ่มเบส (Bass Boost) และระบบป้องกันเสียงแตก (Limiter)
• แถบวัดระดับเสียงแบบเรียลไทม์ พร้อมรายการแท็บที่มีเสียงให้กดสลับหรือหยุดได้ทันที
• คีย์ลัด Alt+Shift+↑ / ↓ ปรับเสียงทีละ 25% และ Alt+Shift+M ปิด/เปิดเสียง
• เปลี่ยนภาษาอัตโนมัติตามเบราว์เซอร์ (รองรับ 8 ภาษา รวมภาษาไทย)
• ประมวลผลในเครื่อง 100% ไม่เก็บและไม่ส่งข้อมูลผู้ใช้ใดๆ ออกนอกเบราว์เซอร์
```

---

## คำอธิบายสิทธิ์ (Permission Justifications — แท็บ Privacy)

| Permission | ข้อความสำหรับวางในช่อง Justification |
|---|---|
| `tabCapture` | Required to capture the audio stream of the user-selected tab so it can be amplified up to 2000% and processed locally through the Web Audio API (GainNode, Bass Boost, and Limiter). |
| `offscreen` | Required in Manifest V3 to host an offscreen document running the Web Audio API AudioContext so boosted audio continues playing smoothly after the popup closes. |
| `tabs` | Used to display tab titles, favicons, and audible status in the popup's active/audible tab switcher, check for restricted browser pages (e.g. chrome://), and automatically release audio capture when a tab is closed. |
| `activeTab` | Grants temporary access to the currently active tab when the user clicks the extension icon or presses a keyboard shortcut to start audio boosting. |
| `storage` | Used strictly locally to store temporary per-tab audio states in `chrome.storage.session` across service worker restarts, and the user's preferred default Limiter setting in `chrome.storage.local`. |

---

## แบบสอบถามความเป็นส่วนตัว (Privacy Practices — Data Usage)
- **Are you using remote code?** → เลือก **No, I am not using remote code**
- **Data collection:** ไม่ต้องติ๊กเลือกข้อมูลใดๆ (No user data collected)
- **Certify compliance checkboxes:** ติ๊กยืนยันทั้ง 3 ข้อ (ตามนโยบาย Limited Use ของ Chrome Web Store)

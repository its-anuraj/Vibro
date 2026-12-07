# HapticLang (Vibro) — Technical Architecture & Verified Audit Overview

This summary documents strictly verified technologies, architectural components, implemented features, known hardware/platform constraints, and QA results observed directly in the HapticLang (`Vibro`) repository.

---

## 1. Verified Technology Stack

| Area | Verified Implementation | Primary Files |
|---|---|---|
| **Mobile Framework & UI** | React Native `0.88.1`, Expo `~58.1.1`, Expo Router `~58.0.34`, TypeScript `~6.0.3`, NativeWind `^4.2.7`, Tailwind CSS `^3.4` | `package.json`, `app.json`, `src/app/` |
| **State & Client Cache** | Zustand `^5.0.3` (`editor`, `learning`, `notification`, `playback`, `preferences`, `speech`, `translator`), TanStack Query `^5.66.0`, Zod `^4.6.7` | `src/store/`, `src/hooks/useDataQueries.ts`, `src/schemas/` |
| **Haptic Codebook & Playback** | Deterministic 4-slot encoder (`Codebook v1.0`), `27` official seed patterns, `27` `STANDARD_SIGNAL_IDS`, priority queue (`PLAYBACK_PRIORITY`), custom segment validator (`<= 10s`), proportional `PulseTimeline` | `src/features/haptics/codebook/v1.ts`, `encoder.ts`, `hapticEngine.ts`, `playback/coordinator.ts` |
| **Native Android Hardware Drivers** | Kotlin Expo Modules: `HapticWaveformModule` (`VibratorManager` / `VibrationEffect.createWaveform` / `VibrationAttributes.USAGE_ACCESSIBILITY`) and `HapticNotificationListenerService` (`NotificationBridgeHub`, call-state detection, per-app allowlist) | `modules/haptic-waveform/`, `modules/haptic-notifications/` |
| **Message Understanding & Speech** | On-device `contextExtractor` + `messageUnderstanding` (`82` rich event definitions) + multilingual `speechPreprocessor` (currencies, OTP/PIN spacing, abbreviations) + `languageDetector` (`Auto`, `en-IN`, `hi-IN`, `en-GB`, `en-US`, Roman-Hindi phonetic map) + `expo-speech` + `expo-speech-recognition` | `src/features/translator/engine/`, `src/services/voice/` |
| **Local Storage & Cloud Sync** | Expo SQLite (`~58.0.18`), AsyncStorage, Clerk (`@clerk/expo ^4.18.1`), Supabase PostgreSQL with RLS (`001_initial_schema.sql`), `3` Deno Edge Functions (`translate-message`, `sync-user-data`, `save-learning-session`), Google Gemini (`gemini-3.5-flash-lite` on server) | `src/database/`, `supabase/`, `src/features/auth/AuthContext.tsx` |

---

## 2. Implemented vs. Partial vs. Future Scope

- **Implemented & Verified:** Text/voice-to-haptic workflow, hybrid local + optional Gemini semantic analysis (`MessageDetailsCard`), deterministic `Codebook v1.0` waveform synthesis, Android native `VibratorManager` playback + timing-only fallback + `expo-haptics` iOS fallback, custom pattern authoring, `5`-level learning curriculum (`17` lessons), blind/focused Practice drills with SQLite accuracy/latency metrics, Android call/notification classification (`incoming`/`outgoing`/`ongoing`/`missed`/`ended`) + Quiet Hours, redesigned 7-section **Settings**, and local-first SQLite + optional Clerk/Supabase backup.
- **Partially Implemented / Runtime-Bound:** Online AI message classification and cloud sync require active network and configured Clerk/Supabase/Gemini keys (clean local-first fallback when omitted); background Android notification bridging and waveform amplitude shaping require compiled Android builds rather than stock Expo Go or iOS/web runtimes.
- **Not Implemented (Future Scope):** Resonant motor frequency tuning, automatic ambient noise/environment sensing via microphone/camera, physical multi-OEM motor calibration curves, smartwatch companion relays, and FFmpeg/FFprobe media file decoding (waveforms synthesize purely from `HapticSegment[]` arrays).

---

## 3. Verified QA & Build Status

Executed directly after the latest application edits:

- `npm run typecheck` (`tsc --noEmit`): **Passed (`0` errors)**
- `npm run lint` (`expo lint`): **Passed (`0` errors)**
- `npx jest --watchAll=false --maxWorkers=2`: **27 of 27 suites passed, 187 of 187 tests passed** (0 failed, 0 skipped; non-failing Jest worker teardown timer warning noted).
- Live Android validation performed on `Pixel_7` emulator (`emulator-5554`), including real interactive screen captures across Home, Create Message, Message Details, Pattern Preview (`Play Pattern` + `Pulse Timeline`), Pattern Library, Custom Editor, Learn Level 1, Practice, Notifications, and Settings.

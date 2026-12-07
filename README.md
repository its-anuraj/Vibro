<div align="center">

<img src="assets/images/icon.png" alt="Vibro App Icon" width="88" height="88" />

# Vibro (HapticLang)

**Accessible Tactile Communication Through Structured Vibration, Voice Intelligence, and Clear Design**

*Convert everyday text, spoken messages, and Android notifications into deterministic, learnable haptic patterns paired with visual pulse timelines and multilingual spoken feedback.*

[![Expo SDK](https://img.shields.io/badge/Expo-SDK%2058-000020?style=flat-square&logo=expo)](https://expo.dev)
[![React Native](https://img.shields.io/badge/React%20Native-0.88-61DAFB?style=flat-square&logo=react)](https://reactnative.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?style=flat-square&logo=typescript)](https://www.typescriptlang.org)
[![Android First](https://img.shields.io/badge/Platform-Android%20%7C%20iOS%20(Client)-3DDC84?style=flat-square&logo=android)](app.json)
[![Jest](https://img.shields.io/badge/Tests-27%20Suites%20%7C%20187%20Tests-2E7D32?style=flat-square)](TESTING.md)

</div>

---

## Table of Contents

1. [Project Overview](#project-overview)
2. [Product Demo Video](#product-demo-video)
3. [Key Features](#key-features)
4. [Screenshots](#screenshots)
5. [Technology Stack](#technology-stack)
6. [Application Architecture](#application-architecture)
7. [Project Scope](#project-scope)
8. [Scalability & Future Potential](#scalability--future-potential)
9. [Future Roadmap](#future-roadmap)
10. [Installation & Setup](#installation--setup)
11. [Project Structure](#project-structure)
12. [Current Status](#current-status)
13. [Contribution & License](#contribution--license)

---

## Project Overview

**Vibro** (package identifier `hapticlang`) is an Android-first cross-platform accessibility and assistive communication application built with React Native, Expo SDK 58, TypeScript, NativeWind, Expo SQLite, Clerk, and Supabase.

Instead of relying on generic buzzing, Vibro separates **natural language understanding** from **deterministic hardware waveform generation**. Spoken or written messages are parsed into structured semantic meanings (`eventType`, `direction`, `urgency`, `distance`) and encoded via `Codebook v1.0` into distinct pulse-and-pause tactile contours paired with proportional visual timelines and accessible speech output.

### Problem It Solves

- **Screen Dependency:** Visual notifications and navigation prompts often require looking at a display, creating friction for blind/low-vision users and mobile commuters.
- **Audio Barriers:** Deaf and hard-of-hearing users can miss audio chimes or speech alerts when away from a speaker or in noisy/silent rooms.
- **Ambiguous Vibration Feedback:** Standard mobile vibrations rarely distinguish direction, call state, urgency, or message category.
- **Unpredictable AI Output:** Letting generative AI output raw vibration timings directly can produce unsafe or non-repeatable sensations; Vibro constrains interpretation to strict schemas before encoding deterministic patterns.

### Who Benefits

- **Blind & Low-Vision Users:** TalkBack-accessible controls, `Screen Reader` preset, multilingual TTS summaries, and push-to-talk dictation/commands.
- **Deaf & Hard-of-Hearing Users:** Proportional visual `PulseTimeline` bars alongside Android `NotificationListenerService` alerts, `Deaf / HoH` preset (`2x` repeat, muted speech), and custom pattern creation.
- **Everyday Multimodal Users:** Discreet tactile recognition of turns, deliveries, cabs, incoming/missed calls, and alerts without checking a screen.

> **Accessibility Notice:** Vibro's tactile grammar (`Codebook v1.0`) is an application-defined communication layer. It is not a certified medical device or primary emergency-alert hardware replacement, and physical vibration nuance varies across phone motors.

---

## Product Demo Video

Full 4-minute 38-second (`4:38`, `1080p` H.264/AAC) walkthrough with synchronized male English narration, subtitles, and live screen captures of **HapticLang (Vibro)** running on Android (`Pixel_7`), including a `2x` callout of the proportional `Pulse Timeline`:

<div align="center">

[![Watch HapticLang / Vibro Product Demo (04:38)](docs/demo/demo-preview.png)](https://github.com/its-anuraj/Vibro/blob/main/docs/demo/HapticLang_Demo_Final.mp4)

**[▶ Watch Demo Video (MP4 · 4:38 · 1080p)](https://github.com/its-anuraj/Vibro/blob/main/docs/demo/HapticLang_Demo_Final.mp4)** · **[Direct MP4 File](docs/demo/HapticLang_Demo_Final.mp4)** · **[Narration Script](docs/demo/HapticLang_Demo_Script.md)** · **[Scene Timeline](docs/demo/HapticLang_Scene_Timeline.md)** · **[Subtitles (.srt)](docs/demo/HapticLang_Subtitles.srt)** · **[Verified Technical Overview](docs/demo/HapticLang_Technical_Overview.md)**

</div>

---

## Key Features

### Implemented & Verified

- **Text-to-Haptic Conversion (`Codebook v1.0`):** Converts `1–500` character messages (`MessageInputSchema`) into validated `HapticPattern` waveforms with `27` official seed patterns and `27` standardized asymmetric signal contours (`STANDARD_SIGNAL_IDS` in [haptics.ts](src/types/haptics.ts)).
- **Voice Input & Multilingual Speech Intelligence:**
  - Push-to-talk dictation and safe allowlisted navigation/learning/history voice commands powered by `expo-speech-recognition` ([speechService.ts](src/services/voice/speechService.ts)).
  - Deterministic speech pre-processing (`speechPreprocessor.ts`) for currency symbols (`₹`, `Rs.`, `INR`, `$`, `€`, `£`), spaced OTP/PIN digits, timestamps, and common abbreviations (`ETA`, `OTP`, `UPI`).
  - Language and script detection (`languageDetector.ts`) supporting `Auto (Indian + Hindi)`, `English (India)`, `Hindi (India)`, `English (UK)`, and `English (US)`, including Roman-Hindi/Hinglish phonetic mapping for clearer Android speech pronunciation.
- **Hybrid Message Understanding:** Local rule-based extraction ([messageUnderstanding.ts](src/features/translator/engine/messageUnderstanding.ts)) handles negation, tense, certainty, ambiguity chips, and disambiguation in `MessageDetailsCard`; optional Gemini enrichment (`gemini-3.5-flash-lite`) runs through the `translate-message` Supabase Edge Function when online.
- **Native Android Waveform Engine:** Custom Kotlin module ([HapticWaveformModule.kt](modules/haptic-waveform/android/src/main/java/expo/modules/hapticwaveform/HapticWaveformModule.kt)) driving `VibratorManager`/`Vibrator` with accessibility usage attributes, amplitude-control probing, automatic duration-contour fallback, synchronized playback locking, and `AppState`/navigation cancellation guards.
- **Custom Pattern Editor & Favourites:** Build custom pulse/pause patterns (capped under `10s` with Zod schema bounds), tune pulse strength and `1x–3x` repetition, save locally in SQLite, bookmark favourites on Home, and inspect visual `PulseTimeline` bars.
- **Android Notification Bridge:** Native `NotificationListenerService` ([HapticNotificationListenerService.kt](modules/haptic-notifications/android/src/main/java/expo/modules/hapticnotifications/HapticNotificationListenerService.kt)) and JS pipeline ([classifier.ts](src/features/notifications/classifier.ts), [processor.ts](src/features/notifications/processor.ts)) distinguishing incoming, outgoing, ongoing, missed, and ended call states alongside per-app allowlists, `15s` deduplication, priority queues, background haptics, and Quiet Hours scheduling.
- **Streamlined Home, Practice Drills & Simplified Settings:**
  - **Home:** Focused on **Convert Message to Touch** (voice/sample/text entry), **Quick Actions**, and saved **Favourites**, with captured-draft banners, bottom tab top dividers, and redundant Home notification cards cleanly removed ([index.tsx](src/app/(tabs)/index.tsx), [_layout.tsx](src/app/(tabs)/_layout.tsx)).
  - **Learn & Practice:** `5`-level curriculum (`17` guided lessons), **Baseline Blind Recognition Drill** (6 unknown signals), **Focused Tactile Drills** (*Navigation & Directions*, *Safety & Hazards*, *Notifications, Calls & Messages*), real SQLite response-time/accuracy stats, and weak-pattern targeted drills ([practice.tsx](src/app/(tabs)/practice.tsx)).
  - **Settings:** Beginner-friendly grouped layout across **Account & Backup**, **Appearance & Accessibility**, **Vibration Experience**, **Voice & Audio**, **Notification Alerts**, **Storage & Data**, and **Help & About Vibro**, with confirmation modals for preference reset and local data clearing plus toast feedback ([SettingsView.tsx](src/features/profile/SettingsView.tsx)).
- **Local-First Storage & Optional Cloud Backup:** Offline SQLite repositories + AsyncStorage preferences, plus optional Clerk sign-in and Supabase PostgreSQL sync.

### Not Currently Implemented

- **FFmpeg / FFprobe Media Decoding:** Neither FFmpeg nor FFprobe is integrated in the app, native modules, or backend. Tactile patterns and `PulseTimeline` visuals operate on structured `HapticSegment[]` durations and amplitudes rather than analyzing audio/video media files.
- **Live Cloud Multi-Device Sharing & Public SDKs:** Custom patterns belong privately to the user's device/account; public sharing catalogs, companion wearable apps, and third-party developer SDKs are not built yet.

---

## Screenshots

Captured directly from the Vibro Android application running on the `Pixel_7` emulator:

| Home | Create Message | Message Details | Pattern Preview |
| :---: | :---: | :---: | :---: |
| ![Home](docs/screenshots/home.png) | ![Create](docs/screenshots/create.png) | ![Details](docs/screenshots/message-details.png) | ![Preview](docs/screenshots/pattern-preview.png) |

| Notifications | Learn Hub | Lesson Detail | Settings |
| :---: | :---: | :---: | :---: |
| ![Notifications](docs/screenshots/notifications.png) | ![Learn](docs/screenshots/learn.png) | ![Lesson](docs/screenshots/lesson.png) | ![Settings](docs/screenshots/accessibility-settings.png) |

---

## Technology Stack

| Layer | Technologies Used | Responsibility |
|---|---|---|
| **Mobile Framework & UI** | React Native `0.88.1`, Expo `~58.1.1`, Expo Router `~58.0.34`, TypeScript `~6.0.3`, NativeWind `^4.2.7`, Tailwind CSS `^3.4`, `@expo/vector-icons`, `@expo-google-fonts/inter` | Cross-platform navigation, accessible views, themed components, responsive styling |
| **State & Local Data** | Zustand `^5.0.3` (`7` domain stores), TanStack Query `^5.66.0`, Zod `^4.6.7`, `expo-sqlite` `~58.0.18`, `@react-native-async-storage/async-storage`, `@react-native-community/netinfo` | Workflow state, cached SQLite repositories, offline-first persistence, strict payload validation |
| **Voice & Speech** | `expo-speech` `~58.0.4`, `expo-speech-recognition` `^58.1.2`, React Native `AccessibilityInfo` | Device speech synthesis, microphone recognition, TalkBack detection |
| **Native Android Hardware** | Custom Kotlin Expo Modules (`modules/haptic-waveform`, `modules/haptic-notifications`), `expo-haptics` | `VibratorManager`/`VibrationEffect.createWaveform` playback & `NotificationListenerService` call/alert bridge |
| **Backend, Auth & AI** | Clerk (`@clerk/expo` `^4.18.1`), Supabase (`@supabase/supabase-js` `^2.49.1`, PostgreSQL RLS, Deno Edge Functions), Google Gemini API (`gemini-3.5-flash-lite`) | Optional user authentication, JWT-verified cloud sync (`sync-user-data`, `save-learning-session`), structured semantic AI parsing (`translate-message`) |
| **Quality & Testing** | Jest `~30.5.2` (`jest-expo`), `@testing-library/react-native` `^14.1.1`, ESLint (`eslint-config-expo`), `tsc` | Static typing, lint verification, automated component/unit/integration tests |
| **Audio / Video Transcoding (FFmpeg & FFprobe)** | *Not integrated* | Verified absent from `package.json`, `src/`, `modules/`, and `supabase/`. Audio/speech relies on OS TTS/STT and waveforms are deterministic millisecond timelines. |

---

## Application Architecture

### High-Level Flow

```mermaid
flowchart TD
    UI["Expo Router UI (Tabs, Translator, Practice, Settings, Profile)"] --> Stores["Zustand Stores (Translator, Playback, Speech, Learning, Editor, Preferences, Notifications)"]
    UI --> Queries["TanStack Query + Zod Validation"]
    Stores --> Engines["Pure TypeScript Engines (Codebook v1.0, Context Extractor, Drill Engine, Voice Parsers)"]
    Engines --> SpeechPipe["Speech Pipeline (speechPreprocessor -> languageDetector -> expo-speech / Recognition)"]
    Engines --> NativeHaptics["Android Kotlin Module (HapticWaveformModule -> VibratorManager / Fallbacks)"]
    NativeNotifs["Android NotificationListenerService (HapticNotificationListenerService)"] --> Engines
    Queries --> LocalDB["Expo SQLite Repositories + Tombstones"]
    Queries --> CloudSync["Supabase Edge Functions + PostgreSQL RLS (Clerk JWT Auth)"]
```

### Key Subsystems

1. **Frontend & Navigation (`src/app/`)**: File-based Expo Router architecture with `5` main tabs (`Home`, `Notifications`, `Learn`, `Practice`, `Settings`) plus flow routes (`translator`, `learn/[levelId]`, `quiz`, `patterns`, `profile`, `auth`, `(onboarding)`).
2. **State & Data Caching (`src/store/`, `src/hooks/useDataQueries.ts`)**: `7` lightweight Zustand stores manage transient UI/playback/voice/quiz state and persisted `AsyncStorage` preferences, while TanStack Query manages SQLite reads and cache invalidation.
3. **Speech & Audio Pipeline (`src/services/voice/`)**: User/notification text passes through normalization (`speechPreprocessor.ts`), script/language segmentation (`languageDetector.ts`), deduplication, and serial queue management before speaking via `expo-speech`, while `PulseTimeline` renders deterministic visual pulse/pause segments directly from `HapticSegment[]` (no audio decoding required).
4. **Haptic Conversion Workflow (`src/features/translator/`, `src/features/haptics/`)**: Input text is validated (`MessageInputSchema`), analyzed locally (and optionally via `translate-message`), confirmed in `MessageDetailsCard`, encoded via `Codebook v1.0`, and dispatched through `playback/coordinator.ts` with priority queuing and safety cutoffs.
5. **Backend & Database (`supabase/`)**: Expo SQLite serves as the primary offline data store; authenticated users can sync translation history, custom patterns, favourites, preferences, and learning sessions via Clerk-authenticated Supabase Edge Functions into RLS-protected PostgreSQL tables (`001_initial_schema.sql`).

---

## Project Scope

### Current Scope (What Vibro Is Designed To Do)

- Translate meaningful everyday text and voice inputs into deterministic tactile patterns.
- Improve digital accessibility through combined visual timelines, spoken readouts, TalkBack labels, and sensory presets.
- Classify Android notifications and incoming/missed/outgoing call states locally into safe category- and urgency-aware vibrations.
- Train tactile recognition skills progressively via structured lessons, blind baseline drills, and focused practice categories.

### Out of Current Scope

- **Raw Audio-to-Haptic Extraction (FFmpeg/FFprobe):** Does not decode MP3/WAV streams or generate beat/frequency haptics from arbitrary media files.
- **Medical or Life-Safety Alerting:** Must not replace certified medical, fire, or emergency warning hardware.
- **Background Notification Bridging on iOS/Web:** Native `NotificationListenerService` and custom waveform bindings run only in compiled Android builds.
- **Multi-User Social Sharing:** Community marketplace, public pattern links, and multi-device wearables are outside the current release.

---

## Scalability & Future Potential

*Note: Capabilities in this section describe architectural headroom and potential growth paths—not features currently shipped.*

- **Modular Haptic Encoding:** Because `Codebook v1.0` cleanly decouples semantic schemas from `HapticSegment[]` hardware adaptation, new signal vocabularies (`v2+`) or LRA actuator profiles can be introduced without rewriting UI or AI components.
- **Expanded Multimodal & AI Context:** Future pipelines could add finer affective nuance and on-device lightweight NLP/audio-envelope extraction (potentially leveraging FFmpeg/FFprobe or native DSP pipelines if audio-to-haptic translation is added later).
- **Personalized Motor Calibration:** Per-device sensitivity curves stored alongside user profiles to calibrate pulse thresholds across diverse Android ERM/LRA actuators and wearables.
- **Cloud Ecosystem & Platform SDKs:** Existing Zod schemas and Supabase Edge Functions provide a foundation for shared community pattern libraries, enterprise notification APIs, and cross-device synchronization (wearables, desktop companions, IoT receivers).

---

## Future Roadmap

Proposed post-v1.0 milestones (not yet implemented):

### Phase 1 – Core Stability
- Improve deterministic conversion accuracy on ambiguous natural phrasing.
- Continue refining reliable waveform playback across varied Android OEMs.
- Improve voice recognition noise resilience, audio feedback clarity, and UI/UX polish.

### Phase 2 – Intelligent Haptics
- Deeper multi-factor context understanding and emotion/urgency subtlety.
- Adaptive, personalized haptic sensitivity calibration per user and motor type.
- Expanded pre-playback semantic and safety validation.

### Phase 3 – Connected Experience
- Seamless background cloud synchronization across signed-in devices.
- Expanded user profiles and preference portability.
- Curated, shareable pattern packs and community pattern discovery.

### Phase 4 – Platform Expansion
- Public developer SDKs and Web/REST APIs for third-party accessibility integrations.
- Wearable companion haptic relay (smartwatches and assistive bands).
- Institutional and accessibility community partnerships.

---

## Installation & Setup

### Prerequisites

- **Node.js 20+** and **npm 10+**
- **Java 17** + **Android Studio / Android SDK** (compile/target SDK configured via Expo SDK 58 prebuild) for local native builds
- Physical Android device (recommended for real vibration motors and microphone testing) or Android Emulator
- *(Optional)* Clerk application, Supabase project, and Google Gemini API key for cloud sync & online AI interpretation

### Steps

1. **Clone and install dependencies**
   ```bash
   git clone https://github.com/its-anuraj/Vibro.git
   cd Vibro
   npm install
   ```

2. **Configure environment variables**
   ```bash
   cp .env.example .env
   ```
   Fill only public `EXPO_PUBLIC_*` client values in `.env` (`EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`, `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_APP_ENV`). Never put private keys in `.env` client variables—configure Edge Function secrets (`GEMINI_API_KEY`, `AI_MODEL`, `CLERK_JWKS_URL`) via `supabase secrets set`. Core offline workflows (translation via local rules/pickers, lessons, practice drills, SQLite storage, vibration) run without cloud keys.

3. **Run development & verification commands**
   ```bash
   # Start Metro bundler
   npm start

   # Run TypeScript check, linter, and Jest test suite
   npm run typecheck
   npm run lint
   npm test -- --watchAll=false

   # Build & run native Android dev build (required for custom Kotlin modules)
   npm run android
   ```

Additional backend/database deployment details live in [SETUP.md](SETUP.md), [DATABASE.md](DATABASE.md), and [API.md](API.md).

---

## Project Structure

```text
Vibro/
├── assets/images/              # Launcher icons, adaptive Android icons, splash & favicon
├── docs/
│   ├── demo/                   # Exported product demo video (4:38 MP4), subtitles, script & technical overview
│   └── screenshots/            # Emulator screenshots of current app screens
├── modules/
│   ├── haptic-notifications/   # Kotlin Expo module: NotificationListenerService & call bridge
│   └── haptic-waveform/        # Kotlin Expo module: VibratorManager / VibrationEffect playback
├── plugins/                    # Expo config plugin (withShortCxxPath.js)
├── src/
│   ├── app/                    # Expo Router screens ((tabs), translator, learn, quiz, patterns, profile, auth)
│   ├── components/             # Shared UI controls, headers, feedback banners & component tests
│   ├── constants/              # Official Codebook v1.0 pattern seeds (27 patterns) & examples
│   ├── database/               # Expo SQLite client, migrations, repositories & persistence tests
│   ├── features/               # Domain modules (accessibility, auth, haptics, learning, notifications, profile, translator, voice)
│   ├── hooks/                  # Network status, playback cleanup, greeting & TanStack Query hooks
│   ├── schemas/                # Shared Zod schemas & environment validation
│   ├── services/               # AI translator, Supabase client, cloud sync & speech/haptics services
│   ├── store/                  # Zustand stores (preferences, playback, speech, translator, learning, editor, notifications)
│   ├── theme/                  # Color, font, and spacing design tokens
│   └── types/                  # Domain TypeScript types & STANDARD_SIGNAL_IDS (27 signals)
├── supabase/
│   ├── functions/              # Edge Functions (translate-message, sync-user-data, save-learning-session, _shared)
│   └── migrations/             # PostgreSQL schema & RLS policies (001_initial_schema.sql)
├── .env.example                # Safe placeholder template for client and Edge Function vars
├── app.json                    # Expo configuration ("name": "Vibro", "slug": "hapticlang")
├── LICENSE                     # Proprietary license header (All Rights Reserved)
└── package.json                # Dependencies and npm scripts
```

---

## Current Status

- **Development Stage:** Active v1.0.0 mobile build verified locally (`tsc --noEmit`, `expo lint`, `27` Jest test suites / `187` automated tests passing, plus Android emulator validation on `Pixel_7`).
- **Supported Platforms:** **Android** (primary target with custom Kotlin `haptic-waveform` and `haptic-notifications` modules via dev build/APK); **iOS** (client UI, TTS, speech recognition, and `expo-haptics` fallback supported, without Android notification listener or custom Kotlin waveform drivers).

---

## Contribution & License

### Contributing

1. Fork the repository and create a feature branch (`git checkout -b feat/your-change`).
2. Preserve the strict boundary between semantic extraction/voice parsing and deterministic tactile encoding (`Codebook v1.0`).
3. Keep `npm run typecheck`, `npm run lint`, and `npm test -- --watchAll=false` green for all PRs.

### License

**Proprietary Software License — All Rights Reserved**

**Copyright © 2026 Anuraj Singh. All Rights Reserved.**

See [LICENSE](LICENSE) for complete terms. Although this repository is publicly hosted on GitHub ([its-anuraj/Vibro](https://github.com/its-anuraj/Vibro)), all original source code, documentation, UI designs, and codebook definitions remain proprietary works unless explicit written permission is granted.

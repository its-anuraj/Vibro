<div align="center">

<img src="assets/images/icon.png" alt="Vibro App Icon" width="88" height="88" />

# Vibro

**Making Communication Accessible Through Touch, Voice, and Technology**

*Translate everyday messages, alerts, and notifications into consistent, structured tactile patterns paired with spoken audio and accessible controls.*

[![Expo SDK](https://img.shields.io/badge/Expo-SDK%2058-000020?style=flat-square&logo=expo)](https://expo.dev)
[![React Native](https://img.shields.io/badge/React%20Native-0.88-61DAFB?style=flat-square&logo=react)](https://reactnative.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5%2B%20%2F%206-3178C6?style=flat-square&logo=typescript)](https://www.typescriptlang.org)
[![Android First](https://img.shields.io/badge/Platform-Android%20%7C%20iOS%20(Client)-3DDC84?style=flat-square&logo=android)](app.json)
[![Jest](https://img.shields.io/badge/Tests-23%20Suites%20%7C%20147%20Tests-2E7D32?style=flat-square)](TESTING.md)

</div>

---

## Table of Contents

1. [Project Overview](#project-overview)
2. [Problem Statement](#problem-statement)
3. [Target Users & Stakeholders](#target-users--stakeholders)
4. [Proposed Solution](#proposed-solution)
5. [Key Features](#key-features)
6. [How Vibro Works](#how-vibro-works)
7. [Application Screenshots & Demonstration](#application-screenshots--demonstration)
8. [Technical Architecture](#technical-architecture)
9. [Technologies & Tools Used](#technologies--tools-used)
10. [APIs, SDKs & External Services](#apis-sdks--external-services)
11. [Project Structure](#project-structure)
12. [Installation & Setup Guide](#installation--setup-guide)
13. [Environment Variables](#environment-variables)
14. [Working Demonstration & Links](#working-demonstration--links)
15. [Practical Use Cases & Potential Impact](#practical-use-cases--potential-impact)
16. [Limitations & Device Compatibility](#limitations--device-compatibility)
17. [Future Roadmap](#future-roadmap)
18. [Contributing](#contributing)
19. [License & Copyright](#license--copyright)
20. [Acknowledgements & Contact](#acknowledgements--contact)

---

## Project Overview

**Vibro** (formerly developed under the working name *HapticLang*) is an Android-first cross-platform accessibility and tactile communication mobile application built with React Native, Expo SDK 58, TypeScript, NativeWind, Expo SQLite, Supabase, and Clerk.

Instead of treating phone vibration as generic buzzing, Vibro converts everyday messages and notifications into repeatable, structured vibration rhythms—backed by visual pulse timelines, push-to-talk speech recognition, spoken audio feedback, and an interactive learning curriculum.

> **Important Accessibility & Safety Note:** Vibro’s tactile grammar (`Codebook v1.0`) is an application-defined communication system intended to support everyday assistive communication. It does **not** replace emergency alert systems, medical devices, certified assistive hardware, or primary safety warnings, and physical vibration clarity varies by device motor hardware.

---

## Problem Statement

Modern mobile communication relies heavily on reading screens or hearing notification tones:

- **Visual barriers:** Users with blindness or low vision need reliable screen-reader semantics and spoken summaries rather than visual-only status indicators.
- **Audio barriers:** Deaf and hard-of-hearing users can miss sound cues when away from the screen or in noisy/silent environments.
- **Ambiguous vibrations:** Standard notification vibrations rarely communicate *what* happened, *which direction* matters, or *how urgent* the message is.
- **Unstructured AI risk:** Passing natural language directly to an LLM to generate raw vibration timings can produce unpredictable, unsafe, or non-repeatable sensations.

There is a practical need for an accessible mobile interface that maps meaning to consistent, human-learnable vibration patterns while allowing users to switch seamlessly between touch, voice, audio, and visual modes.

---

## Target Users & Stakeholders

| Group | How Vibro Supports Them |
|---|---|
| **Blind & Visually Impaired Users** | TalkBack-ready labels, `Blind & Low Vision` sensory preset (`autoSpeakImportant` enabled, high contrast borders, `1.15x` scaling), spoken message/pattern readouts (`expo-speech`), and push-to-talk dictation/commands (`expo-speech-recognition`). |
| **Deaf & Hard-of-Hearing Users** | Visual `PulseTimeline` breakdowns alongside tactile waveforms, Android `NotificationListenerService` alerts, `Deaf & Hard of Hearing` preset (`2x` repetition, muted TTS), and custom pattern authoring. |
| **Touch-First & Multimodal Users** | `Combined / Touch-First` profile (`0.75x` slower pulse speed, `1.3x` text scale, reduced motion, `2x` repetition), clear duration contours, and hands-free spoken guidance. |
| **Everyday Mobile Users** | Discreet pocket-level awareness for turns, arrivals, deliveries, or completions without looking at a screen. |
| **Accessibility Engineers & Researchers** | Reference implementation of a collision-free deterministic haptic grammar separated cleanly from AI semantic extraction. |

*Note: Vibro is an assistive software tool and does not replace professional medical, audiological, vision, or emergency alerting hardware.*

---

## Proposed Solution

Vibro enforces a strict separation between **language understanding** and **hardware vibration synthesis**:

1. **AI & Context Assist Interpretation:** Contextual extraction runs on device (`extractMessageContext`), optionally enhanced online by Gemini via a Supabase Edge Function (`translate-message`). The interpreter outputs **only structured semantic meaning** (`eventType`, `direction`, `urgency`, `distance`, `confidence`, `requiresConfirmation`)—never raw motor timings.
2. **Deterministic Haptic Grammar (`Codebook v1.0`):** Pure TypeScript modules validate semantic tuples with Zod and compile them into collision-free 4-slot duration contours (`Urgency → Event → Direction → Distance`). Unsupported (`unknown`) meanings never generate misleading vibrations.
3. **Multimodal Output:** Users can feel patterns on Android hardware (`VibrationEffect.createWaveform`), inspect proportional visual `PulseTimeline` bars, or listen via configurable Text-to-Speech.
4. **Guided Learning:** Because tactile patterns become more useful when recognized quickly, Vibro includes a 5-level guided curriculum (`17` lessons) and adaptive practice quizzes.

```mermaid
flowchart LR
    U["User Input (Typed or Voice Mic)"] --> C["On-Device Context & Optional Gemini AI"]
    C --> V["Message Details Review & Event Fields"]
    V --> E["Deterministic Encoder (Codebook v1.0)"]
    E --> P["Visual Pulse Timeline + Android Waveform Playback + TTS"]
```

---

## Key Features

All features listed below are implemented in the current codebase:

### Haptic Communication
- **Text-to-Haptic Conversion:** Convert `1–500` character everyday messages into deterministic tactile sequences.
- **Deterministic Codebook (`v1.0`) & Signal Library:** 4-slot composable grammar verified collision-free across `840` semantic combinations (`7` events × `6` directions × `5` urgencies × `4` distances), `13` official Codebook patterns, and `21` standardized asymmetric signal contours (`signals.ts`).
- **Native Android Waveform Playback:** Kotlin Expo module (`modules/haptic-waveform`) using `VibratorManager` / `Vibrator` and `VibrationEffect.createWaveform`, with capability probing, automatic timing-only fallback when amplitude control is unavailable, overlap cancellation, and background/navigation stop guards.
- **Custom Pattern Creator & Favourites:** Interactive pulse/pause builder (`<= 10s` validated cap), duration strength (`Soft` / `Medium` / `Firm`), repeat counts (`1x–3x`), local persistence, and quick-play favourites.

### Intelligent Message Understanding
- **Hybrid On-Device + AI Understanding:** Local rule-based extraction handles negation, tense, hypotheticals, ambiguity, and clarification hints (`understandUserMessage`); online requests augment classification via the `translate-message` Edge Function (`gemini-3.5-flash-lite`).
- **Dynamic Event Details UI (`MessageDetailsCard`):** Displays category, user intent, event status, calibrated confidence badge (`Auto` / `Verify` / `Needs Confirmation`), disambiguation chips for vague phrases, and event-specific parameter pickers (`Cab Status`, `Pickup Direction`, etc.).
- **Offline Manual Selection:** Works offline with zero network dependency via manual event & parameter pickers.

### Voice & Audio Accessibility
- **Push-to-Talk Speech Recognition (`expo-speech-recognition`):** Inline microphone controls across Create (populates message input for user review without auto-vibrating), Home, Learn, Lessons, Quiz, and History search. Handles permission denial and permanently blocked settings recovery cleanly.
- **Text-to-Speech Output (`expo-speech`):** Inline `SpeakerButton` and full `SpeechPlaybackControls` (Play, Pause on iOS / Stop+Replay state on Android, Resume, Stop, Replay Last) with configurable speech rates (`0.75x`, `1.0x`, `1.25x`) and languages (`en-US`, `en-GB`, `en-IN`).
- **Allowlisted Safe Voice Commands:** Deterministic parsers (`voiceCommands.ts`) support navigation, lesson/quiz playback, numbered answer selection (`Option 1–4`), and history filtering while rejecting negations and blocking destructive voice deletion.

### Learn & Practice
- **5-Level Haptic Curriculum (`17` Guided Lessons):** Progressive interactive training covering Basic Tactile Grammar, Navigation Directions, Timing & Urgency, Alerts & Calls, and Compound Signals with slow repeat, contrast pattern comparisons, spoken guides, and practice checks.
- **Multi-Mode Quizzes & Adaptive Practice Tab:** Beginner guided study, Intermediate blind single-choice drills, Advanced multi-field decoding, plus a dedicated `Practice` tab targeting weak patterns using real SQLite accuracy metrics.

### History, Notifications & Personalization
- **Searchable Translation History:** Grouped by `Today`, `Yesterday`, and `Earlier` with text/voice search, replay, TTS readout, and confirmation-guarded clearing.
- **Android Notification Bridge (`modules/haptic-notifications`):** Opt-in Android `NotificationListenerService` (`Vibro Notification Bridge`) with per-app allowlist, `15s` deduplication, local privacy-preserving classification, priority queue (`emergency` > `navigation` > `call` > `message`), Quiet Hours bypass controls, and background vibrator fallback.
- **Local-First Persistence + Cloud Sync:** Full offline storage in Expo SQLite + AsyncStorage, with optional Clerk sign-in and Supabase PostgreSQL synchronization.

### Accessibility
- **Four Sensory Accessibility Presets:** `Standard`, `Blind & Low Vision`, `Deaf & Hard of Hearing`, and `Combined / Touch-First`.
- **Visual & Screen-Reader Controls:** `1.0x` / `1.15x` / `1.3x` global text scaling, high-contrast borders/text mode, reduced-motion mode, `AccessibilityInfo` TalkBack detection, interactive `TalkBack & Tactile Accessibility Guide`, and transparent device capability reporting.

---

## How Vibro Works

### 1. Text-Based Haptic Communication
1. The user enters or selects an example message on **Home** or **Create Haptic Message**.
2. Context extraction analyzes negation, certainty, tense, and domain cues locally (and queries `translate-message` when online if helpful).
3. **Message Details** presents the detected event, category, status, certainty badge, and event-specific dropdowns so the user can review or adjust before generating.
4. `encodeSemanticMeaning` / `compileRichPattern` validates the semantics with Zod and produces a deterministic `HapticPattern`.
5. **Your Haptic Pattern** displays the pulse timeline bars, human-readable rhythm (`Short → Pause → Long`), optional hardware notes, Speak/Save/Customize actions, and device playback controls.

### 2. Voice-Based Interaction
1. Tapping a microphone button requests `RECORD_AUDIO` permission when needed and stops any active TTS output so speech never plays over microphone capture.
2. On **Create**, finalized transcripts populate the draft text box for review before semantic analysis or vibration.
3. On **Home**, **Learn**, **Lesson Detail**, **Quiz Session**, and **History**, finalized transcripts pass through strict allowlisted parsers (`voiceCommands.ts`) that map safe phrases to navigation, playback, filtering, or quiz option actions while rejecting negations and destructive requests.

### 3. Learning & Notification Workflows
- **Learning:** Users study contrast pairs at normal or slower (`0.75x`) speed in `/learn/[levelId]`, complete blind recognition drills in `/quiz/session`, and review accuracy/weak patterns on `Practice`.
- **Android Notification Bridge:** When granted Android Notification Access, `HapticNotificationListenerService` filters incoming notifications against user-selected apps on-device, classifies category/direction/urgency locally without calling remote AI, and triggers tactile alerts with cooldown/priority guards.

```mermaid
sequenceDiagram
    participant User
    participant UI as Vibro UI (Create / Voice)
    participant AI as Context Extractor + translate-message
    participant Engine as Codebook v1.0 Encoder
    participant Native as HapticWaveformModule (Android)

    User->>UI: Type or dictate message ("Your cab is waiting on your left.")
    UI->>AI: Understand Message
    AI-->>UI: Structured JSON (cab_arrival, direction=left, certainty=confirmed)
    User->>UI: Review Message Details & tap Generate Pattern
    UI->>Engine: Encode validated meaning
    Engine-->>UI: HapticPattern (segments + pulseSequenceText)
    User->>UI: Tap Play Pattern (or Speak Pattern)
    UI->>Native: Play waveform with capability check & AppState stop guard
```

---

## Application Screenshots & Demonstration

All screenshots below were captured directly from a compiled **Vibro** Android release build (`app-release.apk`) running on the `Pixel_7` Android Emulator:

| Home | Create Haptic Message | Message Details | Pattern Preview |
| :---: | :---: | :---: | :---: |
| ![Vibro Home Screen](docs/screenshots/home.png) | ![Create Haptic Message Screen](docs/screenshots/create.png) | ![Message Details Card](docs/screenshots/message-details.png) | ![Your Haptic Pattern Preview](docs/screenshots/pattern-preview.png) |

| Learn Hub | Interactive Lesson | Accessibility Settings | Profile & Privacy |
| :---: | :---: | :---: | :---: |
| ![Learn Haptic Language Screen](docs/screenshots/learn.png) | ![Guided Lesson Detail Screen](docs/screenshots/lesson.png) | ![Accessibility Profile Settings](docs/screenshots/accessibility-settings.png) | ![Profile and Your Privacy Matters](docs/screenshots/profile.png) |

*Demonstration Status:* Live interactive screen captures are included above. A hosted video walkthrough, live web deployment, and public Google Play Store listing have **not** been published yet.

---

## Technical Architecture

Vibro uses a layered local-first architecture so core translation (via manual/local context), custom pattern creation, learning, history, TTS, and vibration playback work offline without requiring sign-in:

```mermaid
flowchart TD
    UI["Expo Router Screens (5 Tabs + Modals & Flows)"] --> Stores["Zustand Workflow Stores (Translator, Playback, Speech, Learning, Editor, Preferences)"]
    UI --> Queries["TanStack Query Cache Layer"]
    Stores --> Engines["Pure TypeScript Engines (Codebook v1.0, Message Understanding, Voice Parsers, Curriculum)"]
    Queries --> SQLite["Expo SQLite Repositories + Outbox Queue"]
    Stores --> AudioNative["Speech & Accessibility (expo-speech, expo-speech-recognition, AccessibilityInfo)"]
    Stores --> KotlinMods["Local Kotlin Modules (haptic-waveform, haptic-notifications)"]
    Queries --> Sync["Cloud Sync & Edge Functions (Supabase + Clerk JWT)"]
    Engines --> AIProxy["Supabase translate-message Edge Function (Gemini)"]
```

- **State & Storage Boundaries:**
  - **Zustand (`src/store/`):** Ephemeral workflow and UI state (draft message, active playback status/segment index, microphone/TTS lifecycle, active quiz attempt, persisted accessibility preferences via AsyncStorage).
  - **TanStack Query (`src/hooks/useDataQueries.ts`):** Queries/mutations over SQLite repositories (`history`, `customPatterns`, `favorites`, `learningSessions`, `lessonProgress`, `notifications`) with structured cache invalidation.
  - **Zod (`src/schemas/`):** Boundary validation on message inputs, AI JSON payloads, custom pattern limits, learning sessions, notification statuses, and client environment variables.
  - **Database & Identity (`supabase/migrations/001_initial_schema.sql`):** PostgreSQL schema protected by Row Level Security (`(SELECT auth.jwt() ->> 'sub') = clerk_user_id`) paired with Clerk third-party auth (`@clerk/expo`).

### Detailed Engineering Docs
- [ARCHITECTURE.md](ARCHITECTURE.md) — Modular layer boundaries and directory overview
- [HAPTIC_CODEBOOK.md](HAPTIC_CODEBOOK.md) — Deterministic Codebook v1.0 grammar and signal specifications
- [DATABASE.md](DATABASE.md) — SQLite local tables, tombstones, and Supabase PostgreSQL + RLS schema
- [API.md](API.md) — Supabase Edge Function contracts and Zod error envelopes
- [SETUP.md](SETUP.md) — Environment, Clerk/Supabase provisioning, and Android release APK build guide
- [TESTING.md](TESTING.md) — Automated Jest suites and physical Android hardware checklist

---

## Technologies & Tools Used

| Category | Technologies & Purpose |
|---|---|
| **Frontend & Mobile** | **React Native (`0.88.1`)**, **Expo (`~58.1.1`)**, **Expo Router (`~58.0.34`)**, **TypeScript (`~6.0.3`)**, **NativeWind (`^4.2.7` / Tailwind CSS `^3.4`)**, `@expo/vector-icons`, `@expo-google-fonts/inter` |
| **State & Data Validation** | **Zustand (`^5.0.3`)**, **TanStack Query (`^5.66.0`)**, **Zod (`^4.6.7`)**, `@react-native-community/netinfo`, `expo-sqlite` (`~58.0.18`), `@react-native-async-storage/async-storage` |
| **Backend & Database** | **Supabase** (`@supabase/supabase-js ^2.49.1`), **PostgreSQL** (Row Level Security), **Supabase Edge Functions** (Deno + Zod: `translate-message`, `sync-user-data`, `save-learning-session`) |
| **Authentication** | **Clerk** (`@clerk/expo ^4.18.1`) with optional Guest Mode and JWT JWKS verification on Edge Functions |
| **AI & NLP** | **Google Gemini REST API** (default `gemini-3.5-flash-lite` structured JSON schema inside `translate-message`) paired with deterministic on-device context extraction |
| **Mobile Hardware & Accessibility SDKs** | **Custom Kotlin Expo Modules** (`modules/haptic-waveform` using `VibratorManager`/`VibrationEffect.createWaveform`, `modules/haptic-notifications` using `NotificationListenerService`), `expo-haptics`, `expo-speech`, `expo-speech-recognition`, React Native `AccessibilityInfo` |
| **Developer & QA Tools** | Git, GitHub, Visual Studio Code, Android Studio / Android SDK (Compile/Target SDK 36/37, NDK 27), Gradle, Expo CLI (`expo-doctor`, `expo lint`), **Jest (`~30.5.2`)** & `@testing-library/react-native` |

---

## APIs, SDKs & External Services

| Integration | Type | Purpose & Where Used |
|---|---|---|
| **Google Gemini API (`generativelanguage.googleapis.com`)** | Direct External AI Service (Server-Side) | Extracts structured `SemanticMeaning` JSON (`eventType`, `direction`, `urgency`, `distance`, `confidence`, `requiresConfirmation`) via [translate-message](supabase/functions/translate-message/index.ts). Never called directly from the mobile client with secrets. |
| **Supabase Auth/DB & Edge Functions** | Direct Cloud Backend | PostgreSQL cloud persistence, RLS enforcement (`001_initial_schema.sql`), and Deno endpoints (`translate-message`, `sync-user-data`, `save-learning-session`) called by [translator.ts](src/services/ai/translator.ts) and [syncService.ts](src/services/sync/syncService.ts). |
| **Clerk (`@clerk/expo`)** | Direct Identity SDK | Email/password authentication and session JWT issuance integrated with Supabase via [AuthContext.tsx](src/features/auth/AuthContext.tsx) and `_shared/auth.ts`. |
| **Android `VibratorManager` / `NotificationListenerService`** | Native Device APIs | Custom Kotlin bindings in [HapticWaveformModule.kt](modules/haptic-waveform/android/src/main/java/expo/modules/hapticwaveform/HapticWaveformModule.kt) and [HapticNotificationListenerService.kt](modules/haptic-notifications/android/src/main/java/expo/modules/hapticnotifications/HapticNotificationListenerService.kt). |
| **`expo-speech` & `expo-speech-recognition`** | Mobile Accessibility SDKs | Device Text-to-Speech synthesis and OS speech recognition integrated via [speechService.ts](src/services/voice/speechService.ts) and [app.json](app.json). |
| **React Native / Expo / NativeWind / Zustand / Zod** | Open-Source Libraries | Core mobile UI rendering, file-based routing, styling, state management, and runtime schema enforcement. |
| **Gradle / Android Studio / Jest / ESLint** | Development & Build Tools | Compilation (`:app:assembleRelease`), automated testing, linting, and type-checking. |

---

## Project Structure

```text
Vibro/
├── assets/
│   └── images/                     # App launcher icons, adaptive foreground/background/monochrome, splash, favicon
├── docs/
│   └── screenshots/                # Verified app screenshots rendered from live Android release build
├── modules/
│   ├── haptic-notifications/       # Local Kotlin Expo module: Android NotificationListenerService & prefs store
│   └── haptic-waveform/            # Local Kotlin Expo module: VibratorManager / VibrationEffect waveform driver
├── plugins/
│   └── withShortCxxPath.js         # Expo config plugin shortening Windows native build paths
├── src/
│   ├── app/                        # Expo Router screens: splash, (onboarding), (tabs), auth, learn, patterns, quiz, translator, profile
│   ├── components/                 # Reusable UI buttons, headers, inputs, feedback banners, and component tests
│   ├── constants/                  # Official Codebook v1.0 catalog & example messages
│   ├── database/                   # Expo SQLite schema, migrations, and offline repositories
│   ├── features/                   # Feature modules (accessibility, auth, haptics, history, learning, notifications, profile, translator, voice)
│   ├── hooks/                      # Network status, playback lifecycle cleanup, debounce, TanStack Query hooks
│   ├── schemas/                    # Shared Zod validation schemas (env, semantic, pattern, learning, api, notification)
│   ├── services/                   # AI translator client, Supabase client, cloud sync engine, speech & haptic adapters
│   ├── store/                      # Zustand stores (preferences, playback, speech, translator, learning, editor, notifications)
│   ├── theme/                      # Color, typography, and spacing design tokens
│   ├── types/                      # Shared domain TypeScript interfaces
│   └── utils/                      # Time-based greetings, date grouping, UUID & error utilities
├── supabase/
│   ├── functions/                  # Deno Edge Functions (translate-message, sync-user-data, save-learning-session, _shared)
│   ├── migrations/                 # PostgreSQL schema & RLS policies (001_initial_schema.sql)
│   └── config.toml                 # Supabase CLI project config
├── .env.example                    # Safe placeholder template for client and backend variables
├── app.json                        # Expo configuration ("name": "Vibro", plugins, Android/iOS settings)
├── package.json                    # Dependencies and verified npm scripts
└── README.md                       # Project documentation
```

---

## Installation & Setup Guide

### Prerequisites
- **Node.js 20+** and **npm 10+**
- **Java 17** (OpenJDK 17) & **Android Studio / Android SDK** (SDK 36/37, NDK 27+ for local native Android builds)
- A physical Android device (recommended for verifying real vibration motors & microphone capture) or Android Emulator
- *(Optional)* Supabase project, Clerk application, and Gemini API key for cloud sync & online AI translation (offline translation/manual pickers, learning, history, and vibration work without cloud credentials)

### 1. Clone Repository

```bash
git clone https://github.com/its-anuraj/Vibro.git
cd Vibro
```

### 2. Install Dependencies

```bash
npm install
npx expo install --check
```

### 3. Environment Configuration

Copy `.env.example` into `.env` (already gitignored) and populate only public `EXPO_PUBLIC_*` client values:

```bash
cp .env.example .env
```

- Obtain Clerk publishable keys from your Clerk Dashboard.
- Obtain Supabase URL and anon/publishable key from your Supabase Project Settings → API.
- For Supabase Edge Functions, configure privileged secrets on the backend via Supabase CLI (never prefix backend secrets with `EXPO_PUBLIC_`):

```bash
npx supabase db push
npx supabase secrets set GEMINI_API_KEY=your_key AI_MODEL=gemini-3.5-flash-lite CLERK_JWKS_URL=https://your-clerk-domain/.well-known/jwks.json
npx supabase functions deploy translate-message
npx supabase functions deploy sync-user-data
npx supabase functions deploy save-learning-session
```

### 4. Run, Test & Build Commands

Because Vibro includes custom Kotlin Expo modules (`haptic-waveform`, `haptic-notifications`) and `@clerk/expo`, native features require an Android development build or compiled APK rather than stock Expo Go:

```bash
# Start Metro development server
npm start

# Type-check, lint, and verify Expo project health
npm run typecheck
npm run lint
npx expo-doctor

# Run the full Jest automated suite (23 suites / 147 tests)
npm test -- --watchAll=false

# Build and run native Android locally
npm run android

# Compile standalone release APK (after prebuild / in android/)
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease
```

---

## Environment Variables

All variable names below are verified from [src/schemas/env.ts](src/schemas/env.ts), [.env.example](.env.example), and `supabase/functions/`:

| Variable | Scope | Purpose | Required |
|---|---|---|---|
| `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` | Client (`app`) | Initializes Clerk authentication (`@clerk/expo`); when omitted, app runs cleanly in Guest Mode. | Optional (Yes for Sign-In) |
| `EXPO_PUBLIC_SUPABASE_URL` | Client (`app`) | Base URL for Supabase REST queries and Edge Function calls (`translate-message`, `sync-user-data`, `save-learning-session`). | Optional (Yes for Cloud/AI) |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Client (`app`) | Public anon key sent in `apikey` headers to Supabase. | Optional (Yes for Cloud/AI) |
| `EXPO_PUBLIC_SUPABASE_KEY` | Client (`app`) | Supported fallback alias if `EXPO_PUBLIC_SUPABASE_ANON_KEY` is unset. | No |
| `EXPO_PUBLIC_APP_ENV` | Client (`app`) | Runtime environment tag (`development` \| `preview` \| `production`, defaults to `development`). | No |
| `GEMINI_API_KEY` | Edge Function Secret | Server-side key used by `translate-message` to call Google Gemini API. | Yes (for AI Endpoint) |
| `AI_PROVIDER` | Edge Function Secret | AI provider identifier documented in `.env.example` (`gemini`). | No |
| `AI_MODEL` | Edge Function Secret | Gemini model name used by `translate-message` (defaults to `gemini-3.5-flash-lite`). | No |
| `SUPABASE_URL` | Edge Function Env | Supabase project URL automatically injected into Deno Edge Functions. | Yes (Backend Runtime) |
| `SUPABASE_SERVICE_ROLE_KEY` | Edge Function Env | Server-only service role key used by `sync-user-data` & `save-learning-session`. Never bundle on client. | Yes (Backend Sync) |
| `CLERK_JWKS_URL` | Edge Function Secret | Clerk JWKS endpoint used by `_shared/auth.ts` to cryptographically verify Clerk JWTs. | Yes (Authenticated Sync) |

---

## Working Demonstration & Links

- **GitHub Repository:** [github.com/its-anuraj/Vibro](https://github.com/its-anuraj/Vibro)
- **Live Screenshots:** Included in [Application Screenshots & Demonstration](#application-screenshots--demonstration) (`docs/screenshots/`)
- **Technical Specs:** [ARCHITECTURE.md](ARCHITECTURE.md), [HAPTIC_CODEBOOK.md](HAPTIC_CODEBOOK.md), [DATABASE.md](DATABASE.md), [API.md](API.md), [SETUP.md](SETUP.md), [TESTING.md](TESTING.md)
- **Video Demo / Public App Store Listing:** *Not yet available.*

---

## Practical Use Cases & Potential Impact

- **Contextual Travel & Arrival Cues:** Feel distinct patterns for *"Your cab is waiting on your left"* or *"Your delivery has arrived"* without staring at a phone screen.
- **Voice-to-Draft Translation:** Dictate a message on **Create** using speech recognition, review the parsed event details, and convert it cleanly to touch.
- **Spoken Walkthroughs for Low-Vision Users:** Use **Speak Guide** and **Read Question** during tactile lessons and blind quizzes, or enable `Auto-Speak Meanings & Errors` for immediate spoken feedback.
- **Silent Visual Practice:** Turn off `Enable Vibration Playback` in Settings to study pulse rhythms silently using proportional visual timelines.
- **Discreet Notification Filtering:** Select allowed apps in Android Notification Access to translate incoming messages locally into category/direction vibrations while respecting Quiet Hours.

---

## Limitations & Device Compatibility

- **Device Motor Differences:** Physical vibration precision varies across smartphones. Devices lacking amplitude control (`hasAmplitudeControl === false`) automatically fall back to duration/timing modulation.
- **Single-Motor Directional Encoding:** Because standard smartphones use a single vibration actuator rather than stereo directional motors, directions (left/right/forward/backward) are encoded via distinct asymmetric pulse contours rather than physical spatial movement.
- **Offline vs. Online AI Understanding:** Local contextual analysis runs offline, while Gemini AI semantic enrichment (`translate-message`) requires internet access and configured Supabase secrets. Ambiguous or uncertain sentences prompt user confirmation rather than guessing.
- **Platform Differences:**
  - `NotificationListenerService` (`modules/haptic-notifications`) and `VibrationEffect.createWaveform` (`modules/haptic-waveform`) target native **Android** builds (`dev client` / `APK`). Web/iOS/Expo Go do not host Android notification listeners.
  - Android’s `expo-speech` backend stops utterances on Pause and restarts cleanly from sentence start on Replay/Resume, whereas iOS exposes native `Speech.pause()`/`Speech.resume()`.
- **Verification Scope:** Automated checks (`tsc --noEmit`, `expo lint`, `expo-doctor`, and 23 Jest suites / 147 tests) and release APK (`app-release.apk`) UI/accessibility inspections on the `Pixel_7` emulator are verified; real physical-device linear/ERM vibration feel, live acoustic microphone dictation, and speaker audibility require testing on a physical phone.

---

## Future Roadmap

Planned enhancements not yet implemented in the current release:

1. **Physical Hardware Multi-Device Calibration:** Tuned waveform profiles across varied ERM and LRA haptic motors on physical Android and iOS devices.
2. **Recorded Video Walkthrough & Public Store Release:** Demo video recording and signed Google Play Console / App Store metadata aligned under the **Vibro** brand.
3. **Expanded Multi-Language Localization:** Localized UI, lessons, and non-English semantic/voice support beyond `en-US`, `en-GB`, and `en-IN`.
4. **Wearable / Companion Tactile Relay:** Exploring smartwatch companion vibration extensions alongside phone playback.

---

## Contributing

Contributions are welcome! To keep code quality and safety boundaries intact:

1. **Fork** the repository and create a feature branch (`git checkout -b feat/your-feature`).
2. Follow the strict separation between AI/voice parsing and deterministic haptic encoding (`Codebook v1.0`).
3. Add or update Jest unit/component tests for any changed logic or UI flows.
4. Ensure all validation commands pass before opening a Pull Request:
   ```bash
   npm run typecheck
   npm run lint
   npm test -- --watchAll=false
   ```

---

## License & Copyright

**Proprietary / All Rights Reserved**

**Copyright © 2026 Anuraj Singh. All Rights Reserved.**

This repository contains proprietary software and project materials owned by **Anuraj Singh**. Although the repository is publicly visible on GitHub, unauthorized copying, reproduction, reuse, modification, publication, redistribution, sublicensing, or commercial exploitation of this project—in whole or in part—is **not permitted** without the prior written permission of Anuraj Singh.

All third-party libraries, frameworks, fonts, and icon packs remain subject to their respective licenses. See the root [LICENSE](LICENSE) file for full details.

---

## Acknowledgements & Contact

- **Repository & Issues:** [https://github.com/its-anuraj/Vibro](https://github.com/its-anuraj/Vibro)
- Built with [Expo](https://expo.dev), [React Native](https://reactnative.dev), [NativeWind](https://www.nativewind.dev), [Supabase](https://supabase.com), [Clerk](https://clerk.com), and the [Google Gemini API](https://ai.google.dev).

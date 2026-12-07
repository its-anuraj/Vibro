# HapticLang (Vibro) — Complete Demo Narration Script

**Voice:** Male Neural English (`en-US-AndrewNeural`, neutral international accent, `+0%` natural pace)  
**Total Runtime:** `4:37.96` (`277.96s` — strictly under the 5:00 limit)  
**Pure Speech Duration:** `270.36s` across 9 synchronized scenes

---

## Scene 01 — Opening & Product Introduction (`00:00.35 – 00:17.68`, `17.33s`)
> Mobile devices communicate through screens and sound every day, leaving touch largely unused beyond generic buzzing. Meet HapticLang, presented as Vibro: an Android-first assistive app that converts messages, voice input, and alerts into structured, understandable vibration patterns.

## Scene 02 — Problem & Real-World Need (`00:18.48 – 00:46.51`, `28.03s`)
> Today's notification model leaves real communication gaps. Users with blindness or low vision depend heavily on spoken summaries and screen-reader labels, while Deaf and hard-of-hearing users can miss sound cues in noisy or silent rooms. Standard buzzes never reveal what happened, which direction matters, or how urgent a signal is, and letting generative AI invent raw motor timings creates unpredictable sensations. Users need a consistent, learnable tactile language.

## Scene 03 — Home Screen & Navigation Overview (`00:47.31 – 01:13.42`, `26.11s`)
> Here is the live HapticLang application running on Android. The Home screen centers directly around everyday action: Convert Message to Touch lets you type or speak an alert immediately, while Quick Actions link directly to Explore Patterns, Start Learning, and Create Pattern. Along the bottom navigation bar, users move smoothly between Home, tactile Notifications, the structured Learning hub, active Practice drills, and personalized Settings.

## Scene 04 — Message Conversion & Semantic Understanding (`01:14.22 – 01:55.21`, `40.99s`)
> Let's see how HapticLang understands a real message. Inside Create Haptic Message, users can enter up to five hundred characters or use push-to-talk voice dictation powered by Expo Speech Recognition. Selecting a phrase like 'Your cab is waiting on your left' and tapping Understand Message triggers local context analysis for negation, certainty, tense, and spatial cues, optionally assisted online by a Gemini Supabase Edge Function. Rather than guessing motor timings, the app populates verified structured fields inside Message Details—showing category, confidence tier, intent, pickup direction, and priority—so users can review or refine every parameter first.

## Scene 05 — Deterministic Codebook Generation & Custom Editor (`01:56.01 – 02:38.88`, `42.86s`)
> When we tap Generate Pattern, pure TypeScript logic validates the semantic payload with Zod and compiles it through Codebook version 1.0 into repeatable pulse and pause segments. Directional alerts use asymmetric contours—such as Short, Short, Long for left turns versus Long, Short, Short for right turns—displayed clearly on the proportional Pulse Timeline. On Android, our custom Kotlin HapticWaveform module drives VibratorManager waveforms using accessibility attributes, falling back cleanly to timing-only vibration when hardware lacks amplitude control. Users can also browse twenty-seven official patterns in the library or author custom signals under ten seconds inside the interactive pattern editor.

## Scene 06 — Learning, Practice Drills, Notifications & Settings (`02:39.68 – 03:21.27`, `41.59s`)
> A tactile language only succeeds when users can recognize patterns by feel. The Learn tab provides a five-level curriculum spanning seventeen guided lessons, while the Practice tab delivers blind baseline recognition drills and focused category drills backed by real SQLite accuracy and response-speed tracking. On Android, an opt-in NotificationListenerService classifies allowed app alerts and distinguishes incoming, outgoing, and missed calls locally on-device while respecting Quiet Hours. Inside Settings, users can switch sensory presets like Screen Reader, Deaf and Hard of Hearing, or Touch-First, tune vibration strength, select multilingual voice languages, and manage local data.

## Scene 07 — Technical Architecture & Engineering Stack (`03:22.07 – 04:00.37`, `38.30s`)
> Behind the interface sits a modular, local-first architecture built with React Native zero-point-eighty-eight, Expo SDK fifty-eight, TypeScript, and NativeWind. Seven Zustand stores and TanStack Query manage workflow state alongside Zod runtime validation and an offline Expo SQLite database, paired with optional Clerk authentication and Supabase PostgreSQL synchronization protected by Row Level Security. Two custom Kotlin Expo modules bridge native Android vibration and notification APIs, while our multilingual speech pipeline handles currency formatting, spaced security codes, and Hindi-English normalization.

## Scene 08 — Testing, Reliability & Honest Scope (`04:01.17 – 04:23.85`, `22.68s`)
> Reliability is backed by twenty-seven Jest suites totaling one hundred eighty-seven passing tests across encoding, waveform validation, priority queueing, call detection, speech safety, and persistence—alongside clean TypeScript and Expo lint checks. While Android emulators verify logic and routing, real tactile nuance still depends on physical vibration motors.

## Scene 09 — Closing & Product Vision (`04:24.65 – 04:37.11`, `12.46s`)
> By separating semantic understanding from deterministic tactile synthesis, HapticLang turns smartphone vibration into a clear, customizable, and learnable communication experience. Thank you for watching.

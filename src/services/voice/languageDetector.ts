import { chunkSpeechText, preprocessTextForSpeech } from '@/services/voice/speechPreprocessor';

export type DetectedSpeechLanguage = 'en' | 'hi' | 'hinglish';
export type SpeechTargetLocale = 'en-IN' | 'hi-IN' | 'en-GB' | 'en-US';

export interface LanguageDetectionResult {
  language: DetectedSpeechLanguage;
  confidence: number;
  hasDevanagari: boolean;
  hindiTokenCount: number;
  englishTokenCount: number;
}

export interface MultilingualSpeechSegment {
  originalText: string;
  speakableText: string;
  targetLocale: SpeechTargetLocale;
  detectedLanguage: DetectedSpeechLanguage;
}

// High-confidence conversational Roman Hindi words paired with accurate Devanagari phonetic forms
// so hi-IN Android TTS pronounces Roman Hindi naturally without English phonetics.
const ROMAN_HINDI_PHONETIC_MAP: Record<string, string> = {
  kal: 'कल',
  aaj: 'आज',
  abhi: 'अभी',
  yahan: 'यहाँ',
  wahan: 'वहाँ',
  kahan: 'कहाँ',
  kab: 'कब',
  kaise: 'कैसे',
  kyu: 'क्यूँ',
  kyun: 'क्यूँ',
  kyon: 'क्यों',
  kya: 'क्या',
  kaun: 'कौन',
  kitna: 'कितना',
  kitne: 'कितने',
  mujhe: 'मुझे',
  mujhko: 'मुझको',
  tujhe: 'तुझे',
  tumhe: 'तुम्हें',
  tumko: 'तुमको',
  hum: 'हम',
  ham: 'हम',
  tum: 'तुम',
  aap: 'आप',
  woh: 'वो',
  yeh: 'यह',
  ye: 'ये',
  ka: 'का',
  ki: 'की',
  ke: 'के',
  ko: 'को',
  se: 'से',
  pe: 'पे',
  par: 'पर',
  tak: 'तक',
  liye: 'लिए',
  saath: 'साथ',
  sath: 'साथ',
  baad: 'बाद',
  pehle: 'पहले',
  bina: 'बिना',
  wala: 'वाला',
  wali: 'वाली',
  wale: 'वाले',
  bhi: 'भी',
  toh: 'तो',
  nahi: 'नहीं',
  nhi: 'नहीं',
  na: 'ना',
  haan: 'हाँ',
  hanji: 'हाँजी',
  ji: 'जी',
  arey: 'अरे',
  yaar: 'यार',
  bhai: 'भाई',
  dost: 'दोस्त',
  ghar: 'घर',
  kaam: 'काम',
  paisa: 'पैसा',
  paise: 'पैसे',
  waqt: 'वक्त',
  din: 'दिन',
  raat: 'रात',
  subah: 'सुबह',
  shaam: 'शाम',
  khana: 'खाना',
  pani: 'पानी',
  gaadi: 'गाड़ी',
  gadi: 'गाड़ी',
  rasta: 'रास्ता',
  hai: 'है',
  hain: 'हैं',
  hun: 'हूँ',
  hoon: 'हूँ',
  tha: 'था',
  thi: 'थी',
  the: 'थे',
  hoga: 'होगा',
  hogi: 'होगी',
  honge: 'होंगे',
  kar: 'कर',
  karo: 'करो',
  karna: 'करना',
  krna: 'करना',
  karke: 'करके',
  karta: 'करता',
  karti: 'करती',
  karte: 'करते',
  kiya: 'किया',
  karunga: 'करूँगा',
  karungi: 'करूँगी',
  aa: 'आ',
  aao: 'आओ',
  aana: 'आना',
  aaya: 'आया',
  aayi: 'आयी',
  aaye: 'आये',
  ja: 'जा',
  jao: 'जाओ',
  jana: 'जाना',
  jaana: 'जाना',
  gaya: 'गया',
  gya: 'गया',
  gayi: 'गयी',
  gyi: 'गयी',
  gaye: 'गये',
  de: 'दे',
  dena: 'देना',
  diya: 'दिया',
  le: 'ले',
  lo: 'लो',
  lena: 'लेना',
  liya: 'लिया',
  bol: 'बोल',
  bolo: 'बोलो',
  bolna: 'बोलना',
  bola: 'बोला',
  bata: 'बता',
  batao: 'बताओ',
  batana: 'बताना',
  sun: 'सुन',
  suno: 'सुनो',
  dekh: 'देख',
  dekho: 'देखो',
  mil: 'मिल',
  milo: 'मिलो',
  milna: 'मिलना',
  mila: 'मिला',
  raha: 'रहा',
  rha: 'रहा',
  rahi: 'रही',
  rhi: 'रही',
  rahe: 'रहे',
  hua: 'हुआ',
  hui: 'हुई',
  hue: 'हुए',
  chahiye: 'चाहिए',
  chalo: 'चलो',
  ruk: 'रुक',
  ruko: 'रुको',
  bhej: 'भेज',
  bhejo: 'भेजो',
  bheja: 'भेजा',
  pahunch: 'पहुँच',
  pohoch: 'पहुँच',
  nikal: 'निकल',
  nikaal: 'निकाल',
  namaste: 'नमस्ते',
  dhanyawad: 'धन्यवाद',
  shukriya: 'शुक्रिया',
  kripya: 'कृपया',
  jaldi: 'जल्दी',
  theek: 'ठीक',
  thik: 'ठीक',
  accha: 'अच्छा',
  achha: 'अच्छा',
  acha: 'अच्छा',
  bahut: 'बहुत',
  bohot: 'बहोत',
  thoda: 'थोड़ा',
  zyada: 'ज़्यादा',
  zaroor: 'ज़रूर',
  bilkul: 'बिल्कुल',
  shayad: 'शायद',
  sab: 'सब',
  kuch: 'कुछ',
  koi: 'कोई',
  mera: 'मेरा',
  meri: 'मेरी',
  mere: 'मेरे',
  tera: 'तेरा',
  teri: 'तेरी',
  tumhara: 'तुम्हारा',
  tumhari: 'तुम्हारी',
  aapka: 'आपका',
  aapki: 'आपकी',
  apna: 'अपना',
  apni: 'अपनी',
  apne: 'अपने',
  uska: 'उसका',
  uski: 'उसकी',
  hamara: 'हमारा',
  hamari: 'हमारी',
  padega: 'पड़ेगा',
  padegi: 'पड़ेगी',
  hota: 'होता',
  hoti: 'होती',
};

// Loanwords that are spelled identically in English but spoken smoothly inside Hindi-dominant clauses
const ROMAN_LOANWORD_PHONETICS: Record<string, string> = {
  call: 'कॉल',
  wait: 'वेट',
  meeting: 'मीटिंग',
  time: 'टाइम',
  message: 'मैसेज',
  order: 'ऑर्डर',
  deliver: 'डिलीवर',
  delivered: 'डिलीवर',
  office: 'ऑफिस',
  please: 'प्लीज़',
  sorry: 'सॉरी',
  report: 'रिपोर्ट',
  send: 'सेंड',
  check: 'चेक',
  phone: 'फ़ोन',
};

// Ambiguous tokens shared with frequent English words; counted as Hindi only inside Hindi context
const CONTEXTUAL_HINDI_WORDS: Record<string, string> = {
  main: 'मैं',
  do: 'दो',
  me: 'में',
  hi: 'ही',
  ho: 'हो',
  no: 'नो',
  to: 'तो',
};

const SHORT_ENGLISH_FUNCTION_WORDS = new Set([
  'at',
  'am',
  'pm',
  'by',
  'or',
  'of',
  'as',
  'if',
  'on',
  'in',
  'up',
  'it',
  'we',
  'he',
  'my',
  'be',
]);

const STRONG_ENGLISH_WORDS = new Set([
  'the',
  'is',
  'are',
  'was',
  'were',
  'been',
  'have',
  'has',
  'had',
  'will',
  'would',
  'could',
  'should',
  'your',
  'you',
  'our',
  'their',
  'this',
  'that',
  'these',
  'those',
  'from',
  'with',
  'into',
  'for',
  'and',
  'but',
  'not',
  'only',
  'please',
  'call',
  'wait',
  'meeting',
  'time',
  'office',
  'report',
  'send',
  'check',
  'phone',
  'sorry',
  'successfully',
  'delivered',
  'payment',
  'transaction',
  'incoming',
  'outgoing',
  'missed',
  'reminder',
  'notification',
  'scheduled',
  'appointment',
  'shipped',
  'arrived',
  'verification',
  'message',
  'alert',
  'update',
  'because',
  'before',
  'after',
  'during',
  'about',
  'around',
]);

function extractWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0);
}

function classifyClauseTokens(clause: string): {
  devanagariCount: number;
  unambiguousHindiCount: number;
  englishCount: number;
  contextualHindiMatches: number;
  isHindiDominant: boolean;
} {
  const words = extractWords(clause);
  let devanagariCount = 0;
  let unambiguousHindiCount = 0;
  let englishCount = 0;
  let contextualHindiMatches = 0;

  for (const w of words) {
    if (/[\u0900-\u097F]/.test(w)) {
      devanagariCount += 1;
    } else if (Object.prototype.hasOwnProperty.call(ROMAN_HINDI_PHONETIC_MAP, w)) {
      unambiguousHindiCount += 1;
    } else if (Object.prototype.hasOwnProperty.call(CONTEXTUAL_HINDI_WORDS, w)) {
      contextualHindiMatches += 1;
    } else if (STRONG_ENGLISH_WORDS.has(w) || SHORT_ENGLISH_FUNCTION_WORDS.has(w)) {
      englishCount += 1;
    } else if (
      /^[a-z]{3,}$/.test(w) &&
      (/(tion|ment|ness|able|ible|ship|ing|ed|ly)$/.test(w) || words.length > 1)
    ) {
      englishCount += 1;
    }
  }

  const effectiveHindi =
    devanagariCount +
    unambiguousHindiCount +
    (unambiguousHindiCount > 0 || devanagariCount > 0 ? contextualHindiMatches : 0);

  const isHindiDominant =
    devanagariCount > 0 ||
    unambiguousHindiCount >= 2 ||
    (unambiguousHindiCount === 1 && effectiveHindi >= englishCount);

  return {
    devanagariCount,
    unambiguousHindiCount,
    englishCount,
    contextualHindiMatches,
    isHindiDominant,
  };
}

/**
 * Classifies natural text into English (`en`), Hindi (`hi`, Devanagari or Roman script),
 * or mixed code-switched `hinglish`.
 */
export function detectSpeechLanguage(rawText: string): LanguageDetectionResult {
  const text = rawText.trim();
  if (!text) {
    return {
      language: 'en',
      confidence: 0.5,
      hasDevanagari: false,
      hindiTokenCount: 0,
      englishTokenCount: 0,
    };
  }

  const stats = classifyClauseTokens(text);
  const effectiveHindi =
    stats.devanagariCount +
    stats.unambiguousHindiCount +
    (stats.devanagariCount > 0 || stats.unambiguousHindiCount > 0 ? stats.contextualHindiMatches : 0);

  const hasSignificantEnglish = stats.englishCount >= 2;

  if (stats.devanagariCount > 0 && !hasSignificantEnglish) {
    return {
      language: 'hi',
      confidence: 0.96,
      hasDevanagari: true,
      hindiTokenCount: effectiveHindi,
      englishTokenCount: stats.englishCount,
    };
  }

  if (effectiveHindi >= 1 && stats.englishCount >= 1) {
    return {
      language: 'hinglish',
      confidence: 0.9,
      hasDevanagari: stats.devanagariCount > 0,
      hindiTokenCount: effectiveHindi,
      englishTokenCount: stats.englishCount,
    };
  }

  if (stats.unambiguousHindiCount >= 2 && stats.englishCount === 0) {
    return {
      language: 'hi',
      confidence: 0.9,
      hasDevanagari: false,
      hindiTokenCount: effectiveHindi,
      englishTokenCount: 0,
    };
  }

  return {
    language: 'en',
    confidence: 0.92,
    hasDevanagari: false,
    hindiTokenCount: 0,
    englishTokenCount: stats.englishCount,
  };
}

function transliterateRomanHindiClause(clause: string): string {
  return clause
    .split(/(\s+)/)
    .map((token) => {
      if (!token.trim()) return token;
      const match = token.match(/^([^\p{L}\p{N}]*)([\p{L}\p{N}'-]+)([^\p{L}\p{N}]*)$/u);
      if (!match) return token;
      const [, leading, core, trailing] = match;
      const lower = core.toLowerCase();
      const mapped =
        ROMAN_HINDI_PHONETIC_MAP[lower] ??
        CONTEXTUAL_HINDI_WORDS[lower] ??
        ROMAN_LOANWORD_PHONETICS[lower];
      return mapped ? `${leading}${mapped}${trailing}` : token;
    })
    .join('');
}

function splitMixedClauseIntoLanguageSpans(
  clause: string
): { text: string; isHindiSpan: boolean }[] {
  const words = clause.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  // Look for multi-word English sub-phrases embedded inside Hinglish (e.g. "at 10 AM, please")
  const tokens = words.map((raw) => {
    const clean = raw.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    const isDevanagari = /[\u0900-\u097F]/.test(clean);
    const isStrongHindi =
      isDevanagari ||
      Object.prototype.hasOwnProperty.call(ROMAN_HINDI_PHONETIC_MAP, clean) ||
      Object.prototype.hasOwnProperty.call(CONTEXTUAL_HINDI_WORDS, clean);
    return { raw, clean, isDevanagari, isStrongHindi };
  });

  const spans: { text: string; isHindiSpan: boolean }[] = [];
  let i = 0;

  while (i < tokens.length) {
    if (tokens[i].isStrongHindi) {
      const start = i;
      i += 1;
      // Absorb up to 1 sandwiched loanword between Hindi tokens (e.g., "Kal meeting hai")
      while (i < tokens.length) {
        if (tokens[i].isStrongHindi) {
          i += 1;
          continue;
        }
        const nextIsStrongHindi = i + 1 < tokens.length && tokens[i + 1].isStrongHindi;
        if (
          nextIsStrongHindi &&
          Object.prototype.hasOwnProperty.call(ROMAN_LOANWORD_PHONETICS, tokens[i].clean)
        ) {
          i += 1;
          continue;
        }
        break;
      }
      spans.push({
        text: tokens
          .slice(start, i)
          .map((t) => t.raw)
          .join(' '),
        isHindiSpan: true,
      });
    } else {
      const start = i;
      while (i < tokens.length && !tokens[i].isStrongHindi) {
        i += 1;
      }
      spans.push({
        text: tokens
          .slice(start, i)
          .map((t) => t.raw)
          .join(' '),
        isHindiSpan: false,
      });
    }
  }

  return spans;
}

/**
 * Segments English, Hindi (Devanagari or Roman), and Hinglish text into natural
 * sequential TTS phrases routed to Indian English (`en-IN`) or Hindi (`hi-IN`).
 */
export function segmentMultilingualSpeech(
  rawText: string,
  options?: {
    preferredEnglishLocale?: 'en-IN' | 'en-GB' | 'en-US';
    explicitLanguageOverride?: 'auto' | 'en-IN' | 'hi-IN' | 'en-GB' | 'en-US';
    hasHindiVoice?: boolean;
  }
): MultilingualSpeechSegment[] {
  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const preferredEn: 'en-IN' | 'en-GB' | 'en-US' =
    options?.preferredEnglishLocale ?? 'en-IN';
  const hasHindiVoice = options?.hasHindiVoice ?? true;
  const override = options?.explicitLanguageOverride ?? 'auto';

  // Split at sentence / major clause breaks so mixed notification headers ("Message from WhatsApp.")
  // stay distinct from Hindi/Hinglish payloads without micro-chopping mid-phrase.
  const clauses = cleaned
    .split(/(?<=[.!?।\n;:])\s+|(?<=,)\s+/)
    .map((c) => c.trim())
    .filter(Boolean);

  const segments: MultilingualSpeechSegment[] = [];

  const appendSegment = (
    originalClause: string,
    speakable: string,
    locale: SpeechTargetLocale,
    lang: DetectedSpeechLanguage
  ) => {
    const subChunks = chunkSpeechText(speakable);
    for (const chunk of subChunks) {
      if (!chunk.trim()) continue;
      // Coalesce consecutive segments sharing the exact same locale & below chunk size limit
      const last = segments[segments.length - 1];
      if (
        last &&
        last.targetLocale === locale &&
        last.speakableText.length + chunk.length + 1 <= 220
      ) {
        last.originalText = `${last.originalText} ${originalClause}`.trim();
        last.speakableText = `${last.speakableText} ${chunk}`.trim();
      } else {
        segments.push({
          originalText: originalClause,
          speakableText: chunk,
          targetLocale: locale,
          detectedLanguage: lang,
        });
      }
    }
  };

  for (const clause of clauses) {
    const detection = detectSpeechLanguage(clause);

    // If user explicitly forced pure hi-IN in Settings on an Indian phrase
    if (override === 'hi-IN' && detection.language !== 'en') {
      const speakable = preprocessTextForSpeech(
        detection.hasDevanagari || !hasHindiVoice ? clause : transliterateRomanHindiClause(clause),
        { preferHindiCurrency: hasHindiVoice }
      );
      appendSegment(clause, speakable, hasHindiVoice ? 'hi-IN' : preferredEn, 'hi');
      continue;
    }

    if (detection.language === 'en') {
      const targetEn =
        override !== 'auto' && override !== 'hi-IN' ? override : preferredEn;
      const speakable = preprocessTextForSpeech(clause, { preferHindiCurrency: false });
      appendSegment(clause, speakable, targetEn, 'en');
      continue;
    }

    if (detection.language === 'hi') {
      const targetLocale: SpeechTargetLocale = hasHindiVoice ? 'hi-IN' : preferredEn;
      const candidateText =
        hasHindiVoice && !detection.hasDevanagari ? transliterateRomanHindiClause(clause) : clause;
      const speakable = preprocessTextForSpeech(candidateText, {
        preferHindiCurrency: hasHindiVoice,
      });
      appendSegment(clause, speakable, targetLocale, 'hi');
      continue;
    }

    // Hinglish code-switched clause
    if (!hasHindiVoice) {
      const speakable = preprocessTextForSpeech(clause, { preferHindiCurrency: false });
      appendSegment(clause, speakable, preferredEn, 'hinglish');
      continue;
    }

    const spans = splitMixedClauseIntoLanguageSpans(clause);
    for (const span of spans) {
      if (span.isHindiSpan) {
        const spanHindi = /[\u0900-\u097F]/.test(span.text)
          ? span.text
          : transliterateRomanHindiClause(span.text);
        const speakable = preprocessTextForSpeech(spanHindi, {
          preferHindiCurrency: true,
        });
        appendSegment(span.text, speakable, 'hi-IN', 'hinglish');
      } else {
        const speakable = preprocessTextForSpeech(span.text, {
          preferHindiCurrency: false,
        });
        appendSegment(span.text, speakable, preferredEn, 'hinglish');
      }
    }
  }

  return segments;
}

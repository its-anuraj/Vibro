const CURRENCY_WORD_EN: Record<string, string> = {
  '₹': 'rupees',
  'rs.': 'rupees',
  rs: 'rupees',
  inr: 'rupees',
  '$': 'dollars',
  usd: 'dollars',
  '€': 'euros',
  eur: 'euros',
  '£': 'pounds',
  gbp: 'pounds',
};

const MAX_SPEECH_CHUNK_CHARS = 220;

function formatCurrencyForSpeech(rawText: string, preferHindiWord = false): string {
  // Match leading currency symbol/code followed by number (e.g. ₹2,500, Rs. 500, $45.50)
  return rawText.replace(
    /(₹|\$|€|£|\b(?:Rs\.?|INR|USD|EUR|GBP))\s*([\d,]+(?:\.\d{1,2})?)/gi,
    (_full, symbolRaw: string, amount: string) => {
      const key = symbolRaw.toLowerCase();
      const unit =
        preferHindiWord && (key === '₹' || key === 'rs.' || key === 'rs' || key === 'inr')
          ? 'रुपये'
          : (CURRENCY_WORD_EN[key] ?? '');
      return unit ? `${amount} ${unit}` : `${amount}`;
    }
  );
}

function formatOtpDigitsForSpeech(rawText: string): string {
  if (!/\b(otp|verification\s*code|passcode|security\s*code|2fa|pin)\b/i.test(rawText)) {
    return rawText;
  }
  // Space out 4-8 digit security codes so TTS reads individual digits clearly
  return rawText.replace(/\b(\d{4,8})\b/g, (_m, digits: string) => digits.split('').join(' '));
}

function normalizeCommonAbbreviations(rawText: string): string {
  return rawText
    .replace(/\bOTP\b/g, 'O T P')
    .replace(/\bUPI\b/g, 'U P I')
    .replace(/\bPIN\b/g, 'P I N')
    .replace(/\bETA\b/gi, 'estimated arrival')
    .replace(/\b(pls|plz)\b/gi, 'please')
    .replace(/\btmrw\b/gi, 'tomorrow')
    .replace(/\bmsg\b/gi, 'message')
    .replace(/(\d+)\s*\b(?:mins?)\b(?=\s|$|[.,!?)])/gi, (_m, n: string) =>
      n === '1' ? '1 minute' : `${n} minutes`
    )
    .replace(/(\d+)\s*\b(?:hrs?)\b(?=\s|$|[.,!?)])/gi, (_m, n: string) =>
      n === '1' ? '1 hour' : `${n} hours`
    )
    .replace(/(\d+)\s*\b(?:secs?)\b(?=\s|$|[.,!?)])/gi, (_m, n: string) =>
      n === '1' ? '1 second' : `${n} seconds`
    )
    .replace(/\b(\d{1,2}):(\d{2})\s*(AM|PM)\b/gi, (_m, h: string, m: string, mer: string) => {
      const spacedMeridiem = mer.toUpperCase().split('').join(' ');
      return m === '00' ? `${h} ${spacedMeridiem}` : `${h}:${m} ${spacedMeridiem}`;
    });
}

function stripNoisyMetadataAndSymbols(rawText: string): string {
  return rawText
    .replace(/https?:\/\/\S+/gi, 'link')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/\s*[•|]+\s*/g, ', ')
    .replace(/[_*~`#]+/g, ' ')
    .replace(/\s+,/g, ',')
    .replace(/\s*,\s*,+/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalizes notification/UI text solely for natural TTS synthesis while preserving
 * all factual numbers, names, locations, and original stored records untouched.
 */
export function preprocessTextForSpeech(
  rawText: string,
  options?: { preferHindiCurrency?: boolean; normalizeEnglishAbbreviations?: boolean }
): string {
  const cleaned = stripNoisyMetadataAndSymbols(rawText);
  if (!cleaned) return '';

  const hasDevanagari = /[\u0900-\u097F]/.test(cleaned);
  let out = formatCurrencyForSpeech(cleaned, options?.preferHindiCurrency ?? hasDevanagari);
  out = formatOtpDigitsForSpeech(out);
  if (options?.normalizeEnglishAbbreviations !== false) {
    out = normalizeCommonAbbreviations(out);
  }
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Splits long speech strings into bounded sequential segments along natural
 * sentence/clause boundaries so TTS handles long messages without truncation.
 */
export function chunkSpeechText(text: string, maxChars = MAX_SPEECH_CHUNK_CHARS): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  if (normalized.length <= maxChars) return [normalized];

  const sentenceUnits = normalized
    .split(/(?<=[.!?।\n])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let buffer = '';

  const flushBuffer = () => {
    if (buffer.trim()) {
      chunks.push(buffer.trim());
      buffer = '';
    }
  };

  for (const unit of sentenceUnits) {
    if (unit.length > maxChars) {
      flushBuffer();
      const subClauses = unit.split(/(?<=[,;:])\s+/).filter(Boolean);
      for (const clause of subClauses) {
        if (clause.length <= maxChars) {
          if (buffer && `${buffer} ${clause}`.length <= maxChars) {
            buffer = `${buffer} ${clause}`;
          } else {
            flushBuffer();
            buffer = clause;
          }
        } else {
          flushBuffer();
          const words = clause.split(/\s+/);
          for (const word of words) {
            if (!buffer) {
              buffer = word;
            } else if (`${buffer} ${word}`.length <= maxChars) {
              buffer = `${buffer} ${word}`;
            } else {
              flushBuffer();
              buffer = word;
            }
          }
          flushBuffer();
        }
      }
      flushBuffer();
      continue;
    }

    if (!buffer) {
      buffer = unit;
    } else if (`${buffer} ${unit}`.length <= maxChars) {
      buffer = `${buffer} ${unit}`;
    } else {
      flushBuffer();
      buffer = unit;
    }
  }

  flushBuffer();
  return chunks;
}

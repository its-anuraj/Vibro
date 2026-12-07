import { parseNavigationInstruction } from '@/features/notifications/parser';
import {
  NotificationCategory,
  ParsedNavigationInstruction,
  ValidatedRawNotification,
} from '@/schemas/notification';
import {
  PLAYBACK_PRIORITY,
  PlaybackPriority,
  StandardSignalId,
} from '@/types/haptics';

export interface NotificationClassification {
  category: NotificationCategory;
  signalId: StandardSignalId | null;
  priority: PlaybackPriority;
  confidence: number;
  isEmergency: boolean;
  requiresFallback: boolean;
  isNoise?: boolean;
  reason: string;
  normalizedTitle: string;
  normalizedBody: string;
  accessibleSummary: string;
  navigation?: ParsedNavigationInstruction | null;
}

const CONFIDENCE_THRESHOLD = 0.6;

const EMERGENCY_PACKAGES = new Set([
  'com.android.cellbroadcastreceiver',
  'com.google.android.cellbroadcastreceiver',
  'com.google.android.apps.safetyhub',
]);

const NAVIGATION_PACKAGES = new Set([
  'com.google.android.apps.maps',
  'com.waze',
  'com.ubercab',
  'com.olacabs.customer',
  'com.rapido.passenger',
  'com.citymapper.app.release',
  'com.mapfactor.navigator',
  'net.osmand',
]);

const CALL_PACKAGES = new Set([
  'com.google.android.dialer',
  'com.android.dialer',
  'com.samsung.android.dialer',
  'com.android.incallui',
  'com.truecaller',
]);

const PAYMENT_PACKAGES = new Set([
  'com.google.android.apps.nbu.paisa.user',
  'com.phonepe.app',
  'net.one97.paytm',
  'in.org.npci.upiapp',
  'com.dreamplug.androidapp',
  'com.paypal.android.p2pmobile',
  'com.venmo',
  'com.squareup.cash',
  'com.chase.sig.android',
  'com.sbi.lotusintouch',
  'com.snapwork.hdfc',
  'com.csam.icici.bank.imobile',
  'com.axis.mobile',
  'com.revolut.revolut',
]);

const DELIVERY_PACKAGES = new Set([
  'in.amazon.mshop.android.shopping',
  'com.amazon.mshop.android.shopping',
  'com.flipkart.android',
  'com.myntra.android',
  'in.swiggy.android',
  'com.application.zomato',
  'com.ubercab.eats',
  'com.dd.doordash',
  'com.instacart.client',
  'com.fedex.ida.android',
  'com.ups.mobile.android',
  'com.dhl.exp.dhlmobile',
  'com.bluedart.android',
  'com.zeptoconsumerapp',
  'com.grofers.customerapp',
]);

const MESSAGING_PACKAGES = new Set([
  'com.whatsapp',
  'com.whatsapp.w4b',
  'org.telegram.messenger',
  'org.thoughtcrime.securesms',
  'com.google.android.apps.messaging',
  'com.android.mms',
  'com.facebook.orca',
  'com.samsung.android.messaging',
  'com.Slack',
  'com.discord',
  'com.microsoft.teams',
  'jp.naver.line.android',
  'com.viber.voip',
  'com.google.android.gm',
]);

const SOCIAL_PACKAGES = new Set([
  'com.instagram.android',
  'com.facebook.katana',
  'com.twitter.android',
  'com.zhiliaoapp.musically',
  'com.ss.android.ugc.trill',
  'com.linkedin.android',
  'com.reddit.frontpage',
  'com.snapchat.android',
  'com.google.android.youtube',
  'com.instagram.barcelona',
]);

const CALENDAR_REMINDER_PACKAGES = new Set([
  'com.google.android.calendar',
  'com.samsung.android.calendar',
  'com.android.calendar',
  'com.google.android.deskclock',
  'com.android.deskclock',
  'com.todoist',
  'com.ticktick.task',
  'com.microsoft.todos',
  'com.google.android.keep',
]);

const UPDATE_PACKAGES = new Set([
  'com.android.vending',
  'com.google.android.packageinstaller',
  'com.sec.android.app.samsungapps',
  'com.wssyncmldm',
  'com.google.android.gms',
]);

export function normalizeNotificationText(raw: string): string {
  return raw
    .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildAccessibleSummary(
  label: string,
  appName: string,
  title: string,
  body: string
): string {
  const headline = title && title.toLowerCase() !== appName.toLowerCase() ? `${title}: ` : '';
  const detail = body || title || 'New alert received';
  return `${label} from ${appName}. ${headline}${detail}`.trim();
}

export function isGenericSystemCallLabel(value: string, appName: string): boolean {
  const clean = value.trim();
  if (!clean) return true;
  if (appName.trim() && clean.toLowerCase() === appName.trim().toLowerCase()) return true;
  return /^(incoming(?:\s+(?:video|voice|audio))?\s+call|outgoing(?:\s+(?:video|voice|audio))?\s+call|ongoing(?:\s+(?:video|voice|audio))?\s+call|(?:\d+\s+)?missed(?:\s+(?:video|voice|audio))?\s+calls?|missed\s+\d+\s+calls?|new\s+voicemail|unknown(?:\s+caller)?|private\s+number|no\s+caller\s+id|phone|dialer|call(?:\s+ended)?|tap\s+to\s+return\s+to\s+call)$/i.test(
    clean
  );
}

function formatCallerDisplay(title: string, body: string, appName: string): string {
  const cleanTitle = title.trim();
  const cleanBody = body.trim();
  if (!isGenericSystemCallLabel(cleanTitle, appName)) {
    return cleanTitle;
  }
  if (!isGenericSystemCallLabel(cleanBody, appName)) {
    return cleanBody;
  }
  return 'unknown caller';
}

function buildCallSummary(prefix: string, title: string, body: string, appName: string): string {
  const caller = formatCallerDisplay(title, body, appName);
  return caller === 'unknown caller' ? `${prefix} from unknown caller` : `${prefix} from ${caller}`;
}

function isOngoingOrEmptyNoise(
  raw: ValidatedRawNotification,
  androidCat: string,
  normalizedTitle: string,
  normalizedBody: string,
  combined: string
): boolean {
  const alnumCount = combined.replace(/[^\p{L}\p{N}]/gu, '').length;
  if (alnumCount < 2 && androidCat !== 'call' && androidCat !== 'alarm') {
    return true;
  }

  const protectedCat =
    androidCat === 'call' ||
    androidCat === 'alarm' ||
    androidCat === 'navigation' ||
    androidCat === 'err';
  if (raw.isOngoing && !protectedCat) {
    return true;
  }

  if (protectedCat) return false;

  // Background transfer / silent USB / battery daemon telemetry that offers no user action
  if (
    /\b(charging via usb|usb file transfer|usb debugging connected|displaying over other apps|running in background|tap for more options|tap to view battery usage)\b/i.test(
      combined
    )
  ) {
    return true;
  }

  if (
    androidCat === 'progress' ||
    (/\b(downloading|uploading|syncing|backing up)\b/i.test(combined) &&
      /\b\d{1,3}%\b/.test(combined) &&
      !/\b(complete|completed|finished|ready to install|failed|error)\b/i.test(combined))
  ) {
    return true;
  }

  // Meaningful check: single punctuation noise even with title
  if (!normalizedTitle && !normalizedBody) {
    return true;
  }

  return false;
}

function isAggressivePromoNoise(combined: string): boolean {
  const hasExplicitPromo =
    /\b(flat|up\s+to|extra)\s+\d{1,2}%\s*off\b/i.test(combined) ||
    /\b(claim|win|won)\s+(your\s+)?(free|prize|bonus|jackpot|voucher|cashback)\b/i.test(combined) ||
    /\b(flash\s+sale|mega\s+sale|lowest\s+prices?|hurry,?\s+limited\s+time|use\s+coupon\s+code|buy\s+\d+\s+get\s+\d+|subscribe\s+now)\b/i.test(
      combined
    );

  if (!hasExplicitPromo) return false;

  // Never suppress if genuine transaction, OTP, emergency, or confirmed order delivery is present
  const hasProtectedIntent =
    /\b(otp|verification\s*code|2fa|debited|credited|payment\s+(?:of|successful|failed|received)|transaction|shipped|out\s+for\s+delivery|delivered|unauthorized|fraud|emergency|missed\s+call|incoming\s+call)\b/i.test(
      combined
    );

  return !hasProtectedIntent;
}

function isSecurityOrFraudAlert(combined: string): boolean {
  return /\b(unauthorized\s+(?:transaction|login|access|charge)|suspicious\s+(?:activity|login|transaction)|fraud\s+alert|account\s+(?:compromised|suspended|blocked|locked)|unrecognized\s+(?:sign[- ]?in|device)|security\s+breach)\b/i.test(
    combined
  );
}

function isCriticalEmergency(combined: string, pkg: string, androidCat: string): boolean {
  if (EMERGENCY_PACKAGES.has(pkg)) return true;
  if (androidCat === 'alarm') return true;
  if (isSecurityOrFraudAlert(combined)) return true;

  return (
    /\b(emergency|amber\s+alert|evacuate|shelter\s+in\s+place|earthquake|tornado|hurricane|flood\s+warning|fire\s+alarm|critical\s+alert|sos|medical\s+alert|urgent\s+security|alerta\s+de\s+emergencia)\b/i.test(
      combined
    ) || /आपातकाल/.test(combined)
  );
}

function isOtpVerification(combined: string, hasCurrencyAmount: boolean): boolean {
  const hasOtpIntent =
    /\b(otp|one[- ]time\s*(?:password|passcode|code|pin)|verification\s*code|security\s*code|2fa|two[- ]factor|auth(?:entication)?\s*code|login\s*code|confirm(?:ation)?\s*code|passcode|código\s*de\s*verificación)\b/i.test(
      combined
    ) || /ओटीपी|सत्यापन\s*कोड/.test(combined);

  if (!hasOtpIntent) return false;

  // Guard against currency values masquerading as codes unless explicit OTP wording is also matched
  if (
    hasCurrencyAmount &&
    !/\b(otp|verification\s*code|2fa|passcode)\b/i.test(combined) &&
    !/ओटीपी|सत्यापन\s*कोड/.test(combined)
  ) {
    return false;
  }

  return (
    /\b(?:\d{4,8}|[A-Z0-9]{3,4}-[A-Z0-9]{3,4})\b/i.test(combined) ||
    /\botp\b/i.test(combined) ||
    /ओटीपी/.test(combined)
  );
}

function isOutgoingOngoingOrEndedCall(
  raw: ValidatedRawNotification,
  combined: string,
  androidCat: string
): boolean {
  if (
    raw.callDirection === 'outgoing' ||
    raw.callDirection === 'ongoing' ||
    raw.callDirection === 'ended'
  ) {
    return true;
  }

  if (
    /\b(outgoing\s+(?:video\s+|voice\s+)?call|dialling|dialing|calling\.\.\.|ongoing\s+call|in\s+call|active\s+call|call\s+ended|ended\s+call|declined\s+call|tap\s+to\s+return\s+to\s+call)\b/i.test(
      combined
    )
  ) {
    return true;
  }

  // Dialing wording like "Calling Mom" or "Alex Calling..." (distinct from "Alex is calling")
  if (
    androidCat === 'call' &&
    /\bcalling\b/i.test(combined) &&
    !/\b(is\s+calling|are\s+calling|incoming)\b/i.test(combined)
  ) {
    return true;
  }

  // Ongoing timer like "00:12" inside a CATEGORY_CALL notification
  if (androidCat === 'call' && raw.isOngoing && /\b\d{1,2}:\d{2}\b/.test(combined) && !/\bincoming\b/i.test(combined)) {
    return true;
  }

  return false;
}

function isMissedCall(
  raw: ValidatedRawNotification,
  combined: string,
  androidCat: string
): boolean {
  if (raw.callDirection === 'missed' || androidCat === 'missed_call') return true;
  return (
    /\b(missed\s+(?:video\s+|voice\s+|audio\s+)?call|missed\s+\d+\s+calls?|llamada\s+perdida|appel\s+manqué|new\s+voicemail)\b/i.test(
      combined
    ) || /मिस्ड\s*कॉल/.test(combined)
  );
}

function isIncomingCall(
  raw: ValidatedRawNotification,
  combined: string,
  pkg: string,
  androidCat: string
): boolean {
  if (isMissedCall(raw, combined, androidCat)) return false;
  if (isOutgoingOngoingOrEndedCall(raw, combined, androidCat)) return false;

  if (raw.callDirection === 'incoming') return true;
  if (raw.callDirection === 'unknown') return false;

  const hasExplicitIncomingHint =
    /\b(incoming\s+(?:video\s+|voice\s+|audio\s+)?call|is\s+calling(?:\s+you)?|incoming\s+call|ringing)\b/i.test(
      combined
    );

  if (hasExplicitIncomingHint) return true;

  // Bare CATEGORY_CALL without callDirection from dialer only treated as incoming if not ongoing/dialing/ended
  if (androidCat === 'call' && !raw.isOngoing) return true;
  if (CALL_PACKAGES.has(pkg) && hasExplicitIncomingHint) return true;
  return false;
}

function isPaymentOrBanking(
  combined: string,
  pkg: string,
  hasCurrencyAmount: boolean
): boolean {
  const fromPaymentApp =
    PAYMENT_PACKAGES.has(pkg) ||
    /\b(gpay|google\s*pay|phonepe|paytm|upi|hdfc|icici|sbi|axis|paypal|venmo|chase|bank)\b/i.test(
      combined
    );

  const hasTransactionIntent =
    /\b(payment|paid|debited|credited|received|transferred|transaction|upi|imps|neft|rtgs|wallet|card\s+ending|a\/c|account\s+(?:credited|debited)|auto[- ]?pay|invoice|refund|payout|salary|withdraw(?:n|al)|payment\s+failed|declined|pago|pagado)\b/i.test(
      combined
    ) || /भुगतान|डेबिट|क्रेडिट/.test(combined);

  if (
    hasTransactionIntent &&
    (hasCurrencyAmount ||
      fromPaymentApp ||
      /\b(successful|failed|declined|confirmed|processed)\b/i.test(combined) ||
      /सफल|प्राप्त|असफल/.test(combined))
  ) {
    return true;
  }

  return fromPaymentApp && hasCurrencyAmount;
}

function isDeliveryOrOrderUpdate(combined: string, pkg: string): boolean {
  const fromDeliveryPkg =
    DELIVERY_PACKAGES.has(pkg) ||
    /\b(fedex|ups|dhl|bluedart|swiggy|zomato|doordash|instacart|amazon|flipkart|courier|delivery\s+partner)\b/i.test(
      combined
    );

  const hasOrderState =
    /\b(order\s+(?:has\s+been\s+|is\s+)?(?:confirmed|packed|shipped|dispatched|delivered|ready|delayed)|out\s+for\s+delivery|shipped|dispatched|package\s+(?:arrived|delivered|delayed|at\s+door)|parcel|tracking|delivery\s+(?:partner|executive|driver|arriving|today)|arriving\s+(?:today|soon|in\s+\d+)|en\s+camino|envío|entregado)\b/i.test(
      combined
    ) || /डिलीवरी|डिलीवर|ऑर्डर|पहुँच\s*गया/.test(combined);

  return hasOrderState || (fromDeliveryPkg && /\b(order|package|parcel|delivery|rider|driver|eta)\b/i.test(combined));
}

function isReminderOrCalendar(combined: string, pkg: string, androidCat: string): boolean {
  if (androidCat === 'event' || androidCat === 'reminder') return true;
  if (CALENDAR_REMINDER_PACKAGES.has(pkg)) return true;

  return (
    /\b(reminder|calendar|meeting|appointment|starts\s+in|due\s+(?:today|tomorrow|in)|event\s+starting|timer|scheduled\s+for|medication|pill|recordatorio|cita)\b/i.test(
      combined
    ) || /रिमाइंडर/.test(combined)
  );
}

function isImportantPersonalMessage(combined: string): boolean {
  return /\b(urgent|asap|emergency|immediately|call\s+me\s+(?:now|back|asap)|important|please\s+reply|help\s+me|waiting\s+for\s+you)\b/i.test(
    combined
  );
}

function isPersonalMessage(combined: string, pkg: string, androidCat: string): boolean {
  if (androidCat === 'msg' || androidCat === 'email') return true;
  if (MESSAGING_PACKAGES.has(pkg)) return true;
  return /\b(sent\s+you\s+a\s+message|replied\s+to\s+you|new\s+message|direct\s+message|\bdm\b|messaged\s+you)\b/i.test(
    combined
  );
}

function isSocialActivity(combined: string, pkg: string, androidCat: string): boolean {
  if (/\b(sent\s+you\s+a\s+message|direct\s+message)\b/i.test(combined)) return false;
  if (androidCat === 'social') return true;
  if (SOCIAL_PACKAGES.has(pkg)) {
    return /\b(liked|commented|mentioned|tagged|followed|started\s+following|reacted|subscribed|uploaded|reposted|retweeted|connection|view(?:ed)?\s+your)\b/i.test(
      combined
    ) || combined.length >= 6;
  }
  return /\b(liked\s+your|commented\s+on|started\s+following|mentioned\s+you|tagged\s+you|new\s+follower)\b/i.test(
    combined
  );
}

function isAppOrSoftwareUpdate(combined: string, pkg: string): boolean {
  if (UPDATE_PACKAGES.has(pkg) && /\b(updat|install|version|ready|available|patch)\b/i.test(combined)) {
    return true;
  }
  return /\b(update\s+(?:available|installed|ready|completed)|updated\s+to\s+v?\d|new\s+version\s+available|\d+\s+apps?\s+updated|restart\s+to\s+finish\s+updating|firmware\s+update|software\s+update)\b/i.test(
    combined
  );
}

/**
 * Deterministic, context-aware on-device notification intent & meaning classifier.
 * Never calls remote cloud AI on private notification content and avoids false vibrations
 * on meaningless noise or ambiguous navigation negations.
 */
export function classifyIncomingNotification(
  raw: ValidatedRawNotification
): NotificationClassification {
  const normalizedTitle = normalizeNotificationText(raw.title);
  const rawBody =
    raw.bigText || raw.text || raw.textLines[raw.textLines.length - 1] || raw.subText || '';
  const normalizedBody = normalizeNotificationText(rawBody);
  const combined = normalizeNotificationText(`${normalizedTitle} ${normalizedBody}`).toLowerCase();
  const pkg = raw.packageName.toLowerCase();
  const androidCat = (raw.category ?? '').toLowerCase();

  // 1. Suppress ongoing silent telemetry, blank group shells, and corrupt/empty symbols
  if (isOngoingOrEmptyNoise(raw, androidCat, normalizedTitle, normalizedBody, combined)) {
    return {
      category: 'general',
      signalId: null,
      priority: PLAYBACK_PRIORITY.GENERAL,
      confidence: 0.2,
      isEmergency: false,
      requiresFallback: false,
      isNoise: true,
      reason: 'Ongoing or empty background notification skipped without vibrating.',
      normalizedTitle,
      normalizedBody,
      accessibleSummary: buildAccessibleSummary('Skipped noise', raw.appName, normalizedTitle, normalizedBody),
    };
  }

  const hasCurrencyAmount =
    /(?:[₹$€£¥]|rs\.?|inr|usd|eur|gbp)\s*[\d,]+/i.test(`${normalizedTitle} ${normalizedBody}`);

  // 2. Critical Emergencies & Security Fraud Alerts
  if (isCriticalEmergency(combined, pkg, androidCat)) {
    const securityFraud = isSecurityOrFraudAlert(combined);
    return {
      category: 'emergency',
      signalId: securityFraud ? 'DANGER' : 'EMERGENCY',
      priority: PLAYBACK_PRIORITY.EMERGENCY,
      confidence: 0.98,
      isEmergency: true,
      requiresFallback: false,
      reason: securityFraud
        ? 'Critical security or unauthorized activity alert.'
        : 'Matched critical safety, cell broadcast, or emergency trigger.',
      normalizedTitle,
      normalizedBody,
      accessibleSummary: buildAccessibleSummary(
        securityFraud ? 'Security alert' : 'Emergency alert',
        raw.appName,
        normalizedTitle,
        normalizedBody
      ),
    };
  }

  // 3. System / Hardware Warnings (low battery, overheating, system error category)
  if (
    androidCat === 'err' ||
    /\b(low\s+battery|battery\s+(?:low|critical)|overheating|storage\s+almost\s+full|system\s+error)\b/i.test(
      combined
    )
  ) {
    return {
      category: 'app_alert',
      signalId: 'DANGER',
      priority: PLAYBACK_PRIORITY.URGENT_NAVIGATION,
      confidence: 0.88,
      isEmergency: false,
      requiresFallback: false,
      reason: 'System or device condition warning.',
      normalizedTitle,
      normalizedBody,
      accessibleSummary: buildAccessibleSummary('Warning alert', raw.appName, normalizedTitle, normalizedBody),
    };
  }

  // 4. Outgoing / Ongoing / Ended Calls must NEVER be classified or announced as incoming calls
  if (isMissedCall(raw, combined, androidCat)) {
    return {
      category: 'missed_call',
      signalId: 'MISSED_CALL',
      priority: PLAYBACK_PRIORITY.NAVIGATION_CALL,
      confidence: 0.96,
      isEmergency: false,
      requiresFallback: false,
      reason: 'Recognized missed call or voicemail notification.',
      normalizedTitle,
      normalizedBody,
      accessibleSummary: buildCallSummary('Missed call', normalizedTitle, normalizedBody, raw.appName),
    };
  }

  if (isOutgoingOngoingOrEndedCall(raw, combined, androidCat)) {
    return {
      category: 'general',
      signalId: null,
      priority: PLAYBACK_PRIORITY.GENERAL,
      confidence: 0.94,
      isEmergency: false,
      requiresFallback: false,
      isNoise: true,
      reason: 'Outgoing, active, or ended call suppressed so it is never announced as incoming.',
      normalizedTitle,
      normalizedBody,
      accessibleSummary: normalizedTitle || normalizedBody || 'Active or ended call',
    };
  }

  if (isIncomingCall(raw, combined, pkg, androidCat)) {
    return {
      category: 'incoming_call',
      signalId: 'CALL',
      priority: PLAYBACK_PRIORITY.NAVIGATION_CALL,
      confidence: 0.96,
      isEmergency: false,
      requiresFallback: false,
      reason: 'Recognized active incoming call.',
      normalizedTitle,
      normalizedBody,
      accessibleSummary: buildCallSummary('Incoming call', normalizedTitle, normalizedBody, raw.appName),
    };
  }

  // 5. OTP / Two-Factor Verification Codes (evaluated before general bank SMS so codes don't blur with promos)
  if (isOtpVerification(combined, hasCurrencyAmount)) {
    return {
      category: 'otp',
      signalId: 'OTP_CODE',
      priority: PLAYBACK_PRIORITY.URGENT_NAVIGATION,
      confidence: 0.96,
      isEmergency: false,
      requiresFallback: false,
      reason: 'Extracted one-time verification code intent.',
      normalizedTitle,
      normalizedBody,
      accessibleSummary: buildAccessibleSummary('Verification code', raw.appName, normalizedTitle, normalizedBody),
    };
  }

  // 6. Banking & Payment Confirmations / Debits / Credits
  if (isPaymentOrBanking(combined, pkg, hasCurrencyAmount)) {
    return {
      category: 'payment',
      signalId: 'PAYMENT_ALERT',
      priority: PLAYBACK_PRIORITY.NAVIGATION_CALL,
      confidence: 0.93,
      isEmergency: false,
      requiresFallback: false,
      reason: 'Understood banking or payment transaction alert.',
      normalizedTitle,
      normalizedBody,
      accessibleSummary: buildAccessibleSummary('Payment alert', raw.appName, normalizedTitle, normalizedBody),
    };
  }

  // 7. Aggressive Promotional / Coupon Clickbait Guard (after checking OTP, Payments & Calls)
  if (isAggressivePromoNoise(combined)) {
    return {
      category: 'general',
      signalId: null,
      priority: PLAYBACK_PRIORITY.GENERAL,
      confidence: 0.3,
      isEmergency: false,
      requiresFallback: false,
      isNoise: true,
      reason: 'Promotional marketing banner suppressed without vibration.',
      normalizedTitle,
      normalizedBody,
      accessibleSummary: buildAccessibleSummary('Promotional alert', raw.appName, normalizedTitle, normalizedBody),
    };
  }

  // 8. Strict Turn-by-Turn Navigation Routing
  const rawCombinedForNav = `${normalizedTitle} ${normalizedBody}`.trim();
  const navParsed = parseNavigationInstruction(rawCombinedForNav);
  const isNavSource =
    androidCat === 'navigation' ||
    NAVIGATION_PACKAGES.has(pkg) ||
    pkg.includes('maps') ||
    pkg.includes('waze');

  if (isNavSource || (navParsed.isNavigationCue && !isDeliveryOrOrderUpdate(combined, pkg))) {
    if (navParsed.requiresFallback || !navParsed.action) {
      return {
        category: 'navigation',
        signalId: null,
        priority: PLAYBACK_PRIORITY.URGENT_NAVIGATION,
        confidence: 0.52,
        isEmergency: false,
        requiresFallback: true,
        reason: navParsed.reason,
        normalizedTitle,
        normalizedBody,
        navigation: navParsed,
        accessibleSummary: `Navigation warning from ${raw.appName}: ${navParsed.reason}`,
      };
    }

    const navPriority =
      navParsed.timingBand === 'immediate' || navParsed.action === 'STOP'
        ? PLAYBACK_PRIORITY.URGENT_NAVIGATION
        : PLAYBACK_PRIORITY.NAVIGATION_CALL;

    return {
      category: 'navigation',
      signalId: navParsed.action,
      priority: navPriority,
      confidence: 0.94,
      isEmergency: false,
      requiresFallback: false,
      reason: navParsed.reason,
      normalizedTitle,
      normalizedBody,
      navigation: navParsed,
      accessibleSummary: buildAccessibleSummary('Navigation update', raw.appName, normalizedTitle, normalizedBody),
    };
  }

  // 9. Delivery, Order & Shipping Updates
  if (isDeliveryOrOrderUpdate(combined, pkg)) {
    return {
      category: 'delivery',
      signalId: 'DELIVERY_UPDATE',
      priority: PLAYBACK_PRIORITY.MESSAGE_REMINDER,
      confidence: 0.9,
      isEmergency: false,
      requiresFallback: false,
      reason: 'Recognized order tracking or delivery fulfillment update.',
      normalizedTitle,
      normalizedBody,
      accessibleSummary: buildAccessibleSummary('Delivery update', raw.appName, normalizedTitle, normalizedBody),
    };
  }

  // 10. Calendar Events & Reminders
  if (isReminderOrCalendar(combined, pkg, androidCat)) {
    return {
      category: 'reminder',
      signalId: 'REMINDER',
      priority: PLAYBACK_PRIORITY.MESSAGE_REMINDER,
      confidence: 0.91,
      isEmergency: false,
      requiresFallback: false,
      reason: 'Recognized calendar event or scheduled reminder.',
      normalizedTitle,
      normalizedBody,
      accessibleSummary: buildAccessibleSummary('Reminder', raw.appName, normalizedTitle, normalizedBody),
    };
  }

  // 11. Personal Messages (Urgent Direct vs Routine Chat)
  if (isPersonalMessage(combined, pkg, androidCat)) {
    const isUrgent = isImportantPersonalMessage(combined);
    return {
      category: isUrgent ? 'important_message' : 'message',
      signalId: isUrgent ? 'IMPORTANT_MESSAGE' : 'MESSAGE',
      priority: isUrgent ? PLAYBACK_PRIORITY.NAVIGATION_CALL : PLAYBACK_PRIORITY.MESSAGE_REMINDER,
      confidence: isUrgent ? 0.92 : 0.89,
      isEmergency: false,
      requiresFallback: false,
      reason: isUrgent ? 'Urgent personal message detected.' : 'Personal chat or SMS message detected.',
      normalizedTitle,
      normalizedBody,
      accessibleSummary: buildAccessibleSummary(
        isUrgent ? 'Important message' : 'Message',
        raw.appName,
        normalizedTitle,
        normalizedBody
      ),
    };
  }

  // 12. Social Media Interactions
  if (isSocialActivity(combined, pkg, androidCat)) {
    return {
      category: 'social',
      signalId: 'SOCIAL_INTERACTION',
      priority: PLAYBACK_PRIORITY.GENERAL,
      confidence: 0.85,
      isEmergency: false,
      requiresFallback: false,
      reason: 'Recognized social media interaction.',
      normalizedTitle,
      normalizedBody,
      accessibleSummary: buildAccessibleSummary('Social alert', raw.appName, normalizedTitle, normalizedBody),
    };
  }

  // 13. Application Updates
  if (isAppOrSoftwareUpdate(combined, pkg)) {
    return {
      category: 'app_update',
      signalId: 'APP_UPDATE',
      priority: PLAYBACK_PRIORITY.GENERAL,
      confidence: 0.86,
      isEmergency: false,
      requiresFallback: false,
      reason: 'Recognized software or application update status.',
      normalizedTitle,
      normalizedBody,
      accessibleSummary: buildAccessibleSummary('App update', raw.appName, normalizedTitle, normalizedBody),
    };
  }

  // 14. General Meaningful Informational Updates vs Low-Confidence Safe Fallback
  const wordTokens = combined.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token));
  const meaningfulScore =
    wordTokens.length >= 2 && normalizedTitle.length >= 2 ? 0.72 : wordTokens.length === 1 && normalizedBody.length >= 3 ? 0.65 : 0.45;

  if (meaningfulScore < CONFIDENCE_THRESHOLD) {
    return {
      category: 'general',
      signalId: null,
      priority: PLAYBACK_PRIORITY.GENERAL,
      confidence: meaningfulScore,
      isEmergency: false,
      requiresFallback: true,
      reason: 'Low confidence notification content — avoiding uncertain vibration.',
      normalizedTitle,
      normalizedBody,
      accessibleSummary: buildAccessibleSummary('Notification', raw.appName, normalizedTitle, normalizedBody),
    };
  }

  return {
    category: 'general',
    signalId: 'GENERAL_NOTIFICATION',
    priority: PLAYBACK_PRIORITY.GENERAL,
    confidence: meaningfulScore,
    isEmergency: false,
    requiresFallback: false,
    reason: 'General informational notification.',
    normalizedTitle,
    normalizedBody,
    accessibleSummary: buildAccessibleSummary('Notification', raw.appName, normalizedTitle, normalizedBody),
  };
}

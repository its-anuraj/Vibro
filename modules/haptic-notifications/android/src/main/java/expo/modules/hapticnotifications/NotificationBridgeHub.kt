package expo.modules.hapticnotifications

import android.content.Context
import android.media.AudioAttributes
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import java.lang.ref.WeakReference
import java.util.concurrent.ConcurrentHashMap

data class BackgroundClassificationResult(
  val deliveryStatus: String,
  val category: String,
  val signalId: String?
)

/**
 * Coordinates live events between Android's NotificationListenerService and Expo's JS bridge,
 * deduplicates rapid re-posts, and provides deterministic non-overlapping sequential background
 * fallback vibrations when the React Native JS bridge is inactive.
 */
object NotificationBridgeHub {
  @Volatile
  var isServiceConnected: Boolean = false

  @Volatile
  private var moduleRef: WeakReference<HapticNotificationsModule>? = null

  @Volatile
  private var observingJsEvents: Boolean = false

  private val recentFingerprints = ConcurrentHashMap<String, Long>()
  private val recentContentFingerprints = ConcurrentHashMap<String, Long>()
  private val activeCallStates = ConcurrentHashMap<String, String>()
  private const val DEDUP_WINDOW_MS = 12_000L
  private const val CONTENT_DEDUP_WINDOW_MS = 30_000L
  private const val BG_QUEUE_GAP_MS = 240L
  private const val MAX_BG_QUEUE_MS = 10_000L

  private val queueLock = Any()
  private var queueBusyUntilUptimeMs: Long = 0L

  private val bgQueueThread: HandlerThread by lazy {
    HandlerThread("VibroBgHapticQueue").apply { start() }
  }

  private val bgQueueHandler: Handler by lazy {
    Handler(bgQueueThread.looper)
  }

  private val EMERGENCY_REGEX = Regex(
    """\b(emergency|amber\s+alert|evacuate|shelter\s+in\s+place|earthquake|tornado|hurricane|flood\s+warning|fire\s+alarm|critical\s+alert|sos|unauthorized\s+(?:transaction|login)|fraud\s+alert|suspicious\s+(?:activity|login)|security\s+breach)\b""",
    RegexOption.IGNORE_CASE
  )
  private val OTP_REGEX = Regex(
    """\b(otp|one[- ]time\s*(?:password|passcode|code|pin)|verification\s*code|security\s*code|2fa|two[- ]factor|passcode)\b""",
    RegexOption.IGNORE_CASE
  )
  private val MISSED_CALL_REGEX = Regex(
    """\b(missed\s+(?:video\s+|voice\s+|audio\s+)?call|missed\s+\d+\s+calls?|new\s+voicemail|llamada\s+perdida)\b""",
    RegexOption.IGNORE_CASE
  )
  private val CURRENCY_REGEX = Regex("""(?:[₹$€£¥]|rs\.?|inr|usd|eur|gbp)\s*[\d,]+""", RegexOption.IGNORE_CASE)
  private val PAYMENT_REGEX = Regex(
    """(?:\b(payment|paid|debited|credited|received|transferred|transaction|upi|imps|neft|refund|payout|declined|pago)\b|भुगतान|डेबिट|क्रेडिट)""",
    RegexOption.IGNORE_CASE
  )
  private val DELIVERY_REGEX = Regex(
    """(?:\b(order\s+(?:confirmed|packed|shipped|dispatched|delivered)|out\s+for\s+delivery|shipped|dispatched|package\s+(?:arrived|delivered)|parcel|tracking|delivery\s+partner)\b|ऑर्डर|डिलीवरी|डिलीवर)""",
    RegexOption.IGNORE_CASE
  )
  private val PROMO_NOISE_REGEX = Regex(
    """\b((?:flat|up\s+to|extra)\s+\d{1,2}%\s*off|(?:claim|win|won)\s+(?:your\s+)?(?:free|prize|bonus|voucher)|flash\s+sale|mega\s+sale|use\s+coupon\s+code)\b""",
    RegexOption.IGNORE_CASE
  )
  private val SOCIAL_REGEX = Regex(
    """\b(liked\s+your|commented\s+on|started\s+following|mentioned\s+you|tagged\s+you|new\s+follower|reacted)\b""",
    RegexOption.IGNORE_CASE
  )
  private val UPDATE_REGEX = Regex(
    """\b(update\s+(?:available|installed|ready|completed)|updated\s+to|new\s+version\s+available|firmware\s+update)\b""",
    RegexOption.IGNORE_CASE
  )

  fun registerModule(module: HapticNotificationsModule) {
    moduleRef = WeakReference(module)
  }

  fun unregisterModule(module: HapticNotificationsModule) {
    if (moduleRef?.get() === module) {
      moduleRef = null
      observingJsEvents = false
    }
  }

  fun setObserving(active: Boolean, module: HapticNotificationsModule) {
    moduleRef = WeakReference(module)
    observingJsEvents = active
  }

  fun hasActiveJsBridge(): Boolean {
    return observingJsEvents && moduleRef?.get() != null
  }

  fun emitPostedIfListening(payload: Map<String, Any?>): Boolean {
    val mod = moduleRef?.get() ?: return false
    if (!observingJsEvents) return false
    return try {
      mod.sendEvent("onNotificationPosted", payload)
      true
    } catch (_: Exception) {
      false
    }
  }

  fun emitRemovedIfListening(payload: Map<String, Any?>): Boolean {
    val mod = moduleRef?.get() ?: return false
    if (!observingJsEvents) return false
    return try {
      mod.sendEvent("onNotificationRemoved", payload)
      true
    } catch (_: Exception) {
      false
    }
  }

  fun emitListenerStateChanged(connected: Boolean) {
    val mod = moduleRef?.get() ?: return
    if (!observingJsEvents) return
    try {
      mod.sendEvent("onListenerStateChanged", mapOf("serviceConnected" to connected))
    } catch (_: Exception) {
      // Non-fatal
    }
  }

  /**
   * Suppresses identical repeated notifications within DEDUP_WINDOW_MS.
   */
  fun isDuplicateAndRecord(fingerprint: String, nowMs: Long = System.currentTimeMillis()): Boolean {
    if (recentFingerprints.size > 120) {
      recentFingerprints.entries.removeIf { nowMs - it.value > DEDUP_WINDOW_MS * 2 }
    }
    val previous = recentFingerprints[fingerprint]
    if (previous != null && nowMs - previous < DEDUP_WINDOW_MS) {
      return true
    }
    recentFingerprints[fingerprint] = nowMs
    return false
  }

  /**
   * Suppresses identical (package + title + body) notifications across distinct notification keys
   * such as Android child + group-summary double posts.
   */
  private val BIDI_REGEX = Regex("[\u200E\u200F\u202A-\u202E\u2066-\u2069]")

  fun isContentDuplicateAndRecord(
    packageName: String,
    title: String,
    body: String,
    isGroupSummary: Boolean,
    nowMs: Long = System.currentTimeMillis()
  ): Boolean {
    val normTitle = BIDI_REGEX.replace(title, "").replace(Regex("\\s+"), " ").trim().lowercase()
    val normBody = BIDI_REGEX.replace(body, "").replace(Regex("\\s+"), " ").trim().lowercase()
    if (normTitle.isBlank() && normBody.isBlank()) return false

    if (recentContentFingerprints.size > 120) {
      recentContentFingerprints.entries.removeIf { nowMs - it.value > CONTENT_DEDUP_WINDOW_MS * 2 }
    }

    val contentKey = "$packageName|$normTitle|$normBody"
    val swappedContentKey = "$packageName|$normBody|$normTitle"
    val prevForward = recentContentFingerprints[contentKey]
    val prevSwapped = if (swappedContentKey != contentKey) recentContentFingerprints[swappedContentKey] else null
    if (prevForward != null && nowMs - prevForward < if (isGroupSummary) CONTENT_DEDUP_WINDOW_MS else 4_000L) {
      return true
    }
    if (prevSwapped != null && nowMs - prevSwapped < CONTENT_DEDUP_WINDOW_MS) {
      return true
    }
    recentContentFingerprints[contentKey] = nowMs
    return false
  }

  fun updateCallStateAndShouldEmit(callKey: String, callDirection: String): Pair<Boolean, Boolean> {
    val prev = activeCallStates[callKey]
    if (activeCallStates.size > 60) {
      activeCallStates.clear()
    }
    activeCallStates[callKey] = callDirection
    val shouldCancelActiveRing =
      prev == "incoming" && (callDirection == "ongoing" || callDirection == "ended" || callDirection == "outgoing")
    val shouldEmit = when (callDirection) {
      "outgoing", "ongoing", "ended", "unknown" -> false
      "incoming", "missed" -> prev != callDirection
      else -> true
    }
    return Pair(shouldEmit, shouldCancelActiveRing)
  }

  fun clearCallState(callKey: String) {
    activeCallStates.remove(callKey)
  }

  private fun classifyForBackground(
    isEmergencyHint: Boolean,
    category: String?,
    callDirection: String?,
    packageName: String,
    title: String,
    body: String,
    isOngoing: Boolean
  ): Triple<String, String?, Pair<LongArray, IntArray>?> {
    val combined = "$title $body".trim()
    val pkgLower = packageName.lowercase()
    val catLower = (category ?: "").lowercase()
    val emergencyMatch = isEmergencyHint || catLower == "alarm" || EMERGENCY_REGEX.containsMatchIn(combined)

    if (emergencyMatch) {
      return Triple(
        "emergency",
        "EMERGENCY",
        Pair(
          longArrayOf(85, 60, 85, 60, 260, 240, 130, 75, 130, 75, 130),
          intArrayOf(255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255)
        )
      )
    }

    val protectedCat = catLower == "call" || catLower == "navigation" || catLower == "err"
    if (isOngoing && !protectedCat) {
      return Triple("general", null, null)
    }

    val alnumCount = combined.count { it.isLetterOrDigit() }
    if (alnumCount < 2 && catLower != "call") {
      return Triple("general", null, null)
    }

    if (
      callDirection == "outgoing" ||
      callDirection == "ongoing" ||
      callDirection == "ended" ||
      callDirection == "unknown"
    ) {
      return Triple("general", null, null)
    }

    if (callDirection == "missed" || catLower == "missed_call" || MISSED_CALL_REGEX.containsMatchIn(combined)) {
      return Triple(
        "missed_call",
        "MISSED_CALL",
        Pair(longArrayOf(310, 120, 105, 190, 105), intArrayOf(210, 0, 175, 0, 175))
      )
    }

    if (callDirection == "incoming") {
      return Triple(
        "incoming_call",
        "CALL",
        Pair(longArrayOf(280, 90, 280, 260, 280, 90, 280), intArrayOf(230, 0, 230, 0, 230, 0, 230))
      )
    }

    val hasCurrency = CURRENCY_REGEX.containsMatchIn(combined)
    if (OTP_REGEX.containsMatchIn(combined) && (!hasCurrency || combined.contains("otp", ignoreCase = true))) {
      return Triple(
        "otp",
        "OTP_CODE",
        Pair(longArrayOf(85, 80, 85, 80, 85, 80, 85), intArrayOf(225, 0, 225, 0, 225, 0, 225))
      )
    }

    if (PAYMENT_REGEX.containsMatchIn(combined) || (hasCurrency && pkgLower.contains("bank"))) {
      return Triple(
        "payment",
        "PAYMENT_ALERT",
        Pair(longArrayOf(115, 85, 175, 115, 295), intArrayOf(175, 0, 205, 0, 240))
      )
    }

    if (PROMO_NOISE_REGEX.containsMatchIn(combined)) {
      return Triple("general", null, null)
    }

    if (catLower == "err") {
      return Triple(
        "app_alert",
        "DANGER",
        Pair(longArrayOf(190, 95, 190, 95, 360), intArrayOf(235, 0, 235, 0, 250))
      )
    }

    if (DELIVERY_REGEX.containsMatchIn(combined)) {
      return Triple(
        "delivery",
        "DELIVERY_UPDATE",
        Pair(longArrayOf(135, 95, 135, 245, 225), intArrayOf(195, 0, 195, 0, 215))
      )
    }

    if (catLower == "reminder" || catLower == "event") {
      return Triple(
        "reminder",
        "REMINDER",
        Pair(longArrayOf(140, 130, 140, 130, 260), intArrayOf(170, 0, 170, 0, 205))
      )
    }

    if (
      catLower == "msg" ||
      catLower == "email" ||
      pkgLower.contains("whatsapp") ||
      pkgLower.contains("messaging") ||
      pkgLower.contains("telegram")
    ) {
      return Triple(
        "message",
        "MESSAGE",
        Pair(longArrayOf(165, 115, 215), intArrayOf(185, 0, 200))
      )
    }

    if (catLower == "social" || SOCIAL_REGEX.containsMatchIn(combined)) {
      return Triple(
        "social",
        "SOCIAL_INTERACTION",
        Pair(longArrayOf(75, 95, 115), intArrayOf(145, 0, 160))
      )
    }

    if (UPDATE_REGEX.containsMatchIn(combined) || pkgLower == "com.android.vending") {
      return Triple(
        "app_update",
        "APP_UPDATE",
        Pair(longArrayOf(155, 145, 245), intArrayOf(175, 0, 200))
      )
    }

    return Triple(
      "general",
      "GENERAL_NOTIFICATION",
      Pair(longArrayOf(180, 110, 180), intArrayOf(185, 0, 185))
    )
  }

  /**
   * Deterministic non-directional tactile cues used strictly when the React Native JS bridge
   * is not running in memory. Plays sequentially using an internal HandlerThread queue.
   */
  fun playBackgroundFallback(
    context: Context,
    config: NativeMonitorConfig,
    isEmergency: Boolean,
    category: String?,
    callDirection: String? = null,
    packageName: String,
    title: String = "",
    body: String = "",
    isOngoing: Boolean = false
  ): BackgroundClassificationResult {
    val (resolvedCategory, signalId, waveform) = classifyForBackground(
      isEmergencyHint = isEmergency,
      category = category,
      callDirection = callDirection,
      packageName = packageName,
      title = title,
      body = body,
      isOngoing = isOngoing
    )

    if (signalId == null || waveform == null) {
      return BackgroundClassificationResult("suppressed_noise", resolvedCategory, null)
    }

    val isEffectiveEmergency = isEmergency || resolvedCategory == "emergency"

    if (!config.vibrationEnabled || !config.backgroundHapticsEnabled) {
      return BackgroundClassificationResult("muted_settings", resolvedCategory, signalId)
    }
    if (NotificationPrefsStore.isQuietHoursBlocked(config, isEffectiveEmergency)) {
      return BackgroundClassificationResult("muted_quiet_hours", resolvedCategory, signalId)
    }

    val speedFactor = when (config.patternSpeed) {
      "slow" -> 1.35
      "fast" -> 0.78
      else -> 1.0
    }

    val (timings, amps) = waveform
    val scaledTimings = LongArray(timings.size) { i ->
      (timings[i] * speedFactor).toLong().coerceIn(40L, 2000L)
    }
    val scaledAmps = IntArray(amps.size) { i ->
      if (amps[i] == 0) 0 else (amps[i] * config.vibrationStrength).toInt().coerceIn(35, 255)
    }

    val waveformDurationMs = scaledTimings.sum()
    val scheduled = enqueueOrTriggerBackgroundVibration(
      context = context.applicationContext,
      timings = scaledTimings,
      amplitudes = scaledAmps,
      durationMs = waveformDurationMs,
      isEmergency = isEffectiveEmergency
    )

    return if (scheduled) {
      BackgroundClassificationResult("handled_in_background", resolvedCategory, signalId)
    } else {
      BackgroundClassificationResult("hardware_unavailable", resolvedCategory, signalId)
    }
  }

  private fun enqueueOrTriggerBackgroundVibration(
    context: Context,
    timings: LongArray,
    amplitudes: IntArray,
    durationMs: Long,
    isEmergency: Boolean
  ): Boolean {
    val vibrator = try {
      getVibrator(context)
    } catch (_: Exception) {
      return false
    }
    if (!vibrator.hasVibrator()) return false

    val now = SystemClock.uptimeMillis()
    var delayMs = 0L

    synchronized(queueLock) {
      if (isEmergency) {
        bgQueueHandler.removeCallbacksAndMessages(null)
        try {
          vibrator.cancel()
        } catch (_: Exception) {
          // Ignore
        }
        queueBusyUntilUptimeMs = now + durationMs + BG_QUEUE_GAP_MS
        delayMs = 0L
      } else if (queueBusyUntilUptimeMs > now) {
        val pendingWait = queueBusyUntilUptimeMs - now
        if (pendingWait > MAX_BG_QUEUE_MS) {
          // Avoid unbounded queue lag if many low-priority bursts flood at once
          return false
        }
        delayMs = pendingWait
        queueBusyUntilUptimeMs += durationMs + BG_QUEUE_GAP_MS
      } else {
        queueBusyUntilUptimeMs = now + durationMs + BG_QUEUE_GAP_MS
        delayMs = 0L
      }
    }

    if (delayMs <= 0L) {
      return triggerDirectVibrator(context, timings, amplitudes)
    }

    bgQueueHandler.postDelayed({
      triggerDirectVibrator(context, timings, amplitudes)
    }, delayMs)
    return true
  }

  fun cancelVibrator(context: Context) {
    synchronized(queueLock) {
      bgQueueHandler.removeCallbacksAndMessages(null)
      queueBusyUntilUptimeMs = 0L
    }
    try {
      val vibrator = getVibrator(context)
      if (vibrator.hasVibrator()) {
        vibrator.cancel()
      }
    } catch (_: Exception) {
      // Safe no-op
    }
  }

  private fun getVibrator(context: Context): Vibrator {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val mgr = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
      mgr.defaultVibrator
    } else {
      @Suppress("DEPRECATION")
      context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
    }
  }

  private fun vibrateCompat(vibrator: Vibrator, effect: VibrationEffect) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val attrs = VibrationAttributes.Builder()
        .setUsage(VibrationAttributes.USAGE_ACCESSIBILITY)
        .build()
      vibrator.vibrate(effect, attrs)
    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      @Suppress("DEPRECATION")
      val audioAttrs = AudioAttributes.Builder()
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .setUsage(AudioAttributes.USAGE_ASSISTANCE_ACCESSIBILITY)
        .build()
      @Suppress("DEPRECATION")
      vibrator.vibrate(effect, audioAttrs)
    }
  }

  private fun triggerDirectVibrator(
    context: Context,
    timings: LongArray,
    amplitudes: IntArray
  ): Boolean {
    return try {
      val vibrator = getVibrator(context)
      if (!vibrator.hasVibrator()) return false

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && vibrator.hasAmplitudeControl()) {
        try {
          vibrateCompat(vibrator, VibrationEffect.createWaveform(timings, amplitudes, -1))
          return true
        } catch (_: Exception) {
          // Fall through to timing-only waveform
        }
      }

      val alternating = mutableListOf<Long>()
      alternating.add(0L)
      for (t in timings) {
        alternating.add(t)
      }
      val altArray = alternating.toLongArray()
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        vibrateCompat(vibrator, VibrationEffect.createWaveform(altArray, -1))
      } else {
        @Suppress("DEPRECATION")
        vibrator.vibrate(altArray, -1)
      }
      true
    } catch (_: Exception) {
      false
    }
  }
}

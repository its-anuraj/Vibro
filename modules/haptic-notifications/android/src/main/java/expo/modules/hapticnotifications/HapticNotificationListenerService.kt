package expo.modules.hapticnotifications

import android.Manifest
import android.app.Notification
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.telephony.TelephonyManager
import androidx.core.content.ContextCompat

/**
 * Android NotificationListenerService bound by the system once the user grants
 * Notification Access in Android Settings. Processes notification payloads strictly on-device.
 */
class HapticNotificationListenerService : NotificationListenerService() {

  override fun onListenerConnected() {
    super.onListenerConnected()
    NotificationBridgeHub.isServiceConnected = true
    NotificationBridgeHub.emitListenerStateChanged(true)
  }

  override fun onListenerDisconnected() {
    super.onListenerDisconnected()
    NotificationBridgeHub.isServiceConnected = false
    NotificationBridgeHub.emitListenerStateChanged(false)
  }

  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn == null) return

    val pkg = sbn.packageName ?: return
    if (pkg == applicationContext.packageName) {
      return
    }

    val notification = sbn.notification ?: return
    val extras: Bundle = notification.extras ?: Bundle.EMPTY

    val isGroupSummary = (notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0
    val isOngoing = (notification.flags and Notification.FLAG_ONGOING_EVENT) != 0

    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim() ?: ""
    val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim() ?: ""
    val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim() ?: ""
    val subText = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString()?.trim() ?: ""
    val textLines = readTextLines(extras)

    val effectiveBody = bigText.ifBlank { text }.ifBlank { textLines.lastOrNull() ?: "" }
    if (isGroupSummary && effectiveBody.isBlank()) {
      return
    }
    if (title.isBlank() && effectiveBody.isBlank()) {
      return
    }

    val category = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
      notification.category
    } else {
      null
    }

    val config = NotificationPrefsStore.getConfig(applicationContext)
    if (!config.monitoringEnabled) {
      return
    }

    val isCellBroadcastOrEmergency =
      pkg.contains("cellbroadcast") ||
        category == Notification.CATEGORY_ALARM ||
        containsEmergencyHint(title, effectiveBody)

    val isNoiseSystemPackage =
      (pkg == "com.android.systemui" || pkg == "android") &&
        category != Notification.CATEGORY_ERROR &&
        !isCellBroadcastOrEmergency &&
        isOngoing

    if (isNoiseSystemPackage) {
      return
    }

    val isPackageAllowed =
      config.monitoredPackages.isEmpty() ||
        config.monitoredPackages.contains(pkg) ||
        (config.emergencyPassThrough && isCellBroadcastOrEmergency)

    if (!isPackageAllowed) {
      return
    }

    // Determine exact call direction using Android CallStyle, Actions, AudioManager, and TelephonyManager
    val callDirection = resolveCallDirection(
      notification = notification,
      extras = extras,
      category = category,
      packageName = pkg,
      title = title,
      body = effectiveBody,
      subText = subText,
      isOngoing = isOngoing
    )

    if (callDirection != "none") {
      if (isGroupSummary && callDirection == "missed" && isGenericMissedCallSummary(title, effectiveBody)) {
        return
      }
      val (shouldEmitCall, shouldCancelActive) =
        NotificationBridgeHub.updateCallStateAndShouldEmit(sbn.key, callDirection)
      if (shouldCancelActive) {
        NotificationBridgeHub.cancelVibrator(applicationContext)
      }
      if (!shouldEmitCall) {
        // Never announce or vibrate outgoing calls, ongoing active calls, ended calls, or duplicate ringing updates
        return
      }
    }

    val nowMs = System.currentTimeMillis()
    val fingerprint = "${sbn.key}|${title.lowercase()}|${effectiveBody.lowercase()}"
    if (NotificationBridgeHub.isDuplicateAndRecord(fingerprint, nowMs)) {
      return
    }

    if (NotificationBridgeHub.isContentDuplicateAndRecord(pkg, title, effectiveBody, isGroupSummary, nowMs)) {
      return
    }

    val appLabel = resolveAppLabel(pkg)
    val payload = mutableMapOf<String, Any?>(
      "notificationKey" to sbn.key,
      "notificationId" to sbn.id,
      "packageName" to pkg,
      "appName" to appLabel,
      "title" to title,
      "text" to text,
      "bigText" to bigText,
      "subText" to subText,
      "textLines" to textLines,
      "category" to category,
      "isOngoing" to isOngoing,
      "isGroupSummary" to isGroupSummary,
      "callDirection" to callDirection,
      "postTime" to sbn.postTime,
      "receivedAtMs" to nowMs,
      "handledInBackground" to false
    )

    val dispatchedToJs = NotificationBridgeHub.emitPostedIfListening(payload)
    if (!dispatchedToJs) {
      val bgResult = NotificationBridgeHub.playBackgroundFallback(
        context = applicationContext,
        config = config,
        isEmergency = isCellBroadcastOrEmergency,
        category = category,
        callDirection = callDirection,
        packageName = pkg,
        title = title,
        body = effectiveBody,
        isOngoing = isOngoing
      )
      if (bgResult.deliveryStatus == "suppressed_noise") {
        return
      }
      payload["handledInBackground"] = true
      payload["backgroundDeliveryStatus"] = bgResult.deliveryStatus
      payload["backgroundCategory"] = bgResult.category
      payload["backgroundSignalId"] = bgResult.signalId
      NotificationPrefsStore.enqueuePendingNotification(applicationContext, payload)
    }
  }

  override fun onNotificationRemoved(
    sbn: StatusBarNotification?,
    rankingMap: RankingMap?,
    reason: Int
  ) {
    if (sbn == null) return
    val pkg = sbn.packageName ?: return
    if (pkg == applicationContext.packageName) return

    NotificationBridgeHub.clearCallState(sbn.key)

    val category = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
      sbn.notification?.category
    } else {
      null
    }

    val dispatched = NotificationBridgeHub.emitRemovedIfListening(
      mapOf(
        "notificationKey" to sbn.key,
        "packageName" to pkg,
        "category" to category,
        "reason" to reason,
        "removedAtMs" to System.currentTimeMillis()
      )
    )

    if (!dispatched && (category == Notification.CATEGORY_CALL || category == Notification.CATEGORY_ALARM)) {
      NotificationBridgeHub.cancelVibrator(applicationContext)
    }
  }

  private fun resolveCallDirection(
    notification: Notification,
    extras: Bundle,
    category: String?,
    packageName: String,
    title: String,
    body: String,
    subText: String,
    isOngoing: Boolean
  ): String {
    val combined = "$title $body $subText".lowercase()

    if (
      category == "missed_call" ||
      combined.contains("missed call") ||
      combined.contains("missed video call") ||
      combined.contains("missed voice call") ||
      combined.contains("new voicemail") ||
      combined.contains("llamada perdida")
    ) {
      return "missed"
    }

    if (
      combined.contains("call ended") ||
      combined.contains("declined call") ||
      combined.contains("disconnected")
    ) {
      return "ended"
    }

    val isCallRelated =
      category == Notification.CATEGORY_CALL ||
        packageName.contains("dialer") ||
        packageName.contains("incallui") ||
        packageName.contains("telecom")

    if (!isCallRelated && !combined.contains("incoming call") && !combined.contains("outgoing call")) {
      return "none"
    }

    // 1. Android 12+ Notification.CallStyle metadata ("android.callType": 1=INCOMING, 2=ONGOING, 3=SCREENING)
    val extraCallType = extras.getInt("android.callType", -1)
    if (extraCallType == 2) {
      return if (isDialingPhrase(combined)) "outgoing" else "ongoing"
    }

    // 2. Notification actions ("Answer"/"Decline" = incoming; "Hang up"/"End call"/"Mute"/"Speaker" without Answer = outgoing/ongoing)
    val actionTitles = notification.actions?.mapNotNull { it.title?.toString()?.trim()?.lowercase() } ?: emptyList()
    val hasAnswerAction = actionTitles.any { it.contains("answer") || it.contains("accept") }
    val hasHangupOrOngoingAction = actionTitles.any {
      it.contains("hang up") ||
        it.contains("end call") ||
        it == "end" ||
        it.contains("mute") ||
        it.contains("speaker") ||
        it.contains("hold")
    }

    if (hasHangupOrOngoingAction && !hasAnswerAction) {
      return if (isDialingPhrase(combined)) "outgoing" else "ongoing"
    }

    // 3. Explicit wording / ongoing chronometer / channel ID cues
    val usesChronometer = extras.getBoolean(Notification.EXTRA_SHOW_CHRONOMETER, false)
    val channelLower = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      (notification.channelId ?: "").lowercase()
    } else {
      ""
    }
    val hasCallTimer = Regex("""\b\d{1,2}:\d{2}\b""").containsMatchIn(combined)

    if (
      combined.contains("outgoing") ||
      channelLower.contains("outgoing") ||
      isDialingPhrase(combined)
    ) {
      return "outgoing"
    }

    if (
      usesChronometer ||
      hasCallTimer ||
      combined.contains("ongoing call") ||
      combined.contains("in call") ||
      combined.contains("active call") ||
      combined.contains("tap to return") ||
      channelLower.contains("ongoing")
    ) {
      return "ongoing"
    }

    // 4. Native AudioManager mode (no runtime permission required)
    val audioMode = try {
      (applicationContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager)?.mode
    } catch (_: Exception) {
      null
    }

    // Check explicit Telephony state only if READ_PHONE_STATE was already granted
    val telephonyState = readTelephonyCallStateIfPermitted()
    if (telephonyState == TelephonyManager.CALL_STATE_OFFHOOK) {
      return if (isDialingPhrase(combined)) "outgoing" else "ongoing"
    }
    if (audioMode == AudioManager.MODE_IN_CALL || audioMode == AudioManager.MODE_IN_COMMUNICATION) {
      return if (isDialingPhrase(combined)) "outgoing" else "ongoing"
    }

    if (extraCallType == 1 || hasAnswerAction || channelLower.contains("incoming")) {
      return "incoming"
    }

    if (
      telephonyState == TelephonyManager.CALL_STATE_RINGING ||
      audioMode == AudioManager.MODE_RINGTONE ||
      combined.contains("incoming call") ||
      combined.contains("incoming video") ||
      combined.contains("incoming voice") ||
      combined.contains("is calling") ||
      combined.contains("ringing")
    ) {
      return "incoming"
    }

    // Ongoing notification from a dialer without Answer/Ringing confirmation is NOT a new incoming call
    if (isOngoing) {
      return "ongoing"
    }

    return "unknown"
  }

  private fun isDialingPhrase(combined: String): Boolean {
    return combined.contains("dialing") ||
      combined.contains("dialling") ||
      combined.contains("calling") && !combined.contains("is calling") && !combined.contains("incoming") ||
      combined.contains("connecting") ||
      combined.contains("outgoing call")
  }

  private fun readTelephonyCallStateIfPermitted(): Int? {
    return try {
      val granted = ContextCompat.checkSelfPermission(
        applicationContext,
        Manifest.permission.READ_PHONE_STATE
      ) == PackageManager.PERMISSION_GRANTED
      if (!granted) return null
      val tm = applicationContext.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
        ?: return null
      @Suppress("DEPRECATION")
      tm.callState
    } catch (_: Exception) {
      null
    }
  }

  private fun readTextLines(extras: Bundle): List<String> {
    val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES) ?: return emptyList()
    return lines.mapNotNull { it?.toString()?.trim() }.filter { it.isNotEmpty() }.takeLast(5)
  }

  private fun resolveAppLabel(packageName: String): String {
    return try {
      val pm = applicationContext.packageManager
      val appInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        pm.getApplicationInfo(packageName, PackageManager.ApplicationInfoFlags.of(0))
      } else {
        @Suppress("DEPRECATION")
        pm.getApplicationInfo(packageName, 0)
      }
      pm.getApplicationLabel(appInfo).toString()
    } catch (_: Exception) {
      packageName
    }
  }

  private fun isGenericMissedCallSummary(title: String, body: String): Boolean {
    val genericMissedRegex = Regex("""^(?:\d+\s+)?missed(?:\s+(?:video|voice|audio))?\s+calls?$""", RegexOption.IGNORE_CASE)
    val cleanTitle = title.trim()
    val cleanBody = body.trim()
    val titleGeneric = cleanTitle.isEmpty() || genericMissedRegex.matches(cleanTitle)
    val bodyGeneric = cleanBody.isEmpty() || genericMissedRegex.matches(cleanBody)
    return titleGeneric && bodyGeneric
  }

  private fun containsEmergencyHint(title: String, body: String): Boolean {
    val combined = "$title $body".lowercase()
    return combined.contains("emergency alert") ||
      combined.contains("amber alert") ||
      combined.contains("extreme threat") ||
      combined.contains("earthquake") ||
      combined.contains("evacuate immediately")
  }
}

package expo.modules.hapticnotifications

import android.app.Notification
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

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
      // Never process our own app's notifications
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

    // Group summary notifications typically have empty text; skip empty summaries to prevent double processing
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

    // When monitoredPackages is empty (default automatic mode), observe all meaningful notifications.
    // When the user explicitly selects specific apps in Settings, enforce that allowlist while keeping emergency pass-through.
    val isPackageAllowed =
      config.monitoredPackages.isEmpty() ||
        config.monitoredPackages.contains(pkg) ||
        (config.emergencyPassThrough && isCellBroadcastOrEmergency)

    if (!isPackageAllowed) {
      return
    }

    val fingerprint = "${sbn.key}|${title.lowercase()}|${effectiveBody.lowercase()}"
    if (NotificationBridgeHub.isDuplicateAndRecord(fingerprint, System.currentTimeMillis())) {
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
      "postTime" to sbn.postTime,
      "receivedAtMs" to System.currentTimeMillis(),
      "handledInBackground" to false
    )

    val dispatchedToJs = NotificationBridgeHub.emitPostedIfListening(payload)
    if (!dispatchedToJs) {
      val bgResult = NotificationBridgeHub.playBackgroundFallback(
        context = applicationContext,
        config = config,
        isEmergency = isCellBroadcastOrEmergency,
        category = category,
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

    // Cancel lingering call/alarm vibration immediately when answered or dismissed
    if (!dispatched && (category == Notification.CATEGORY_CALL || category == Notification.CATEGORY_ALARM)) {
      NotificationBridgeHub.cancelVibrator(applicationContext)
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

  private fun containsEmergencyHint(title: String, body: String): Boolean {
    val combined = "$title $body".lowercase()
    return combined.contains("emergency alert") ||
      combined.contains("amber alert") ||
      combined.contains("extreme threat") ||
      combined.contains("earthquake") ||
      combined.contains("evacuate immediately")
  }
}

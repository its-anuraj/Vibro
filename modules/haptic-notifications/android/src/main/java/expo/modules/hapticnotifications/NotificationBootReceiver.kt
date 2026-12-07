package expo.modules.hapticnotifications

import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import android.service.notification.NotificationListenerService

/**
 * Re-binds NotificationListenerService after device restarts or app updates when
 * the user has granted Notification Access permission.
 */
class NotificationBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    val action = intent?.action ?: return
    if (
      action != Intent.ACTION_BOOT_COMPLETED &&
      action != Intent.ACTION_MY_PACKAGE_REPLACED
    ) {
      return
    }

    val enabledListeners =
      Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners") ?: ""
    val component = ComponentName(context, HapticNotificationListenerService::class.java)

    val isEnabled =
      enabledListeners.contains(component.flattenToString()) ||
        enabledListeners.contains(component.shortClassName)

    if (isEnabled && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      try {
        NotificationListenerService.requestRebind(component)
      } catch (_: Exception) {
        // Android will bind the service automatically when ready
      }
    }
  }
}

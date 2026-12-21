package expo.modules.hisabsms

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Telephony
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/**
 * Registered in the manifest by plugins/with-android-sms.js (sms build only), so it runs even when the
 * app is closed. Bank SMS are queued for the inbox and announced with a notification.
 */
class SmsReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
    val parts = Telephony.Sms.Intents.getMessagesFromIntent(intent) ?: return
    // A long SMS arrives in parts; join them per sender.
    val bySender = parts.filterNotNull().groupBy { it.displayOriginatingAddress ?: "" }
    var queued = 0
    for ((sender, messages) in bySender) {
      val body = messages.joinToString("") { it.displayMessageBody ?: "" }.trim()
      if (body.isEmpty() || !SmsFilter.isMoneyMessage(body)) continue
      SmsQueue.add(context, body, sender, messages.first().timestampMillis)
      queued++
    }
    Log.i("HisabSms", "SMS received: ${bySender.size} message(s), $queued queued")
    if (queued == 0) return
    SmsQueue.onQueued?.invoke()
    notify(context, queued)
  }

  private fun notify(context: Context, count: Int) {
    try {
      val manager = NotificationManagerCompat.from(context)
      if (!manager.areNotificationsEnabled()) return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        manager.createNotificationChannel(
          NotificationChannel(CHANNEL_ID, "Bank SMS", NotificationManager.IMPORTANCE_DEFAULT)
        )
      }
      val open = Intent(Intent.ACTION_VIEW, Uri.parse("hisab://inbox"))
        .setPackage(context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      val pending = PendingIntent.getActivity(
        context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
      val icon = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
        .takeIf { it != 0 } ?: context.applicationInfo.icon
      val notification = NotificationCompat.Builder(context, CHANNEL_ID)
        .setSmallIcon(icon)
        .setContentTitle(if (count == 1) "New bank SMS" else "$count new bank SMS")
        .setContentText("Tap to record it in Hisab")
        .setContentIntent(pending)
        .setAutoCancel(true)
        .build()
      manager.notify(NOTIFICATION_ID, notification)
    } catch (_: SecurityException) {
      // Notification permission was revoked; the message is still queued.
    }
  }

  companion object {
    const val CHANNEL_ID = "bank-sms"
    private const val NOTIFICATION_ID = 7201
  }
}

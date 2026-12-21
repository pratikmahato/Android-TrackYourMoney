package expo.modules.hisabsms

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.provider.Telephony
import android.util.Log
import androidx.core.content.ContextCompat
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val SHARED_TEXT_EVENT = "onSharedText"
private const val SMS_QUEUED_EVENT = "onSmsQueued"
private const val TAG = "HisabSms"

class HisabSmsModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  /** Text shared to the app that JavaScript hasn't picked up yet. */
  private var pendingSharedText: String? = null

  override fun definition() = ModuleDefinition {
    Name("HisabSms")

    Events(SHARED_TEXT_EVENT, SMS_QUEUED_EVENT)

    OnCreate {
      SmsQueue.onQueued = { sendEvent(SMS_QUEUED_EVENT, emptyMap<String, Any>()) }
      appContext.currentActivity?.intent?.let { takeSharedText(it, emit = false) }
    }

    OnDestroy {
      SmsQueue.onQueued = null
    }

    // The app was already open (or in the background) when something was shared to it.
    OnNewIntent { intent -> takeSharedText(intent, emit = true) }

    // Covers a cold start where the activity wasn't ready when the module was created.
    OnActivityEntersForeground {
      appContext.currentActivity?.intent?.let { takeSharedText(it, emit = true) }
    }

    /** True in the sms build, whose manifest declares the SMS permissions. */
    Function("isAutoReadAvailable") { declaresPermission(Manifest.permission.RECEIVE_SMS) }

    Function("hasSmsPermission") {
      listOf(Manifest.permission.RECEIVE_SMS, Manifest.permission.READ_SMS).all {
        ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED
      }
    }

    AsyncFunction("requestSmsPermission") { promise: Promise ->
      Permissions.askForPermissionsWithPermissionsManager(
        appContext.permissions, promise, Manifest.permission.RECEIVE_SMS, Manifest.permission.READ_SMS
      )
    }

    Function("consumeSharedText") {
      val text = pendingSharedText
      pendingSharedText = null
      text
    }

    Function("drainQueue") { SmsQueue.drain(context) }

    /** Bank SMS already on the phone, newest first, received at or after `sinceMs`. */
    AsyncFunction("readInbox") { sinceMs: Double ->
      val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS) ==
        PackageManager.PERMISSION_GRANTED
      if (!granted) return@AsyncFunction emptyList<Map<String, Any>>()
      val found = mutableListOf<Map<String, Any>>()
      context.contentResolver.query(
        Telephony.Sms.Inbox.CONTENT_URI,
        arrayOf(Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE),
        "${Telephony.Sms.DATE} >= ?",
        arrayOf(sinceMs.toLong().toString()),
        "${Telephony.Sms.DATE} DESC"
      )?.use { cursor ->
        while (cursor.moveToNext() && found.size < 1000) {
          val body = cursor.getString(1) ?: continue
          if (!SmsFilter.isMoneyMessage(body)) continue
          found.add(
            mapOf("sender" to (cursor.getString(0) ?: ""), "body" to body, "receivedAt" to cursor.getLong(2).toDouble())
          )
        }
      }
      found
    }
  }

  private fun takeSharedText(intent: Intent, emit: Boolean) {
    if (intent.action != Intent.ACTION_SEND || intent.type?.startsWith("text/") != true) return
    Log.i(TAG, "Shared text received (emit=$emit)")
    val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim()
    // Clear the intent so the same share isn't read again when the app returns to the foreground.
    intent.action = null
    intent.removeExtra(Intent.EXTRA_TEXT)
    if (text.isNullOrEmpty()) return
    pendingSharedText = text
    if (emit) sendEvent(SHARED_TEXT_EVENT, mapOf("text" to text))
  }

  private fun declaresPermission(permission: String): Boolean = try {
    @Suppress("DEPRECATION")
    val info = context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS)
    info.requestedPermissions?.contains(permission) == true
  } catch (_: PackageManager.NameNotFoundException) {
    false
  }
}

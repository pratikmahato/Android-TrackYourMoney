package expo.modules.hisabsms

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * SMS received while the app's JavaScript isn't running wait here (SharedPreferences) until the app
 * opens and moves them into its SQLite inbox.
 */
object SmsQueue {
  private const val PREFS = "hisab_sms_queue"
  private const val KEY = "pending"
  private const val MAX_ITEMS = 500

  /** Set while the app is running, so a new message reaches the inbox straight away. */
  @Volatile var onQueued: (() -> Unit)? = null

  @Synchronized
  fun add(context: Context, body: String, sender: String, receivedAt: Long) {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val items = JSONArray(prefs.getString(KEY, "[]"))
    items.put(JSONObject().put("body", body).put("sender", sender).put("receivedAt", receivedAt))
    val kept = JSONArray()
    for (i in maxOf(0, items.length() - MAX_ITEMS) until items.length()) kept.put(items.get(i))
    prefs.edit().putString(KEY, kept.toString()).apply()
  }

  @Synchronized
  fun drain(context: Context): List<Map<String, Any>> {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val items = JSONArray(prefs.getString(KEY, "[]"))
    prefs.edit().remove(KEY).commit()
    return (0 until items.length()).map { i ->
      val item = items.getJSONObject(i)
      mapOf(
        "body" to item.getString("body"),
        "sender" to item.optString("sender", ""),
        "receivedAt" to item.optLong("receivedAt", System.currentTimeMillis()).toDouble()
      )
    }
  }
}

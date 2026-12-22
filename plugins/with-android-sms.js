const { AndroidConfig, withAndroidManifest, withMainActivity } = require('expo/config-plugins');

// Android only. Every build: Hisab appears in the share sheet for text, so a bank SMS can be shared into
// the inbox. With { autoRead: true } (the "sms" build): the SMS permissions and a receiver that queues
// incoming bank SMS even when the app is closed. The Kotlin side is modules/hisab-sms.

const SEND_ACTION = 'android.intent.action.SEND';
const SMS_RECEIVED = 'android.provider.Telephony.SMS_RECEIVED';
const RECEIVER = 'expo.modules.hisabsms.SmsReceiver';
const SMS_PERMISSIONS = ['android.permission.RECEIVE_SMS', 'android.permission.READ_SMS'];

function addShareTarget(activity) {
  const filters = (activity['intent-filter'] ??= []);
  const present = filters.some((f) => f.action?.some((a) => a.$['android:name'] === SEND_ACTION));
  if (present) return;
  filters.push({
    action: [{ $: { 'android:name': SEND_ACTION } }],
    category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
    data: [{ $: { 'android:mimeType': 'text/plain' } }],
  });
}

function addSmsReceiver(application) {
  const receivers = (application.receiver ??= []);
  if (receivers.some((r) => r.$['android:name'] === RECEIVER)) return;
  receivers.push({
    $: {
      'android:name': RECEIVER,
      'android:exported': 'true',
      // Only the system, which holds BROADCAST_SMS, can deliver to this receiver.
      'android:permission': 'android.permission.BROADCAST_SMS',
    },
    'intent-filter': [{ action: [{ $: { 'android:name': SMS_RECEIVED } }] }],
  });
}

// React Native leaves getIntent() on the intent that first started the activity, and Expo drops a new
// intent that arrives while the app is still loading (e.g. the screen is restored after its process was
// killed). Keeping the latest intent lets a share or an hisab:// link be read once the app is ready:
// Linking.getInitialURL() and the HisabSms module both look at getIntent().
const INTENT_MARKER = '// Hisab: keep the latest intent';
const KEEP_INTENT = `  ${INTENT_MARKER}
  override fun onNewIntent(intent: Intent) {
    setIntent(intent)
    super.onNewIntent(intent)
  }

`;

function keepLatestIntent(contents) {
  if (contents.includes(INTENT_MARKER)) return contents;
  if (!contents.includes('import android.content.Intent')) {
    contents = contents.replace('import android.os.Bundle', 'import android.content.Intent\nimport android.os.Bundle');
  }
  // Insert before getMainComponentName and its doc comment.
  const anchor = /\n( {2}\/\*\*(?:(?!\*\/)[\s\S])*\*\/\n)? {2}override fun getMainComponentName\(\)/;
  const match = contents.match(anchor);
  if (!match) throw new Error('with-android-sms: MainActivity.kt no longer contains getMainComponentName()');
  return contents.replace(anchor, (found) => `\n${KEEP_INTENT}${found.slice(1)}`);
}

module.exports = function withAndroidSms(config, { autoRead = false } = {}) {
  config = withMainActivity(config, (config) => {
    if (config.modResults.language !== 'kt') {
      throw new Error('with-android-sms: expected a Kotlin MainActivity');
    }
    config.modResults.contents = keepLatestIntent(config.modResults.contents);
    return config;
  });
  return withAndroidManifest(config, (config) => {
    const manifest = config.modResults;
    addShareTarget(AndroidConfig.Manifest.getMainActivityOrThrow(manifest));
    if (autoRead) {
      AndroidConfig.Permissions.ensurePermissions(manifest, SMS_PERMISSIONS);
      addSmsReceiver(AndroidConfig.Manifest.getMainApplicationOrThrow(manifest));
    }
    return config;
  });
};

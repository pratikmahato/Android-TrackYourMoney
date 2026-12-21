const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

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

module.exports = function withAndroidSms(config, { autoRead = false } = {}) {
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

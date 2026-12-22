import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * app.json holds the shared config; this adds what differs between the two Android builds.
 *
 *   APP_VARIANT=standard (default)  No SMS permissions. Bank SMS come in by sharing them to Hisab or
 *                                   through an automation app. Fit for the Play Store.
 *   APP_VARIANT=sms                 Also reads incoming bank SMS by itself. For installing the APK directly.
 *
 * Both builds share a package id and signing key, so one can be installed over the other and keep its data.
 */
const variant = process.env.APP_VARIANT === 'sms' ? 'sms' : 'standard';
const SMS_PERMISSIONS = ['android.permission.RECEIVE_SMS', 'android.permission.READ_SMS'];

export default ({ config }: ConfigContext): ExpoConfig => {
  const android = config.android ?? {};
  return {
    ...config,
    name: config.name ?? 'Hisab',
    slug: config.slug ?? 'hisab',
    android: {
      ...android,
      // Make sure no library slips SMS permissions into the standard build.
      blockedPermissions: [...(android.blockedPermissions ?? []), ...(variant === 'sms' ? [] : SMS_PERMISSIONS)],
    },
    plugins: [
      ...(config.plugins ?? []),
      ['./plugins/with-android-sms', { autoRead: variant === 'sms' }],
      './plugins/with-release-signing',
    ],
    extra: { ...config.extra, appVariant: variant },
  };
};

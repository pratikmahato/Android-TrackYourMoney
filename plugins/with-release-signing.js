const { withAppBuildGradle } = require('expo/config-plugins');

// Signs Android release builds with the key named by these environment variables (set by the GitHub
// workflow from repository secrets, or by scripts/build-apk.sh). Without them, release builds fall back
// to the debug key, which installs fine but can't be updated by a build signed with another key.
//   HISAB_KEYSTORE_PATH, HISAB_KEYSTORE_PASSWORD, HISAB_KEY_ALIAS, HISAB_KEY_PASSWORD

const MARKER = '// Hisab: release signing';
const RELEASE_CONFIG = `        ${MARKER}
        release {
            if (System.getenv('HISAB_KEYSTORE_PATH')) {
                storeFile file(System.getenv('HISAB_KEYSTORE_PATH'))
                storePassword System.getenv('HISAB_KEYSTORE_PASSWORD')
                keyAlias System.getenv('HISAB_KEY_ALIAS')
                keyPassword System.getenv('HISAB_KEY_PASSWORD')
            }
        }
`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (config) => {
    let contents = config.modResults.contents;
    if (contents.includes(MARKER)) return config;

    const signingConfigs = 'signingConfigs {\n';
    if (!contents.includes(signingConfigs)) {
      throw new Error('with-release-signing: app/build.gradle has no signingConfigs block');
    }
    contents = contents.replace(signingConfigs, signingConfigs + RELEASE_CONFIG);

    // The release build type is the second "signingConfig signingConfigs.debug" (after debug's own).
    const releaseType = /(release \{[^}]*?)signingConfig signingConfigs\.debug/;
    if (!releaseType.test(contents)) {
      throw new Error('with-release-signing: release build type no longer signs with signingConfigs.debug');
    }
    contents = contents.replace(
      releaseType,
      "$1signingConfig System.getenv('HISAB_KEYSTORE_PATH') ? signingConfigs.release : signingConfigs.debug"
    );
    config.modResults.contents = contents;
    return config;
  });
};

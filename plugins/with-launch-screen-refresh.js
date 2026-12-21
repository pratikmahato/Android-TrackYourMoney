const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { withAppDelegate } = require('expo/config-plugins');

// iOS caches a snapshot of the launch screen and keeps showing it after the app is
// updated, so a new splash image doesn't appear. On the first launch after the image
// changes, delete that cache (Library/SplashBoard) so iOS redraws it from the new build.
// The key is a hash of the splash image, so this runs once per image change.

const SPLASH_IMAGE = 'assets/images/splash-icon.png';
const ANCHOR = '    return super.application(application, didFinishLaunchingWithOptions: launchOptions)';
const MARKER = '// Hisab: refresh cached launch screen';

module.exports = function withLaunchScreenRefresh(config) {
  return withAppDelegate(config, (config) => {
    const image = fs.readFileSync(path.join(config.modRequest.projectRoot, SPLASH_IMAGE));
    const version = crypto.createHash('sha1').update(image).digest('hex').slice(0, 12);
    const snippet = `    ${MARKER}
    let launchScreenKey = "hisab.launchScreenVersion"
    if UserDefaults.standard.string(forKey: launchScreenKey) != "${version}" {
      if let library = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first {
        try? FileManager.default.removeItem(at: library.appendingPathComponent("SplashBoard"))
      }
      UserDefaults.standard.set("${version}", forKey: launchScreenKey)
    }
`;

    let contents = config.modResults.contents;
    if (contents.includes(MARKER)) return config;
    if (!contents.includes(ANCHOR)) {
      throw new Error(`with-launch-screen-refresh: AppDelegate.swift no longer contains:\n${ANCHOR}`);
    }
    config.modResults.contents = contents.replace(ANCHOR, snippet + ANCHOR);
    return config;
  });
};

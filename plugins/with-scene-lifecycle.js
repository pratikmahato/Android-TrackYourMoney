const { withAppDelegate, withInfoPlist } = require('expo/config-plugins');

// iOS 27 stops apps at launch unless they adopt the scene life cycle, and the
// SDK 57 template doesn't yet. Expo ships ExpoAppSceneDelegate for this: register
// it in Info.plist and let it create the window instead of the app delegate.

const START_IN_APP_DELEGATE = `#if os(iOS) || os(tvOS)
    window = UIWindow(frame: UIScreen.main.bounds)
    factory.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: launchOptions)
#endif
`;

function replaceOnce(contents, search, replacement) {
  if (contents.includes(replacement)) return contents;
  if (!contents.includes(search)) {
    throw new Error(`with-scene-lifecycle: AppDelegate.swift no longer contains:\n${search}`);
  }
  return contents.replace(search, replacement);
}

module.exports = function withSceneLifecycle(config) {
  config = withInfoPlist(config, (config) => {
    config.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: 'Default Configuration',
            UISceneDelegateClassName: 'EXExpoAppSceneDelegate',
          },
        ],
      },
    };
    return config;
  });

  return withAppDelegate(config, (config) => {
    let contents = config.modResults.contents;
    contents = replaceOnce(
      contents,
      'class AppDelegate: ExpoAppDelegate {',
      'class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {'
    );
    contents = replaceOnce(
      contents,
      START_IN_APP_DELEGATE,
      '    // The window is created and React Native started by ExpoAppSceneDelegate.\n'
    );
    config.modResults.contents = contents;
    return config;
  });
};

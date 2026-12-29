import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.numerologistai.app",
  appName: "Numerologist AI",
  webDir: "out",
  backgroundColor: "#0C1411",
  loggingBehavior: "debug", // nothing is logged in release builds
  // APP_DEBUG=1 is only for test builds on your own phone. Never publish one.
  android: { allowMixedContent: false, webContentsDebuggingEnabled: process.env.APP_DEBUG === "1" },
  plugins: {
    SplashScreen: { launchAutoHide: false, launchFadeOutDuration: 250 },
    SystemBars: { insetsHandling: "css", initialViewportFitValueHint: "cover" },
    SocialLogin: { providers: { google: true, facebook: false, apple: false, twitter: false } },
    // Over-the-air updates through Capgo. They apply on the next launch and roll
    // back on their own if a build fails to start.
    CapacitorUpdater: { autoUpdate: true, resetWhenUpdate: true, shakeMenu: false },
  },
};
export default config;

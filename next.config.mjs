import fs from "node:fs";

/** Static export: Capacitor bundles `out/` into the native apps. */
export default {
  reactStrictMode: true,
  output: "export",
  images: { unoptimized: true },
  trailingSlash: true,
  devIndicators: false,
  // Phone notifications need Firebase's file inside the Android app. Without it they stay hidden.
  env: { NEXT_PUBLIC_PUSH: fs.existsSync("android/app/google-services.json") ? "1" : "" },
};

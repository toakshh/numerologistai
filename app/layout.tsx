import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/anek-latin/standard.css";
// One type family, drawn for every script. Browsers only fetch the scripts in use.
import "@fontsource-variable/anek-devanagari/wght.css";
import "@fontsource-variable/anek-bangla/wght.css";
import "@fontsource-variable/anek-gujarati/wght.css";
import "@fontsource-variable/anek-kannada/wght.css";
import "@fontsource-variable/anek-tamil/wght.css";
import "@fontsource-variable/anek-telugu/wght.css";
import { catchGoogle } from "@/lib/google-window";
import "./globals.css";
import "./screens.css";

export const metadata: Metadata = {
  title: "Numerologist AI",
  description: "Your numbers, worked out exactly, and someone to talk them through with.",
  icons: { icon: "/icon.svg" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: [{ media: "(prefers-color-scheme: light)", color: "#F1F5F2" }, { media: "(prefers-color-scheme: dark)", color: "#0C1411" }] };

/** Sets the appearance before the first paint, so nothing flashes. */
const theme = `(function(){try{var t=localStorage.getItem("nai.theme")}catch(e){}document.documentElement.dataset.theme=t==="light"||t==="dark"?t:matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"})()`;

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: theme }} /><script dangerouslySetInnerHTML={{ __html: catchGoogle }} /></head><body>{children}</body></html>;
}

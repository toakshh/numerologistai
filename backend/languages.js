// Languages the app and Anka speak. To add one: add a row here, add its font in
// app/layout.tsx if the script is new, and run `npm run translate`.

export const LANGUAGES = {
  en: { name: "English", own: "English", ai: "English", locale: "en-GB" },
  hi: { name: "Hindi", own: "हिन्दी", ai: "Hindi, in Devanagari script", locale: "hi-IN" },
  "hi-Latn": { name: "Hinglish", own: "Hinglish", ai: "Hinglish: everyday Hindi written in English letters, mixed with the English words people really use", locale: "en-IN" },
  bn: { name: "Bengali", own: "বাংলা", ai: "Bengali, in Bengali script", locale: "bn-IN" },
  gu: { name: "Gujarati", own: "ગુજરાતી", ai: "Gujarati, in Gujarati script", locale: "gu-IN" },
  kn: { name: "Kannada", own: "ಕನ್ನಡ", ai: "Kannada, in Kannada script", locale: "kn-IN" },
  mai: { name: "Maithili", own: "मैथिली", ai: "Maithili (not Hindi), in Devanagari script", locale: "hi-IN" },
  mr: { name: "Marathi", own: "मराठी", ai: "Marathi, in Devanagari script", locale: "mr-IN" },
  ta: { name: "Tamil", own: "தமிழ்", ai: "Tamil, in Tamil script", locale: "ta-IN" },
  te: { name: "Telugu", own: "తెలుగు", ai: "Telugu, in Telugu script", locale: "te-IN" },
  es: { name: "Spanish", own: "Español", ai: "Spanish", locale: "es" },
  fr: { name: "French", own: "Français", ai: "French", locale: "fr" },
};
export const langOf = (code) => (Object.hasOwn(LANGUAGES, code) ? code : "en");

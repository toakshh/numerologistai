// Shown in the app and at /privacy, /terms and /delete-account for store listings.
// Have a lawyer review these before release.

export const CONTACT = "support@numerologistai.app";
export type LegalPage = "privacy" | "terms" | "delete-account";

export const LEGAL: Record<LegalPage, { title: string; updated: string; sections: { h: string; p: string[] }[] }> = {
  privacy: {
    title: "Privacy Policy", updated: "December 2026",
    sections: [
      { h: "In short", p: ["Your name, birth date and conversations are used to give you readings, and for nothing else. We don't show ads, we don't sell data, and we don't track you across other apps. You can see, correct and export your data from the You tab, and ask us to erase it."] },
      { h: "What we collect", p: ["What you type: names, birth dates, and any details you choose to add about yourself or the people you ask about. Your messages, Anka's replies, and the short notes Anka keeps so she can remember you.", "If you sign in with Google: your email address and the ID Google uses for you. We don't receive your Google password or contacts. If you use email instead: your address and a scrambled (hashed) form of your password, which we can't read.", "An identifier your phone gives to this app, and the phone's model. On Android it stays the same if you reinstall. We store it scrambled, and use it to apply daily limits fairly, to stop abuse, and to see when several accounts come from one phone. We never use it for ads or to follow you in other apps.", "Your time zone, basic counts such as how many messages were sent today, and a log of actions such as signing in or opening a reading. The log says what kind of action it was, never what you wrote.", "Your network address, when you sign in or make an account change, and when a request looks like an attack. We use it only to protect accounts and the service, and delete it after 30 days."] },
      { h: "How your numbers are worked out", p: ["The numbers are calculated on your phone and on our server with fixed arithmetic. No AI is involved in the calculation."] },
      { h: "Who processes your messages", p: ["To write a reply, we send your message, recent conversation, chart, notes and the profile details you added to a company that runs the AI model for us. At the moment that is OpenAI. When OpenAI can't answer, the same information goes to Google instead (its Gemini model, on Google Cloud). If we change or add a provider, we'll update this page. Providers may keep data for a limited time to detect abuse, as their own policies describe.", "Our database provider stores your data for us. Names, birth dates, notes, messages and readings are encrypted before they are stored."] },
      { h: "Who can read your conversations", p: ["Conversations are encrypted in our database. A small number of authorised administrators can open one when they need to, for example to look into a report, keep people safe or improve the quality of replies. Each time is recorded.", "If you tell us a reply felt right or off, or report it, that reply, the question before it and your note are shown to our team.", "We record that a safety response was triggered, without the words that triggered it."] },
      { h: "Reused results", p: ["If two people enter exactly the same details and ask for the same reading, we may show the second person the reading already written instead of writing it again. We compare a scrambled fingerprint that can't be turned back into your details. This never happens once Anka has private notes about you."] },
      { h: "Palm photos", p: ["Palm reading is optional, and only for your own hands. Your fingertips are blurred on your phone before a photo is sent. Our server blurs them again and smooths out the fine ridges of the skin, so that no fingerprint or palm print can be taken from the picture. The original is then discarded and never saved.", "We keep the processed photos, encrypted, with the details your camera wrote into them. That can include the date and time, the phone or camera model and its settings, and, if your camera records it, the place where the photo was taken. We also keep the type of phone you used and a short list of the lines that were seen.", "The processed photos are sent to OpenAI, without those details, to note which lines are visible. The provider may hold them for a short time to detect abuse, as its own policy describes.", "We don't use the photos to identify you. You can see exactly what we keep at the end of your palm reading, and erase the photos and their details there at any time."] },
      { h: "Notifications", p: ["Notifications on your phone are off until you turn them on. When you do, Google gives your phone an address for this app (on iPhone, through Apple as well). We store it encrypted and use it only to send you notifications. Turn them off in the You tab, sign out or close your account, and we forget it.", "The words of a notification can include your first name and a line about your day. They pass through Google, and on iPhone Apple, to reach your phone. We also note whether each one was seen."] },
      { h: "Memory", p: ["Anka's notes are listed under \"What Anka remembers\". You can correct or remove any of them, or turn memory off, which erases them."] },
      { h: "Clearing and deleting", p: ["Clearing a chat or removing a person takes it out of your app straight away, and Anka can no longer use it. We keep an encrypted copy, marked as deleted. Notes and written readings you remove are erased.", "If you delete your account, it is closed straight away: you're signed out everywhere, nobody can sign in to it, and we stop using the data. We keep an encrypted copy.", "You can ask us at any time to erase everything for good. Write to us and we will."] },
      { h: "When the law requires it", p: ["We may have to give authorities data we hold when a valid legal order requires it. We share only what the order covers."] },
      { h: "Your rights", p: ["You can export your data, correct it, remove single notes, readings and people, or close your account in the app at any time. To have everything erased, write to us from the email on your account."] },
      { h: "People you add", p: ["Please add another person only if they would be comfortable with it. If you add a child, you confirm you are their parent or guardian. Readings for anyone under 18 are limited to their nature, studies and hobbies."] },
      { h: "Age", p: ["The app is for adults. We don't knowingly let anyone under 18 create a profile for themselves."] },
      { h: "Contact", p: [`Questions, requests or complaints: ${CONTACT}`] },
    ],
  },
  terms: {
    title: "Terms", updated: "December 2026",
    sections: [
      { h: "What this is", p: ["Numerologist AI offers numerology readings for reflection and entertainment. Numerology is a tradition of interpretation. It isn't a science, and no reading can tell you what will happen. The same goes for palm reading. Where a palm and a birth date are marked as matching, it means two traditions agree, and nothing more."] },
      { h: "Anka is an AI", p: ["Anka is a character voiced by artificial intelligence. She can be wrong, and she can misunderstand you. Please don't rely on what she says for decisions about health, money, law, safety or relationships. Speak with a qualified person."] },
      { h: "If you're in danger", p: ["Anka is not a crisis service. If you or someone near you may be hurt, call your local emergency number."] },
      { h: "Your part", p: ["You're 18 or older. You'll add only details you have the right to share. You won't use the app to harass anyone, to look for gambling numbers, to learn the sex of an unborn child, or to try to break or copy the service."] },
      { h: "Limits", p: ["There is a daily limit on messages, readings and palm photos. We may pause the service, or an account that breaks these terms."] },
      { h: "Your content", p: ["What you write stays yours. You allow us to process it only to provide the service."] },
      { h: "Liability", p: ["The service is provided as it is. To the extent the law allows, we aren't responsible for decisions made on the basis of a reading. Nothing here limits rights you have by law."] },
      { h: "Contact", p: [CONTACT] },
    ],
  },
  "delete-account": {
    title: "Delete your account", updated: "December 2026",
    sections: [
      { h: "In the app", p: ["Open Numerologist AI, go to the You tab, and choose Delete my account at the bottom. Your account closes immediately."] },
      { h: "Without the app", p: [`Write to ${CONTACT} from the email address on your account with the subject "Delete my account". We'll close it, erase the data and confirm once it's done.`] },
      { h: "What happens to your data", p: ["When you delete your account in the app, it is closed: you're signed out everywhere, the account can't be opened again, and we stop using its data. An encrypted copy is kept.", `To have the data erased completely, write to ${CONTACT} from the email address on your account and ask for it. That removes your profile, the people you added, all conversations, Anka's notes, written readings, reports and sign-in records.`] },
    ],
  },
};

# Numerologist AI

A private numerology consultation on your phone. You give a name and a birth date, the app works out the numbers, and you talk them through with Anka, an AI guide who knows your chart and remembers what you tell her.

- `app/`, `components/`, `lib/`: the app (Next.js, exported as static files and wrapped by Capacitor)
- `android/`: the Android project
- `backend/`: the server (Express), the admin console, and `backend/engine/`, which does every calculation. The app imports the same engine, so both always agree.
- `backend/locales/`: translations, used by the app and the server
- `DESIGN.md`, `PRODUCT.md`: the design rules and the product facts

## Run it on your computer

Needs Node 22 or later.

```bash
npm install
cd backend && npm install && cp .env.example .env   # then add one AI key
npm start                                           # http://localhost:8787
```

In a second terminal, from the project folder:

```bash
npm run dev                                         # http://localhost:3000
```

Without a database, the server keeps everything in `backend/.data/` for development. Without email set up, codes are printed in the server's terminal.

Make yourself an admin, then open http://localhost:8787/admin:

```bash
cd backend && npm run admin:create
```

It asks for an email and a password, and shows a QR code for your authenticator app. Admin sign-in always needs both.

To talk to Anka in the terminal: `cd backend && npm run talk`.

## Put the server online

Any Node host works (Render, Railway, Fly, a VM). Root folder `backend`, build `npm ci`, start `npm start`. Set these there:

| Variable | What it is |
| --- | --- |
| `NODE_ENV` | `production` |
| `MONGODB_URI` | Your MongoDB address. Required. |
| `DATA_KEY` | Encrypts names, birth dates, notes and messages. Required. Make one with `openssl rand -base64 32`. |
| `OPENAI_API_KEY` | Or a key for any other provider in `backend/.env.example`. You can also add keys in the admin console. |
| `ALLOWED_ORIGINS` | Your website's address, if you host the web version. The mobile app needs nothing here. |
| `GOOGLE_CLIENT_IDS` | For Google sign-in. See below. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | For email codes. See below. |
| `FIREBASE_SERVICE_ACCOUNT` | For notifications on phones. See below. |
| `SELF_URL` | This server's own public address. Pictures in notifications are loaded from it, and it keeps free hosts awake so scheduled ones go out on time. |
| `TRUST_PROXY` | Leave it out. The server works out visitors' real addresses on Render, Railway, Fly and behind Cloudflare. To check, sign in and look at the address beside your name under Activity in the console. |

**On Render:** open the service, Environment, Add variable, Import from .env, and choose `backend/.env`. Then add `firebase-key.json` under Secret Files. `NODE_ENV` and `SELF_URL` are worked out for you. In MongoDB Atlas, Network Access must allow the server's addresses.

**Keep `DATA_KEY` somewhere safe and separate from the database.** If it is lost, nobody can read the stored data again, including you.

Then see what works and what is missing, at any time. It never shows a secret:

```bash
cd backend && npm run setup:check                  # tries every service
npm run setup:check -- you@example.com             # and sends you a real test email
```

Create the production admin by running `npm run admin:create` in `backend` with the same `MONGODB_URI` and `DATA_KEY`.

The server limits requests, spots common attacks and blocks repeat offenders. It cannot absorb a flood big enough to fill the host's connection. Put Cloudflare (the free plan is enough to start) in front of it for that, and set `ADMIN_IPS` if you always work from the same address.

## Google sign-in

In [Google Cloud](https://console.cloud.google.com/), under APIs and services, set up the consent screen, then create these OAuth client IDs in one project:

1. **Web application.** Under "Authorised redirect URIs" add `http://localhost:3000/` and your website's address, each with the final slash. Put this ID first in `GOOGLE_CLIENT_IDS`.
2. **Android**, with package `com.numerologistai.app`, once for each signing certificate you use:
   - your debug key: `cd android && ./gradlew signingReport`
   - your upload key: same command, once signing is set up
   - Play's key: Play Console, Test and release, App integrity. **People who install from Play use this one.** Leaving it out is the usual reason sign-in works for you and fails for them.

Android IDs are not copied anywhere; Google matches them by certificate. Until `GOOGLE_CLIENT_IDS` is set, the app shows email sign-in instead.

## Email codes

Any email service with SMTP works. For [Brevo](https://app.brevo.com/settings/keys/smtp), use host `smtp-relay.brevo.com`, port `2525` (`587` is blocked on Render's free plan), the "Login" shown on that page (not the email you sign in to Brevo with), and an SMTP key (not an API key). `MAIL_FROM` must be a sender or domain you have verified there. Without these, the server turns off email sign-up and password resets in production.

## Notifications

Admin console, Notifications tab. Write one, choose who gets it (everyone, a group, or people you pick) and when (now, once, daily, weekly or monthly), and add a picture if you like.

- `{name}`, `{today}`, `{month}` and `{year}` fill in each person's own name and numbers, so a daily note is not the same for everybody. These come from the calculator, not the AI, and cost nothing.
- "Each person's own clock" means 8 in the morning wherever they are.
- Messages are translated once per language when you save, not once per person.
- People are handled 200 at a time with a rest in between, at 3,000 a minute unless you change it in Settings. If the server restarts, it carries on where it stopped and nobody gets the same one twice.
- If the server was asleep or off, a repeating note up to 4 hours late still goes out, and a one-time one up to 24 hours. Later than that it is skipped and shown as missed.

Everyone sees notifications under the bell in the app. To reach phones when the app is closed, set up Firebase, which is free for this:

1. In the [Firebase console](https://console.firebase.google.com/), add a project and choose your existing Google Cloud project.
2. Add an Android app with package `com.numerologistai.app`. Put the `google-services.json` it gives you in `android/app/`, then build the app again.
3. Project settings, Service accounts, Generate new private key. Save the file as `backend/firebase-key.json` and set `FIREBASE_SERVICE_ACCOUNT=firebase-key.json`. On Render, add the file under Environment, Secret Files, with the same name. On other hosts, paste its whole contents as the value instead. This file is a secret.
4. `npm run setup:check` in `backend` says whether Firebase accepts it.

People turn phone notifications on themselves, and off again in the You tab. On iPhone this also needs an Apple push key added in Firebase, once there is an iOS project.

## AI models

Admin console, AI tab. Choose a provider and pick a model from its list, or type any model name. You can set different models for chat, readings and notes, plus a backup that takes over when the first one fails. "Try it" sends one test message before you switch.

Paste a key and press Save: it is tried straight away with a one-word question, and the panel says what is wrong if it doesn't work. Good models are already suggested for OpenAI, Claude, Gemini, DeepSeek, GLM and NVIDIA (`backend/brain/starters.js`), and a newer version of the same model is suggested when the provider lists one. "Use it for everything" switches in one press. If the jobs had no working key at all, they switch by themselves. Nothing that already works is changed unless you ask.

Google serves Gemini in two places, and a key works in only one of them: AI Studio, or Google Cloud (Vertex AI). Both kinds work here. The panel finds out which one it has when the key is saved.

Keys saved here are encrypted with `DATA_KEY` before they reach the database, are never sent back to the browser, and never follow a changed address. Whoever holds both the database and `DATA_KEY` can read them, so keep those two apart, and set a spending limit with each provider.

Built in: OpenAI, Anthropic, Gemini, DeepSeek, GLM, NVIDIA, OpenRouter and Ollama. "Custom" takes any address that speaks the OpenAI chat format, which covers most open-source servers.

Anka looks up numbers through tool calls, so choose models that support them. The prompt was tuned on `gpt-5.5`; other models will sound a little different, so try a few conversations before switching everyone.

## How the years are worked out

`backend/engine/forecast.js` does it, not the AI. Each year is read in two parts, because some numbers change on the birthday. Every part is scored against the person's own numbers and birth grid, on one scale for everyone, so one person can have seven open years in ten and another none. Anka gets the result with its dates, plus one point to build her answer on, chosen from whatever stands out in that chart. Change `FORECAST_VERSION` in that file whenever the method changes, so saved replies from the old one aren't reused.

## Palm reading

Optional, on the Numbers screen, for the person's own hands only. Turn it off or change its daily limits in Settings.

- The phone finds the hand (`backend/engine/hand.js`, our own code, a few milliseconds) and blurs the fingertips before anything is sent. If it can't make out a hand, it asks for another photo.
- The server (`backend/photo.js`, using sharp) blurs them again, because an app can be tampered with, and smooths the fine ridges of the whole palm, since palm prints identify people too. It takes about a tenth of a second. The original is never saved.
- Two different AI models look at the processed photo and note which lines are visible, choosing from fixed lists. They are never told the person's numbers or the photo's details. Only what both report is kept. Choose the two models under AI; both must be able to see images.
- `backend/engine/palm.js` then compares hand and numbers by fixed rules. A trait is "Matched" only when it is strong in both. With random hands and birth dates that happens 0.7 times per person on average, and not at all for 4 in 10, so a match is not handed to everyone.
- What is kept, encrypted: the processed photos, a short list such as "curved heart line", the phone type, and the details the camera wrote into the photo (time, camera and settings, and place if the camera recorded it). People see all of it at the end of their reading and can erase it. In the console it is on their page, and each opening is logged.
- Android removes the place from photos picked from the gallery. Photos taken with "Take photo" have it only if the phone's camera app is set to save it.

A match means two traditions agree. It is not evidence that a prediction will come true, and the app says so. Keep it that way: claiming otherwise would mislead people, and app stores act on it.

## Uploaded pictures

Two places take a picture: palm photos in the app, and notification pictures in the console. Both go through one gate, `backend/jpeg.js`:

- The kind of file is read from its bytes, never from its name or type label. Only real JPEGs pass, because the app and the console always send one they have just drawn.
- Anything hidden after the picture, or code in its notes, is refused, shown under Security, and counts towards an automatic block.
- What passes is drawn again from its pixels, which leaves everything else behind, and saved under a random name. The sender's file name never reaches the server.
- In production the image library can open JPEGs and nothing else, as a second lock.

## Limits on what people can type

`backend/engine/limits.js` holds the maximum for every box. The app and the server both read it. `backend/input.js` screens every request first: it turns away badly shaped bodies and pasted code, and reports them under Security.

## Languages

English, Hindi, Hinglish, Bengali, Gujarati, Kannada, Maithili, Marathi, Tamil, Telugu, Spanish and French. English text in the code is the key; `backend/locales/<code>.json` holds the rest.

After changing or adding any text:

```bash
npm run translate                # fills in what is missing, in every language
npm run translate -- hi ta       # only these
```

It never overwrites a line that is already there, so you can correct translations by hand. To redo one, delete it and run the command again. To add a language, add a row to `backend/languages.js` and run it.

The translations are by AI. Have a native speaker read each one before you promote the app in that language, above all the crisis message.

## Terms

Nobody can chat or get a reading without ticking the terms box, and the server refuses anyone who hasn't. The date and version are saved with the account. When you change `lib/legal.ts`, also change `TERMS_VERSION` in `backend/users.js`: everyone is then asked to accept again.

## Deleted accounts and cleared chats

- Deleting an account closes it. The person can't sign in, and it leaves the admin list unless you choose "Deleted accounts".
- Clearing a chat hides it from the person and from Anka. Admins still see it, marked as deleted.
- To erase someone for good, for example when they write in and ask: `cd backend && npm run user:erase -- someone@example.com`
- To do that automatically, set "Erase deleted accounts after this many days" in Settings. 0 keeps them for good.

**Before you submit to Google Play:** its rules say that when someone deletes their account, [their data must be deleted too](https://support.google.com/googleplay/android-developer/answer/13327111). Keeping some of it is allowed for reasons such as security, fraud prevention or legal duties, and must be disclosed. Freezing an account does not count as deleting it. Setting a number of days, such as 30, is the simple way to comply.

## Build for Android

Needs Android Studio. Set `NEXT_PUBLIC_API_BASE_URL` in `.env.production` to your server's address first.

```bash
npm run mobile:build
cd android && ./gradlew assembleDebug     # a test app for your own phone
./gradlew bundleRelease                   # the file for Google Play
```

If Gradle can't find Java, point `JAVA_HOME` at Android Studio's `jbr` folder.

To sign the Play file, make an upload key once and create `android/keystore.properties`. Neither is committed. Back both up.

```properties
storeFile=../upload.jks
storePassword=...
keyAlias=upload
keyPassword=...
```

Raise `versionCode` in `android/app/build.gradle` for every upload.

There is no iOS project yet. On a Mac, `npx cap add ios` creates one. Apple also requires [an equivalent private login option](https://developer.apple.com/app-store/review/guidelines/#login-services) next to Google sign-in, usually Sign in with Apple, which is not built.

## Before release

- [ ] A new `DATA_KEY`, backed up
- [ ] Spending limit set with your AI provider, and the daily token cap checked in Settings
- [ ] Google and email sign-in tried on a real phone, from a Play test track
- [ ] The support address in `lib/legal.ts` is one you read
- [ ] A lawyer has read the privacy policy and terms (`lib/legal.ts`)
- [ ] Policy, terms and account deletion pages are online at `/privacy`, `/terms` and `/delete-account`
- [ ] Erasure period set (see above), and Play's Data safety form filled in to match: name, birth date, email, messages, device identifier
- [ ] If palm reading is on: photos and location (from photo details) declared in the Data safety form, and a lawyer asked about hand photos, which some places (such as Illinois) treat as biometric data
- [ ] Age rating set to adults, and AI-generated content declared
- [ ] A notification received on a real phone, with a picture, while the app is closed
- [ ] Translations read by native speakers
- [ ] Store listing avoids promises about the future, health or money

## Checks

```bash
npm test && npm run typecheck        # app
cd backend && npm test               # server
```

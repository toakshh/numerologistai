# Product

<!-- impeccable:product-schema 1 -->

## Platform

android

## Users
People who believe in, or are curious about, numerology and want to talk through something real in their own life: work, money, marriage, family, studies, health habits, timing. The evidence on hand (seed readings, app name, currency of examples) points to India first, with people who think in English, Hindi, Hinglish or their own regional language (inferred). They usually open the app alone, on a phone, often at night or first thing in the morning, with one question on their mind.

## Product Purpose
Numerologist AI is a private numerology consultation. A person gives their name and birth date, gets their numbers calculated exactly, and then talks with Anka, an AI guide who knows those numbers, remembers what they have shared, and answers like someone who has known them for years. Success is a person feeling recognised in the first conversation and returning for the next one.

## Positioning
The numbers are computed in code, never guessed by the model, and every statement Anka makes is tied to one of them. Anka keeps a visible, editable memory of the person, so the second conversation continues the first.

## Operating Context
- One mobile codebase (Next.js static export inside Capacitor) for Android, with the web build used for development and hosting. iOS project not yet created.
- An Express service holds the AI key, accounts, memory and safety checks. MongoDB in production.
- An administrator runs the service from a separate admin console.

## Capabilities and Constraints
- Each person chooses the tradition that leads their readings: Indian (Mulank, Bhagyank, Lo Shu grid, ruling planets, Chaldean names) or Western (Life Path, Expression, Soul Urge, Pinnacles, Challenges). It can be changed later. (confirmed)
- Google is the main way to sign in. "Trouble signing in?" leads to reporting a problem, and from there to email with a confirmation code. (confirmed)
- Guests can be allowed or turned off by the administrator, with daily limits.
- Twelve languages: English (default), Hindi, Hinglish, Bengali, Gujarati, Kannada, Maithili, Marathi, Tamil, Telugu, Spanish, French. Anka answers in the chosen one until it is changed. (confirmed)
- Any AI provider or model can be used, chosen in the admin console. (confirmed)
- The same details entered by two people reuse the same written reading, without anyone seeing the other. (confirmed)
- Palm reading is optional, not a tab, and only for one's own hands. Traits strong in both palm and numbers are labelled "Matched". Fingerprints and skin ridges are removed on the phone and again on the server; only the processed photos are kept, with the camera's details. People can see and erase them. (confirmed)
- Deleting an account closes it and hides it; clearing a chat hides it from the person and labels it for administrators. (confirmed)
- Multiple people can be read for: self, partner, family.
- Not medical, legal, financial or psychological advice. For reflection and entertainment.
- App id com.numerologistai.app and the name Numerologist AI are fixed.
- Undecided: paid tiers and prices. Payment is not built. Nothing may claim otherwise.

## Brand Commitments
- Name: Numerologist AI. The guide is called Anka (from "ank", number). Anka is openly an AI. (confirmed)
- Two appearances only, light and dark, with one brand colour. Existing themes are retired. (confirmed)
- The interface must be custom, smooth and animated, and must not follow an existing style or template. (confirmed)

## Evidence on Hand
No testimonials, user counts, ratings, press or expert endorsements exist. None may be invented.

## Product Principles
1. Calculate, then speak. A number shown or spoken always comes from the engine.
2. Recognition over information. Fewer, truer sentences beat a long report.
3. Anka's notes belong to the person. They can see, correct and erase them. Say plainly what is kept and who can read it.
4. Honest about what this is. No certainty about the future, no fear, no pretending to be human.

## Accessibility & Inclusion
WCAG 2.2 AA contrast in both appearances, 48dp touch targets, reduced-motion support, screen reader labels, and text that follows system font size.

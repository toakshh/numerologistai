# Design System: Numerologist AI

## 1. Visual Theme & Atmosphere
A pulli kolam: the drawing made each morning at the doorstep, one unbroken line looped around a grid of dots. Every person's kolam is generated from their own digits, so no two people see the same app. Calm and roomy (density 4), left-aligned and asymmetric (variance 7), with drawing as the main kind of movement (motion 6).

The line is the grammar, not decoration. It loops around whatever is chosen: the tab, the day, the lesson step. On the years line it loops around open years and dips for slower ones. If a line on screen carries no meaning, remove it.

## 2. Color Palette & Roles
One brand colour, two appearances. No other themes.

| Role | Light | Dark |
| --- | --- | --- |
| **Threshold** (`--ground`), page background | #F1F5F2 | #0C1411 |
| **Surface** (`--surface`), inputs and raised areas | #FFFFFF | #15211C |
| **Sunk** (`--sunk`), quiet pills and fills | #E3EBE6 | #1D2B25 |
| **Line** (`--line`), borders | #CFDAD4 | #2B3D35 |
| **Bottle Ink** (`--ink`), text | #12231C | #E8F0EB |
| **Second Ink** (`--ink-2`), supporting text | #4B5E55 | #9FB2A8 |
| **Rani Pink** (`--brand`), the one accent: fields, primary buttons, what is chosen | #B01C5B | #A81A57 |
| **Pink Ink** (`--brand-ink`), pink used as text or line | #A01551 | #FF8DB8 |

`--danger` appears only on destructive buttons and errors. The Google button keeps Google's own colours, as Google requires.

## 3. Typography Rules
- **Anek**, one family for everything, because it was drawn as a matched set for Latin, Devanagari, Bangla, Gujarati, Kannada, Tamil and Telugu. A page looks the same in any language.
- **Headings:** weight 640, width 88%, tracking -0.012em, 1.5rem to 1.94rem. Emphasis comes from weight, never a second typeface.
- **Numbers as heroes:** weight 320, width 110 to 118%, up to 8.25rem.
- **Body:** 1.0625rem, line height 1.5, at most 65 characters.
- **Indic scripts:** headings get line height 1.32 and no tracking, since marks sit above and below the line. The rule is on `html:lang(...)`, never on `:lang(...)` alone, which would apply to every nested element.

## 4. Component Stylings
- **Buttons:** full pills, at least 48px high, brand fill for the main action and a sunk fill for others. They press down slightly. One main action per screen.
- **Choices:** pills. The chosen one is filled with the brand colour.
- **Containers:** 16px corners, used only when a group needs an edge. Otherwise space does the grouping.
- **Sheets:** rise from the bottom with 24px top corners. Every sheet has a title and a close button.
- **Inputs:** label above, hint or error below. Onboarding uses a single underline.
- **Lessons:** the "?" beside a section opens a short looping animation using the person's own digits, with steps they can move through and a pause button.
- **Waiting:** a small kolam draws itself. No spinners.
- **Notices:** at the top of the screen, so they never cover a button.
- Elevation is tone, not shadow.

## 5. Layout Principles
One column, 20px side margins, designed at 390px and checked at 360px. Four tabs at the bottom. Safe areas respected on every edge. Nothing scrolls sideways except the years line and the suggested questions. Text can grow with the phone's own size setting.

## 6. Motion & Interaction
- Every movement explains something: a line drawing means "this is being worked out", a loop moving means "this is now chosen".
- 0.26s for steps, 0.3 to 0.45s for sheets and loops, 3.4s once for the reveal of a person's kolam. Easing `cubic-bezier(0.16, 1, 0.3, 1)`.
- Only transform, opacity and line drawing are animated.
- With reduced motion on, everything appears finished at once.

## 7. Anti-Patterns (Banned)
- Stars, planets, crystal balls, mandalas, zodiac wheels, purple gradients, glows, glass panels
- A second accent colour, or any theme beyond light and dark
- Emojis, em dashes, uppercase labels above headings
- Rows of equal cards, borders around everything, text over drawings
- Invented ratings, user counts or testimonials
- Copy that promises a future or uses fear
- Text written straight into a component. Wrap it in `t()`, then run `npm run translate`

## Words
Short, warm and plain. Anka speaks as "I" and is always openly an AI. Buttons say what happens: "Delete my account", not "Confirm".

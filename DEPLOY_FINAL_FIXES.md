# Final fixes: deploy notes (2026-11-28)

Builds on the More-sheet release. No database changes in this batch.

1. If you haven't yet, finish DEPLOY_REMINDERS.md first (SQL, then send-reminders).
2. Redeploy the reminders function (it now skips cash flow items with no due day):
   supabase functions deploy send-reminders
3. Deploy the app as usual (npm run build, then your host).

## What changed
- Sheets and dialogs lock the page behind them (More, add/edit, paywall, confirm,
  timeline drawers, backfill prompt, no-data popup). Works with iOS touch scrolling;
  the page returns to the same spot on close. New file: src/hooks/useScrollLock.js.
- Paywall lists only what Pro actually unlocks. FIRE goals are free. Upgrade buttons
  stay visible while you scroll the plan sheet.
- Onboarding asks for payday and (optionally) each bill's due day. Items left as
  "Not sure" are saved with dateUnknown: true, show "Date not set", and are left out
  of "upcoming" lists and reminder emails until the user edits them.
- Emergency fund starter goal aims for 6 months of costs when savings already cover 3.
- Floating + button hidden on empty screens, green in dark mode, content clears it.
- PRO tags on the Insights and Wealth Timeline dashboard cards for free users.
- Naming: tabs and titles "Accounts" and "Goals"; editor says "cash flow item".
- History: Export CSV moved to the bottom of the page.
- Pro page titles left aligned; goal names wrap to two lines.
- No more greeting by email prefix (shows "Your account" when no name is known).
- Accessibility: labels on icon buttons and Compound sliders, stronger muted text and
  green/blue text colours (all app screens pass axe colour contrast in light and dark).

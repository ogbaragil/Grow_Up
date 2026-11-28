# Deploy: reminder emails + daily goals update

Do these **in this order**. The app saves a new setting (`daily_goal_email`), so the SQL has to run before the new app goes live.

1. **Supabase SQL Editor:** run `sql/reminders_on_by_default.sql` (sections 1, 1b and 2).
   - New signups get emails on.
   - Adds the `daily_goal_email` setting, on for everyone.
   - Existing users who never had a reminder are switched on. Anyone who had reminders and turned them off stays off.
2. **Check the schedule:** run `select jobname, schedule from cron.job;`
   - If nothing calls `send-reminders` daily, run the commented section 3 of the same file. It runs at 21:00 UTC, which is 8 am AEDT.
   - If you already have a daily schedule, keep it. The run time is when the daily update arrives.
3. **Redeploy the edge function:** `supabase functions deploy send-reminders`.
4. **Deploy the web app** from this zip.

## What users get
- **One email a day at most** (deduplicated by `last_sent_date`).
- **Daily update** (on by default; needs at least one goal): net worth with the change since last month, plus progress bars for each goal.
- **Bill and payday reminders** (on by default; timing set in Settings) are merged into the same email when due.
- Turning "Emails from Grow UP" off in Settings stops everything. "Daily update" off leaves only bill reminders.
- Every email links to Settings → Reminders.

## Test before going live (optional)
Invoke the function once from the Supabase dashboard and check the JSON response: `transactionEmailsSent`, `dailyEmailsSent` and `skipped`.

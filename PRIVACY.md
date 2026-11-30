# Privacy

Limitwatch runs entirely on your PC. It has no server and collects no analytics or telemetry.

## What it stores on your PC

All of this lives in `%APPDATA%\Limitwatch`:

- **Your claude.ai session.** You sign in on claude.ai's own page inside the app. The session cookie stays in the app's private browser storage, encrypted with Windows DPAPI, and is never shown to or copied by the app. **Sign out** deletes it.
- **Settings** (`settings.json`): your preferences, widget position and any alert webhook addresses you enter.
- **Alert history** (`state.json`): the last alert level per limit, so you aren't alerted twice.
- **Logs** (`logs\main.log`): errors and status messages. Logs never contain cookies, usage numbers or message content.

Uninstalling keeps this folder so a reinstall remembers your settings. Delete it by hand to remove everything.

## Network connections

| Destination | When | What is sent |
|---|---|---|
| `claude.ai` | Every refresh (every 2 minutes by default) | Your session cookie, to read your organization and usage limits |
| `github.com` | At start-up and every 6 hours (installer build only, can be turned off) | A check for a new Limitwatch release. No personal data. |
| ntfy, Slack or Discord | Only if you turn on alert forwarding | The limit name, percentage and reset time, e.g. "Warning: Current session · 82% · Resets in 1h05m" |

## Claude Code spend

The spend estimate reads token counts from Claude Code's local logs in `%USERPROFILE%\.claude\projects`. It reads only the model name, token counts and timestamps, makes no network requests, and keeps the totals in memory only.

## Not affiliated with Anthropic

Limitwatch is an independent open-source project. It is not made by, affiliated with or endorsed by Anthropic. Claude is a trademark of Anthropic.

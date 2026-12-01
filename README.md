<p align="center"><img src="docs/images/banner.png" alt="Limitwatch: your Claude plan limits, always in view" width="100%"></p>

# Limitwatch: usage meter for Claude

A small Windows tray app that shows your Claude plan limits at a glance: the 5-hour session, the weekly limit and any per-model caps, with reset countdowns, pace forecasts and alerts before you run out.

> Independent open-source project. Not made by, affiliated with or endorsed by Anthropic.

<p align="center"><img src="docs/images/desktop.png" alt="Limitwatch popup open above the Windows tray, with the floating widget on the desktop" width="100%"></p>

## Download

Get the latest version from [Releases](https://github.com/bilalhq/limitwatch/releases/latest):

- **Limitwatch-Setup-x.y.z.exe**: the installer (recommended). It updates itself automatically.
- **Limitwatch-x.y.z-portable.exe**: a single file that needs no install. It doesn't update itself.

Windows 10 or 11, 64-bit. If Windows SmartScreen says "Windows protected your PC", click **More info → Run anyway**. This appears because the app isn't code-signed yet.

## Features

- **Tray ring icon.** It shows your session % and changes colour from green to amber to red. A dot in the centre means the weekly limit is the tighter one. Hover for reset countdowns.
- **Popup** (click the tray icon). It shows every limit claude.ai reports, with countdowns, exact reset times and a pace marker. It also gives a forecast such as "At this pace: limit at ~4:40 PM".
- **Floating widget.** It stays on top and can be dragged and resized, with a bars design or a ring design. You choose which limits it shows. Toggle it with **Ctrl+Shift+U**.
- **Alerts.** You get desktop notifications at 80% and 95% (you can change these) and a note when a limit resets. They can also go to [ntfy](https://ntfy.sh) on your phone, Slack or Discord.
- **Claude Code spend estimate.** You get today's figure, the last 7 days and a per-model breakdown, worked out locally from Claude Code's logs at API prices.
- It starts with Windows, follows the light or dark theme, and updates itself.

### Screenshots

<p align="center"><img src="docs/images/gallery.png" alt="Popup, floating widget (bars and ring) and settings in light and dark themes" width="100%"></p>

<sub>Screenshots use sample data.</sub>

## How it works

You sign in to claude.ai in a window inside the app. Limitwatch then reads the same usage numbers that claude.ai's **Settings → Usage** page shows. Nothing goes anywhere else. See [PRIVACY.md](PRIVACY.md).

These claude.ai endpoints are not a public API and can change without notice. If they do, the popup shows an error and the app writes the *shape* of the response (its keys and value types, no account data) to `%APPDATA%\Limitwatch\last-usage-shape.json`. Please attach that file to an issue.

## Development

```
npm install
npm start          # run from source
npm test           # unit tests
npm run icon       # regenerate build/icon.ico from the ring renderer
npm run dist       # build the installer and portable exe into dist/ (no upload)
```

### Releasing

1. Bump `version` in `package.json` and add an entry to `CHANGELOG.md`.
2. Commit, then tag and push: `git tag v1.0.1 && git push --follow-tags`.
3. The **Release** GitHub Action builds both exes and publishes a GitHub Release. Installed copies pick up the update within 6 hours.

To build from your own PC instead, run `$env:GH_TOKEN="<token with repo scope>"; npm run release`. This uploads to a **draft** release; publish the draft on GitHub when it's complete.

### Code signing (optional)

To remove the SmartScreen warning, buy an OV/EV code-signing certificate or use Azure Trusted Signing. Then add the repository secrets `CSC_LINK` (the base64 .pfx) and `CSC_KEY_PASSWORD`. The release workflow uses them automatically.

## License

MIT. See [LICENSE](LICENSE).

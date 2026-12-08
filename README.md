# maka-artideck

Independent, clean-room Apache-2.0 [Maka](https://github.com/apache/maka) community bridge plugin (`community.artideck`) for [Artideck](https://artideck.dev).

## What It Brings to Maka

- **Native Agent Tools (`ToolProvider@1`)**:
  - `Artideck` — start, list, get, check, `canvas_patch`, inspect whiteboard `scene` (attaching rendered PNG/JPEG/WebP images directly via Maka's native multimodal `images` output), inspect `changes`, open, tag, publish, or stop Artideck artifacts.
  - `ArtideckFeedback` — list, read, reply, resolve, add, ack, deliver, answer, note, choose, submit, pass, reject, and waive feedback across comments, inline document questions, Artboard choices, and Verify claims.
- **Bundled Workflow Skill**: ships `skills/artideck/SKILL.md` directly inside the plugin package so Maka automatically knows when and how to drive Artideck without manual skill installation.
- **Least-Privilege Contract Subtyping**:
  - `hosts.bridge` imports only **1** `Agent@1` method (`sessionSend`) and **2** `artideck.Server@1` methods (`wakeEvents`, `reportWakeResult`).
  - `ui` imports only its 6 UI-facing `artideck.Server@1` methods.
- **Embedded Stage Viewer + Zero-Idle Live Feedback Wake**:
  - Automatically opens Artideck artifacts in Maka's right-hand Stage WebView (with graceful system-browser fallback on terminal/non-WebView hosts).
  - Includes a compact Stage toolbar with **Sync Feedback**, **Library**, **Reload**, **Copy URL**, and **Browser** controls.
  - Watches for unread comments, answered asks, Artboard selections, and Verify verdicts **only while an Artideck Stage viewer is actively open** (using non-destructive preview queries so Artideck delivery receipts stay intact), deduplicates alerts, and steers updates back to the bound Maka session.

## License & Clean-Room Boundary

`maka-artideck` is licensed under the **Apache License 2.0** and contains **zero** proprietary Artideck source code or verbatim Artideck skill text. At runtime, it invokes your own locally installed `adeck` / `artideck` CLI (or `npx -y artideck` when fallback is enabled) using Artideck's public `--format json` CLI interface.

## Build & Test

Requires Maka CLI (`maka` on `PATH`, or set `MAKA_BIN`) and Node.js 20+:

```bash
# Build dist/plugin.maka-plugin and root maka.extension.json
npm run build

# Run pure protocol & contract unit tests
npm test

# Run full live Maka Host runtime E2E suite (isolated temp State Root)
npm run test:e2e

# Run everything
npm run test:all
```

# Releasing

Status: GitHub Actions builds Windows, Linux and macOS artifacts, and
`electron-updater` checks the repository's GitHub Releases. Code signing is not
configured yet, so installers are unsigned.

## Version and tag protocol

`package.json` `version` and the Git tag must match exactly (the tag adds `v`):

| Channel    | Package version | Git tag         | Update metadata                                    | GitHub release |
| ---------- | --------------- | --------------- | -------------------------------------------------- | -------------- |
| Stable     | `X.Y.Z`         | `vX.Y.Z`        | `latest.yml`, `latest-linux.yml`, `latest-mac.yml` | release        |
| Prerelease | `X.Y.Z-beta.N`  | `vX.Y.Z-beta.N` | `beta.yml`, `beta-linux.yml`, `beta-mac.yml`       | prerelease     |

Only `-beta.N` prerelease identifiers are accepted; the release workflow rejects
other suffixes so the updater's beta channel always matches the published
metadata. The app setting **Update channel** selects stable (`latest`,
prereleases ignored) or pre-release (`beta`, prereleases allowed). A beta build
never silently downgrades to an older stable release: switching to stable takes
effect when a newer stable version exists, and switching to pre-release only
offers newer builds. Beta builds default to **Pre-release**; stable builds
default to **Stable**. The channel control is locked while an update is
checking, downloading, or ready to install, so an old-channel download can never
install after a switch.

## Build channels and data folders

Dev, beta and stable builds are designed to run side by side. Each channel has
its own data folder (and therefore its own single-instance lock), app ID and
default update channel:

| Channel | Detected from           | Data folder             | App ID                         | UI / tray label | Default updates              |
| ------- | ----------------------- | ----------------------- | ------------------------------ | --------------- | ---------------------------- |
| Stable  | packaged `X.Y.Z`        | `agent-underscore`      | `com.agentunderscore.app`      | none            | Stable                       |
| Beta    | packaged `X.Y.Z-beta.N` | `agent-underscore-beta` | `com.agentunderscore.app.beta` | `BETA`          | Pre-release                  |
| Dev     | unpackaged (`pnpm dev`) | `agent-underscore-dev`  | `com.agentunderscore.app.dev`  | `DEV`           | Stable (updates unavailable) |

On first stable launch, if `agent-underscore` is missing and the legacy
`bot-factory` folder exists, the legacy folder is moved to `agent-underscore` so
existing bots, chats, teams, settings and sessions load unchanged. Close any
running legacy `bot-factory` build before that first launch so the move/copy sees
complete data. If migration fails, that launch falls back to `bot-factory` and
retries on the next start; an empty `agent-underscore` folder left by a failed
start is retried rather than treated as migrated. The stable default workspace folder stays `Documents/Agent_`;
dev and beta use their own default workspace folders (`Documents/Agent_ DEV` and
`Documents/Agent_ BETA`). A beta installer is built as `Agent_ Beta` with its
own app ID, package name (`agent-underscore-beta`) and executable names, so it
can be installed beside a stable install instead of replacing it. Each channel
also uses its own MCP broker proxy port (stable 19879, dev 19880, beta 19881).
Closing one channel's window or quitting it does not affect the other channels.

## Publishing a release

0. **Review first, then record it.** The kit's `release-review` gate is enabled
   in `anti-slop.config.json`: the pre-push hook blocks a `v*` tag unless a
   review record matches `release.baseRef` and the exact tagged tree. Run
   `pnpm run verify` on a settled tree, run
   `node scripts/anti-slop/review-scope.mjs --base <base>` over the release
   change set, wait for the `code-reviewer` verdict if review is required, and
   apply/resolve every MUST FIX finding before tagging. After pushing the
   reviewed commit to `master`, record the accepted verdict for that tree:
   `node scripts/anti-slop/record-review.mjs --verdict accept --must-fix 0 --unresolved 0`.
   Any change after review invalidates the record. `release.baseRef` should name
   the previous release tag (currently `v0.1.0`) so the gate covers the whole
   change set since that release; move it to the new tag after each release.
   Never tag while a review is pending; pushing the tag publishes immediately.
1. Bump `version` in `package.json` and commit it.
2. Tag and push: `git tag v0.2.0-beta.1 && git push origin v0.2.0-beta.1` (or
   `v0.2.0` for stable).
3. The `release` workflow in `.github/workflows/release.yml`:
   - validates the tag against `package.json` (`scripts/checks/release-meta.mjs`);
   - runs `pnpm run verify` and the component-index check;
   - pre-creates a **draft** GitHub Release (or prerelease) before any upload,
     so electron-builder's parallel asset uploads reuse one release instead of
     racing to create duplicates, and clients never see a partial release;
   - builds the Windows NSIS installer, Linux AppImage + deb and macOS dmg +
     zip on their native runners (one at a time), using the beta app ID,
     `Agent_ Beta` product name, `agent-underscore-beta` package name and
     executable names when the version is a beta so it installs beside stable;
   - publishes the draft Release only after all platform builds succeed, with
     the artifacts and update metadata attached.

Running the workflow manually (`workflow_dispatch`) builds the same three
platform artifacts and uploads them to the workflow run without creating a
release.

## Repository settings

- The workflow uses the default `GITHUB_TOKEN` with `contents: write`. If the
  repository or organisation restricts workflow token permissions, enable
  **Read and write permissions** for GitHub Actions (Settings > Actions >
  General > Workflow permissions), or add a fine-grained token with
  `contents: write` as `GH_TOKEN` in the workflow.
- The repository is public, so installed apps read releases without a token.
  A private repository would need `GH_TOKEN` in the packaged environment; keep
  it out of the app config.

## Auto-update behavior in the app

- Checks run on startup and every configured interval (default 30 minutes,
  bounds 5-1440) when **Check for updates automatically** is enabled.
- Downloads happen in the background. A bottom-right toast shows download
  progress and stays until the user chooses **Restart now** or **Later**;
  later installs on quit. Unpackaged dev builds do not check.
- `electron-updater` reads `app-update.yml` generated by `electron-builder`
  from the `publish` block (GitHub `AgentUnderscore/Agent_`).

## Packaged sqlite-vec probe

- `sqlite-vec` ships a platform binary under `node_modules/**/sqlite-vec-*/**`
  unpacked from asar by `electron-builder.yml`. Before publishing, run
  `pnpm run build:unpack` then `pnpm run check:sqlite-runtime:packaged`; it
  locates the unpacked `vec0` binary under `dist/` and loads it through
  `node:sqlite` with a `vec0` probe.
- At runtime the app rewrites `app.asar` paths to `app.asar.unpacked`; if the
  extension still fails to load, semantic recall degrades to cosine over stored
  embeddings (and FTS always works).

## Signing and platform caveats

- **Windows:** unsigned NSIS builds show SmartScreen warnings and updates are
  not signature-verified. Add `CSC_LINK` / `CSC_KEY_PASSWORD` (or a certificate
  in the runner keychain) before wide distribution.
- **macOS:** updates require the app bundle to be signed; unsigned artifacts are
  built for manual installs, not automatic updating. Add Developer ID signing
  and notarization before enabling Mac auto-update.
- **Linux:** the AppImage build carries the updater metadata and updates in
  place when the AppImage runtime sets `APPIMAGE`. `.deb` installs use
  electron-updater's Debian package updater (`dpkg`/`apt` through a privilege
  prompt) and are unsigned, so package-manager trust warnings remain until the
  packages are signed.
- Publishing beta builds to GitHub as prereleases keeps stable clients from
  seeing them; `beta*.yml` assets are fetched only when the pre-release channel
  is selected.

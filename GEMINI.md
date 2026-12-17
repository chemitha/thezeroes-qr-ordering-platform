---
description: Enforce SemVer X.Y.Z versioning on every commit and release.
---

# Versioning & Commit Rule
1. Every commit that changes application code or configuration MUST bump `version` in `package.json` using Semantic Versioning (`X.Y.Z`):
   - `Z` (patch): bug fixes, UI tweaks, small hardening.
   - `Y` (minor): new features or UX enhancements (reset `Z` to `0`).
   - `X` (major): breaking or major milestone releases.
2. Prefix every commit message with `vX.Y.Z:` matching `package.json` (e.g., `v1.7.0: Add app update banner and SA broadcast`).
3. Keep `COMMIT_HISTORY.txt` updated or append release notes when bumping versions.

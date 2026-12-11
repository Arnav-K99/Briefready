# Phase 9 version management

Open **Previous versions** from a Project Brief to browse saved snapshots. Each entry shows its version number, timestamp and change summary. Select a version to preview its saved formatting. **Compare with current** starts a comparison against the latest draft, and the comparison picker can select another saved version. Added and removed document blocks are labelled. Toggle **Show unchanged blocks** to include surrounding content.

**Restore as new version** copies the selected snapshot to a new draft and preserves the formerly current version. The restored draft retains the source analysis of its snapshot. It needs approval before unlocking the Dependency Graph or SRS. If its source analysis is outdated, regenerate from the current analysis first.

Firestore stores document snapshots separately from approval metadata and keeps the most recent approval timestamp for each instrumented version. An approval still present on a pre-Phase-9 brief is retained when it is superseded or returned for clarification. Approvals already cleared before Phase 9 were never stored in version history and cannot be recovered.

The existing versions endpoint paginates using `before` and returns metadata, including `last_approved_at`. Preview requests fetch a snapshot by version number. Restore checks the current version transactionally. An immediate replay of the same restore returns the already-created draft, while a stale conflicting restore returns 409.

## Verification

Run backend tests with the Firebase emulators and use the [Phase 7 browser harness](phase-7-dependency-graph.md) for frontend tests. Set `BRIEFREADY_PHASE9_BROWSER=1` to exercise historical comparison, restore, and the approval labels in Chromium. The browser harness uses scripted upstream analysis. Version management itself makes no NVIDIA call.

# Phase 8 Software Requirements Specification

Approve the current Project Brief and select **SRS** in the project sidebar. Generate the document, then use **Contents** to jump between its nine sections. **Copy SRS** copies the complete text with references. **Print / Save as PDF** opens the browser print dialog and excludes application navigation and controls.

The generator maps confirmed requirements and evidenced sub-features from the approved analysis into a structured document. Functional and non-functional IDs derive from stable requirement IDs. The document shows exact evidence and original requirement references. Explicitly stated assumptions, external interfaces and acceptance criteria have their own sections. Missing detail and unclear items remain visible as open decisions or empty sections. The generator does not add an inference call or use manual Brief prose as evidence.

- `POST /api/v1/srs/generate` accepts `project_id` and creates the document for the active approval. Repeated generation returns the existing document.
- `GET /api/v1/srs/{project_id}` retrieves the active document, or null if it has not been generated for the approved version.
- Both routes check ownership and the current Brief approval. After a change, approve the new version and generate its SRS. Older documents remain stored by version.

Run the Phase 7 harness with both Firebase emulators, as described in the [Dependency Graph runbook](phase-7-dependency-graph.md). Add `BRIEFREADY_PHASE8_BROWSER=1` when running the frontend tests. The SRS tests use scripted upstream analysis and generate a real Chromium PDF under `frontend/test-results/`. SRS generation itself is deterministic.

# Phase 7 Dependency Graph

Approve the current Project Brief, then open **Dependency Graph** from the project sidebar. Generate the graph once for that version. React Flow supports node selection, panning, zooming, and fitting the graph to the viewport. Selecting a node shows its exact source wording and evidence for its connections. On small screens the layout runs top to bottom. **Print graph** opens the browser print dialog with a readable text export of the nodes, relationships, and evidence.

The graph uses confirmed requirements from the approved analysis. A containment edge reflects an evidenced sub-feature. A prerequisite arrow points from the required feature to the feature that depends on it. The graph recognizes explicit clauses such as “A depends on B” and “B must be completed before A” when the whole clause was preserved as an approved requirement or sub-feature quote and both names are unique. It may omit implicit dependencies, ambiguous names and more complex phrasing. Manual Brief prose cannot create graph nodes or edges.

## API

- `POST /api/v1/dependency-graph/generate` accepts a saved `project_id` and stores the graph for the approved Brief version. Repeat generation returns the existing graph when the version and analysis are the same.
- `GET /api/v1/dependency-graph/{project_id}` returns that graph, or null if a graph has yet to be generated for an approved version.
- Both endpoints check ownership, current analysis, and approval within a Firestore transaction. An edited, restored, returned or outdated brief does not expose an earlier graph. Reapprove the current version and generate its graph.

## Verification

Run the backend API tests with the Firebase Auth and Firestore emulators and the backend environment from the [Phase 2 runbook](phase-2-local.md). For repeatable browser testing, stop the backend suite and run the test-only Phase 7 harness:

```sh
cd backend
set -a
source .env.example
set +a
export CORS_ORIGINS="$CORS_ORIGINS,http://127.0.0.1:4173"
.venv/bin/python -m uvicorn --app-dir tests phase7_harness:factory --factory --host 127.0.0.1 --port 8012
```

In `frontend/`, export its `.env.example` and run:

```sh
VITE_API_URL=http://127.0.0.1:8012 BRIEFREADY_PHASE4_BROWSER=1 BRIEFREADY_PHASE5_BROWSER=1 BRIEFREADY_PHASE6_BROWSER=1 BRIEFREADY_PHASE7_BROWSER=1 npm test
```

The harness injects a scripted model for reproducibility. Production uses evidence captured by the configured NVIDIA analysis. Graph generation itself is deterministic and does not call NVIDIA.

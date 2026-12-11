# Phase 5 specification and client workflow

After a saved project passes the contradiction gate, the project sidebar opens the Specification, Client questions and Client responses views. The specification has a 3:1 desktop layout and stacks on narrow screens. Requirements show status, separate criticality, exact source wording, related questions and in-card recommendations. Checklist completion and recommendation review sync to the saved project. Considering, modifying or rejecting a recommendation does not change confirmed client scope.

The freelancer copies questions and shares them with the client outside BriefReady. Add, edit or remove answers under Client responses and save them for later. Re-analysis can save pending edits before queueing. Live re-analysis requires consent to send the request and saved client answers to NVIDIA. An answer is context for a new analysis. Only a concrete, validated decision can appear as confirmed. A newly detected contradiction switches the project back to its existing clarification screen.

## API and persistence

- `GET /api/v1/specification/{project_id}` returns a completed current analysis, question-linked answers, recommendation reviews and checklist state. It returns 409 for an owned project whose current analysis is unavailable or blocked.
- `POST /api/v1/client-responses` accepts a batch of question IDs and answer text. A null answer removes the response. Already incorporated questions remain editable while their answers are saved.
- `POST /api/v1/client-responses/reanalyze` queues the saved answer revision with processing consent and an optional idempotency key.
- `PATCH /api/v1/specification/deliverables` and `PATCH /api/v1/specification/recommendations` persist independent review actions. Writes require the current run ID and revision.

The analysis result remains immutable. Firestore transactions check the latest analysis head and the draft revision before applying changes or queueing a run. The next run inherits saved preferences by stable item ID. It uses the current answer set, including deletions, and retains historical answers only in their earlier runs. Question wording goes to the model as context and is never evidence. The full Project Brief workflow starts in Phase 6.

## Verification

Use the Auth and Firestore emulators and export the backend `.env.example` as described in the [Phase 2 runbook](phase-2-local.md). Run the backend suite from `backend/` with `.venv/bin/python -m pytest -q`.

After stopping the test suite, start the deterministic Phase 5 browser harness from `backend/` with the same emulator environment:

```sh
export CORS_ORIGINS="$CORS_ORIGINS,http://127.0.0.1:4173"
.venv/bin/python -m uvicorn --app-dir tests phase5_harness:factory --factory --host 127.0.0.1 --port 8012
```

In `frontend/`, export the frontend `.env.example`, then run:

```sh
VITE_API_URL=http://127.0.0.1:8012 BRIEFREADY_PHASE4_BROWSER=1 BRIEFREADY_PHASE5_BROWSER=1 npm test
```

The harness uses the real API, Firebase emulators and LangGraph with a scripted model. Outside the test harness, the application uses the NVIDIA integration. The live NVIDIA smoke test still requires the Phase 3 opt-in and backend credentials.

# BriefReady

BriefReady turns a client request into a reviewable Project Brief and Software Requirements Specification (SRS). It flags conflicting requirements before producing a specification and keeps the source material and decision history available as the project evolves.

The React frontend uses Firebase Authentication. FastAPI verifies Firebase ID tokens and stores owner-scoped projects in Firestore. Four LangGraph agents use NVIDIA inference to extract requirements, check contradictions, identify gaps and suggest improvements. The approved brief unlocks the Dependency Graph and SRS.

## Run locally

Install Node 22, Python 3.12, Java 21 and the Firebase CLI. From the repository root:

```sh
python3.12 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements-dev.txt
npm ci --prefix frontend
(cd frontend && npx playwright install chromium)
npm install -g firebase-tools@15.39.0
bash scripts/check-integration.sh
```

The integration script starts and stops both Firebase emulators, runs the API tests, then runs Chromium against the built frontend and a local FastAPI harness. It uses synthetic responses and needs no external API credentials. For an interactive session with live analysis, use the [local development commands](docs/phase-2-local.md#run-all-three-services) and load an ignored `backend/.env` containing `NVIDIA_API_KEY` after loading `.env.example`.

## Demonstrate the workflow

1. Open the intake as a guest. Start with the **Vendor directory conflict** sample to inspect the input, or paste synthetic client text as a new request to save it. Sample data stays in the tab.
2. Review the request, create a test account, and save the project. Consent to external processing before starting live analysis.
3. Resolve any conflicting requirements with a specific client decision. Review the specification, record an answer to a client question, and re-analyse.
4. Generate, edit, and approve the Project Brief. Open the Dependency Graph and SRS. Use **Print / Save as PDF** in the SRS.
5. Open **Previous versions**, compare two versions, and restore one as a new draft. The prior records remain in history. Approve the restored draft to unlock its graph and SRS.

See the [Phase 10 release runbook](docs/phase-10-release.md) for hosted setup, acceptance checks, and AI evaluation. The [architecture notes](docs/phase-0-architecture.md) and phase documents in `docs/` describe the implementation.

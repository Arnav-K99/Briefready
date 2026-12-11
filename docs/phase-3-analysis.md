# Phase 3 analysis integration

Phase 3 adds NVIDIA Nemotron inference, the four-agent LangGraph pipeline, and a protected asynchronous analysis API. It uses saved projects from Phase 2. The React workspace does not yet expose the analysis action. The clarification and re-analysis workflow is Phase 4.

## Configure locally

Follow the [local Firebase runbook](phase-2-local.md). Reinstall `backend/requirements-dev.txt` in the backend virtual environment. Start the API with the Firebase and CORS variables from the runbook, then supply `NVIDIA_API_KEY` to the server process from a private local environment or a secret manager. The default model is `nvidia/nemotron-3-ultra-550b-a55b` at `https://integrate.api.nvidia.com/v1`. Both values are configurable. The key stays on the backend. Without it, sign-in and project storage remain available and starting analysis returns 503.

The [NVIDIA model documentation](https://build.nvidia.com/nvidia/nemotron-3-ultra-550b-a55b) describes an OpenAI-compatible endpoint. BriefReady requests JSON as model text and validates it locally with Pydantic and domain checks. The NVIDIA client allows 65 seconds for a response and one retry on a connection or server failure. An agent gets one correction attempt for invalid output. The entire run has a five-minute budget with an additional minute on the worker lease for publishing the result.

## API

Use the saved project's ID and a current Firebase ID token. The endpoints are listed in FastAPI's Swagger UI at `/docs`.

1. Send `POST /api/v1/analyze` with the body `{"project_id":"<saved-project-id>","allow_external_processing":true}`. Starting a run sends the saved request and supporting document text to NVIDIA. Set the consent field only after accepting that processing.
2. Optionally pass a fresh 32-character lowercase hex `Idempotency-Key`. Reuse the key to recover the same run after an interrupted request. Use a new key to start another analysis. New runs are limited to one submission per account every 10 seconds.
3. Poll `GET /api/v1/analysis-runs/{id}`. Results report `queued`, `analysis_running` with the current agent, and then either `analysis_completed` or `contradiction_detected`. Provider and validation failures have distinct safe terminal statuses. Foreign project and run IDs return 404. Results are readable only through the owner-authenticated backend.

Firestore holds pending jobs and completed results. The FastAPI worker polls the Firestore queue and claims each job with a transactional, expiring lease. An interrupted job can be reclaimed once. A stale worker cannot overwrite the outcome of a newer attempt. The completed result omits a Specification when a contradiction is detected. Firestore client rules already deny direct access to the run and rate-limit collections.

## Agent boundaries

- Extractor classifies explicit requests and quotes the original text, including any separately supported sub-features.
- Skeptic checks scope, evidence, ambiguity and contradictions. It can downgrade requirements. Python also checks distinctly stated absolute launch dates in the same source, leaving revision and correction cases to semantic review.
- Gap Finder identifies missing or unclear decisions and writes prioritized client questions.
- Recommendation Agent links optional recommendations to reviewed requirements. The server records every suggestion as proposed.

The API includes exact source IDs and quote offsets, measured in Python Unicode code points and referring to the first exact occurrence in the saved source. Requirement IDs stay stable for equivalent extracted kind, title and evidence regardless of output ordering. Semantic entailment and contradiction detection still depend on model judgment. Phase 3 does not establish stable IDs across edited source text or implement the client clarification lifecycle.

## Tests

Run `backend/.venv/bin/python -m pytest -q` from `backend/` with the Firebase Emulator environment loaded. Automated coverage includes the real LangGraph workflow, per-agent validation, a mocked NVIDIA HTTP transport and the protected FastAPI and Firestore job lifecycle.

To run the live smoke test with synthetic data, configure `NVIDIA_API_KEY` locally and run from `backend/`:

```sh
BRIEFREADY_TEST_LIVE_NVIDIA=1 .venv/bin/python -m pytest -q tests/test_nvidia_live.py
```

The live test skips unless both opt-in and credential are present. No mock provider is selected by production configuration.

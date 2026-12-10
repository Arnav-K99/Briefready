# BriefReady architecture and Phase 0 findings

## 1. Product

BriefReady helps freelancers and small software teams convert a client request into an evidence-backed specification, clarify conflicting or missing decisions, and approve a project brief before deriving implementation documents. The freelancer copies questions to send through their own channels and records the client's actual replies. Brief approval establishes a working baseline. It leaves unresolved decisions visible and does not confer client approval on recommendations.

The pasted master brief governs behavior, stack and acceptance. The supplied HTML governs visual direction. The HTML's scripts and sample output were inspected as prototype behavior.

### Reference review

Chromium rendered the input, Specification, brief and Previous Versions at 1440 and 390 CSS pixels using cached Playwright because agent-browser was unavailable. External requests were blocked, so the live font download was outside the check. The Specification measured 841.5 / 280.5 px at 1440 and a single 362 px column at 390. The narrow header uses a horizontally scrolling workflow nav, and the version picker stacks the version list above its preview.

| Carry forward | Production behavior |
| --- | --- |
| 236 px forest-green rail, quiet breadcrumb bar and warm paper surfaces | Use a persistent desktop sidebar and compact narrow navigation with visible focus and the current page discoverable. Use live project and account labels. |
| Simple status legend, expandable cards and desktop 3:1 grid | Keep Confirmed / Unclear / Missing separate from High / Medium / Low. Place Requirement Intelligence directly below the checklist and move the prototype's top-level vague wording into that panel. Avoid KPI containers. |
| Compact source and suggestion details | Put recommendations inside their related User Requirement cards. Remove the standalone Additional Requirements and omit the unrequested Optional apps workflow. |
| Paper brief with Copy, Edit and Print icons, update loop and version previews | Use Tiptap, print styles, stored version snapshots, comparison and restore. Use server approval state for graph and SRS routes. |
| Neighbourhood Market sample | Label fixtures Demo Data. The prototype's timers, hardcoded analysis, attachment chips and DOM-based approval/history become real jobs, supported ingestion and persisted state. |

Use raw palette primitives for forest #274637, ivory #F2EEE5, deep paper #E9E2D5, card #FCFAF5, burgundy #713B49, ink #242B25 and border #DDD6C9. Map them to semantic surface, action, text, border and status tokens, then bind component tokens for sidebar, cards, badges, buttons and document toolbar. Use DM Sans for controls and body UI and Lora for editorial headings and document text. Start with the reference's 34/14 px desktop/narrow horizontal gutters and 14 px Specification gap, then validate fit and contrast at implementation. Use direct, source-aware copy such as “Needs a client decision” and “Copy client questions.”

## 2. Architecture

```mermaid
flowchart TD
    F[Freelancer] --> UI[Netlify: React, TypeScript, Vite and Tailwind]
    C[Client replies outside BriefReady] --> F
    UI <--> AUTH[Firebase Authentication]
    UI --> DEMO[Isolated Demo Data fixtures]
    UI <-->|Central API client and TanStack Query| API[Render: FastAPI and Uvicorn]
    API --> AUTH
    API --> GUARD[Verify UID, ownership, revision and limits]
    GUARD <--> DB[(Cloud Firestore)]
    GUARD --> JOB[Firestore-backed leased analysis jobs]
    JOB --> LG[LangGraph and Pydantic validators]
    LG <-->|OpenAI-compatible SDK| GPU[NVIDIA Nemotron]
    LG -->|Publish validated revision| DB
    DB --> APPROVE[Approved brief version and analysis snapshot]
    APPROVE --> DOC[Graph and SRS services]
    DOC --> DB
    UI --> VIEWS[Tiptap brief, React Flow graph and print views]
```

Zustand owns transient UI such as selected filters and expanded cards. TanStack Query owns server state. Lucide provides icons. Firebase replaces a relational store in this design, so SQLAlchemy and Alembic are unnecessary.

## 3. Proposed repository

```text
docs/                       Architecture, workflow, evaluation and deployment
frontend/
  src/
    app/                    Routes, providers and shell
    api/                    Authenticated client and OpenAPI-generated types
    components/             Shared controls and document primitives
    features/               Intake, conflicts, specification, questions,
                            responses, brief, versions, graph, SRS, demo
    stores/                 Local UI state
    styles/                 Tailwind tokens and print styles
  e2e/                      Playwright
backend/
  app/
    api/                    FastAPI routes and dependencies
    schemas/                Pydantic API and agent contracts
    services/               Project, analysis jobs, approvals and documents
    repositories/           Owner-scoped Firestore access
    ai/
      agents/               Four separate agent modules
      prompts/              Four system prompts
      graph.py
      provider.py
      validators.py
  tests/                    Pytest, fixtures and live evaluation runner
firebase/                   Rules and emulator tests
firebase.json               Emulator and rules config
netlify.toml
render.yaml
.github/workflows/          Build, test and contract checks
```

## 4. Frontend and backend data flow

1. Guests can load or reset Neighbourhood Market and a conflict fixture. Demo actions use an isolated sandbox with clear fixture labels. Live analysis of arbitrary text requires a signed-in account in this proposal. Firebase handles sign-up, login, token refresh and logout. The API derives identity from the verified bearer token.
2. The freelancer pastes or edits source text or imports a supported document. Start with plain UTF-8 text import, preserve the original captured text and show the extraction result before submission. Store revisions rather than overwriting the evidence underlying earlier runs. Disclose external AI processing before live submission.
3. The API validates input, ownership and expected project revision. Analysis submission creates an idempotent job and returns 202. A worker claims a bounded lease, snapshots source and client response revisions, and records actual stage transitions. The frontend polls for progress and retains drafts on failure. Expired leases can be reclaimed. A stale run can retain its audit result, while publication requires the expected revision to still be current.
4. A blocking result exposes the conflict and exact evidence while withholding the current Specification and approval. The freelancer records the client's answer. The backend appends it with a conflict ID and reruns extraction and skepticism. Only validated resolution advances the pipeline. A failed or unclear reply remains available as evidence and leaves the conflict open.
5. Successful analysis publishes a validated revision. Requirements, quotes, questions, recommendations, deliverables and issue indicators resolve against that same revision. Checklist completion is distinct from confirmed scope. Recommendation review persists independently. Only evidence from the client can support promotion to confirmed scope. Question answers can be added, edited or removed, and submission starts a fresh run. Match stable IDs against previously validated evidence and intent. Retire uncertain matches rather than silently repurposing IDs.
6. Generate the 12-section brief from supported scope, with “To be confirmed” in unresolved sections. Store validated Tiptap JSON and source-revision references. Manual edits change the document and create versions. Re-analysis preserves the prior brief and creates a new draft on successful completion. Use an explicit approval transaction tied to the current brief version and analysis revision. A conflict, edit, restore or new analysis makes approval of the active baseline stale. A failed re-analysis preserves previous versions for review.
7. Generate graph and SRS against the approved version and linked structured evidence. The graph contains supported parent/sub-feature and dependency relationships with stable IDs and evidence references. Render selectable nodes with pan, zoom and print/export. Generate the nine-section SRS with traceable FR/NFR IDs and open assumptions, including acceptance criteria only to the degree supported. Browser Print exports the brief and SRS. Restore appends a new version, and comparison uses the immutable snapshots.

## 5. LangGraph design

```mermaid
flowchart LR
    SRC[Immutable source and client replies] --> E[Extractor]
    E --> S[Skeptic]
    S --> V[Validate evidence and contradictions]
    V -->|Blocking conflict| H[Save conflicts and wait for client reply]
    H -->|New source revision and job| SRC
    V -->|Clear| G[Gap Finder]
    G --> R[Recommendation Agent]
    R --> P[Validate and publish specification]
    V -->|Invalid after bounded retry| X[Typed job failure]
    P -->|Invalid after bounded retry| X
```

| Node | Input | Validated output |
| --- | --- | --- |
| Extractor | Original text and attributable client updates | `Extraction` with project facts, requirements, sub-features and evidence refs. Extracts explicit goals, pages, functionality, non-functional needs, constraints, dates, responsibilities and deliverables. |
| Skeptic | Extraction and the same source snapshots | `Review` with per-ID assessments and contradiction pairs. Detects unsupported or vague claims and allows downgrades. Categories cover function, scope, deadline, responsibility, data/privacy and performance/availability. |
| Gap Finder | Reviewed extraction and open decisions | `GapAnalysis` with missing or unclear decisions, issue explanations, priorities, questions and supported deliverables. A missing item has no invented quotation. |
| Recommendation Agent | Objective, reviewed requirements and gaps | `RecommendationSet` with linked requirement IDs, title, explanation, rationale, benefits and trade-offs. Initial state is Proposed. Server-owned review states are Considered, Modified, Rejected and Confirmed by client. |

Each node has a separate prompt, typed input and output, bounded timeout and validation. Quote validation checks literal substring, source ID and offsets against immutable text. Validate enum and ID membership, distinct evidence in conflict pairs and same-scope comparisons. Deterministic checks can flag mutually exclusive explicit dates or obligations when scope and timing align. Semantic support, ambiguity and supersession still require judgment. NVIDIA lists the requested model and compatible endpoint and marks structured output unsupported, so request JSON text, parse only final content, validate with Pydantic and permit one bounded correction attempt. Record only operational metadata in logs. Keep base URL, key and model in backend environment configuration. [NVIDIA model documentation](https://build.nvidia.com/nvidia/nemotron-3-ultra-550b-a55b)

Part 6 and the Stage 2 wording differ on when the third agent runs. The proposed implementation uses Part 6's explicit gate. Gap Finder and Recommendation Agent run after blocking contradictions clear.

## 6. Firebase identity and data model

| Path | Data |
| --- | --- |
| `users/{uid}` | Profile and timestamps keyed to Firebase Auth UID |
| `projects/{projectId}` | Immutable owner UID, title, lifecycle and current source, analysis, brief and approval pointers |
| `projects/{id}/sources/{rev}` | Immutable original request or client update, author role, origin and timestamps |
| `projects/{id}/responses/{id}/revisions/{rev}` | Immutable answer edits and deletion markers scoped to question or conflict |
| `projects/{id}/runs/{run}` | Status, stage, lease, attempt, input references, failure code and timing |
| `projects/{id}/analyses/{rev}/{collection}/{id}` | Requirements, evidence, contradictions, questions, recommendations, deliverables and relationships |
| `projects/{id}/checklist/{id}`, `recommendationReviews/{id}` under the same project | Mutable completion and review records keyed by validated IDs with revision provenance |
| `projects/{id}/briefs/{briefId}/versions/{version}` | Immutable document, version number, change summary, origin, source/analysis refs and optional restoration source |
| `projects/{id}/approvals/{id}`, `artifacts/{id}` under the same project | Approval events plus version-scoped graph and SRS results |

Keep lists and document bodies bounded and paginate history. Publish pointers only after all revision records are written. Use transactions for revision checks, version allocation and approval. FastAPI enforces project ownership on every project-scoped read and mutation, including lookups by brief and run ID. Deny direct browser database writes and limit any intentional owner reads with nested rules. The Admin SDK bypasses Firestore rules, which makes API authorization a separate Emulator test target. Constrain server IAM and keep Firebase service credentials on Render. [Firestore rules structure](https://firebase.google.com/docs/firestore/security/rules-structure)

## 7. API contract plan

All paths below except health use `/api/v1`. Preserve the master brief's endpoint names. Types and route error examples will be published through FastAPI OpenAPI and consumed through the central frontend API client.

| Endpoints | Contract |
| --- | --- |
| `GET /health` | Public service status with no configuration details. |
| `POST/GET /projects`, `GET /projects/{project_id}` | Create, list and fetch owner projects. Propose `PATCH /projects/{project_id}` for revision-checked source edits. |
| `POST /analyze`, `POST /contradictions/resolve`, `POST /client-responses/reanalyze` | Submit project/revision, optional targeted client clarification and idempotency key. Return `202` plus run ID. |
| `GET /analysis-runs/{run_id}` | Proposed status endpoint returns real stage, typed result, and conflict or Specification references. |
| `POST /client-responses` | Persist question-linked changes, including explicit removal, using the current revision. |
| `GET /specification/{project_id}` | Return validated revision with requirements, evidence, questions, checklist, recommendations and intelligence, or a blocked state. Add scoped PATCH routes for checklist and recommendation review. |
| `POST /brief/generate`, `PATCH /brief/{brief_id}`, `POST /brief/{brief_id}/refine`, `POST /brief/{brief_id}/approve` | Generate from validated analysis with no blocking conflicts, save checked Tiptap content, enqueue re-analysis from a client update, and approve the exact current version. Add a brief GET route for reload. |
| `GET /brief/{brief_id}/versions`, `POST /brief/{brief_id}/versions/restore` | Paginated immutable previews with version fetch for compare, and append-only restore with expected current version. |
| `POST /dependency-graph/generate`, `GET /dependency-graph/{project_id}`, `POST /srs/generate`, `GET /srs/{project_id}` | Generate or retrieve version-bound artifacts. Require active approval on reads and writes. |

Use `analysis_running`, `contradiction_detected`, `clarification_required` and `analysis_completed` for workflow states. Surface `invalid_agent_output`, `model_unavailable`, `authentication_required` and `permission_denied` with actionable copy. Use 409 for stale revision or an unmet workflow gate, 413 for oversized input, 422 for invalid request shapes and 429 for throttling. Apply strict origin CORS, request limits, bounded retries and timeouts, safe logging and per-identity rate limits.

## 8. GitHub and ownership

Use one repository under the user's GitHub account. Start each approved phase from current `main` on a named `feature/phase-<number>-<name>` branch. Each contributor commits and pushes their own actual work, with descriptive messages, then opens a PR for the other contributor's review. Use genuine co-authorship only. Confirm Anne's GitHub handle and invite her as collaborator once the repository is identified. Keep branch and PR reviews aligned to actual ownership.

The current workspace has no Git metadata and no remote. The supplied brief contains no repository URL or Anne handle. Local manifests contain pre-existing helper dependencies and no BriefReady app scaffold. GitHub history, collaboration settings, commits and pushes therefore remain pending. Proposed Phase 0 commit after establishing the correct checkout is `docs: define BriefReady product and AI architecture`. Anne owns her own architecture review and documentation commit.

## 9. Phase checklist

| Phase | User ownership | Anne ownership | Exit check |
| --- | --- | --- | --- |
| 0 Architecture | Review product, design and AI architecture | Review Firebase and API model | Review this proposal and approve Phase 1 |
| 1 Frontend foundation | React shell, routes, intake and responsive tokens | Review component data and integration contract | Build and desktop/narrow keyboard walkthrough |
| 2 Backend and auth | Demo, login and project access UI | FastAPI, auth, Firestore, rules and deployment foundation | Emulator identity/ownership and project reload |
| 3 AI and NVIDIA | Provider, four agents, prompts and validators | Protected job APIs, timeouts and error handling | Node tests, graph tests and credentialed smoke run |
| 4 Contradictions | Gate, categories and clarification UI | Conflict and clarification persistence | Resolved and unresolved cases with backend gate |
| 5 Specification | Cards, questions, replies, recommendations and checklist | Revision-bound persistence and re-analysis APIs | Evaluate evidence, status, scopes and edits end to end |
| 6 Project brief | Tiptap, copy/print, refine and approval UI | Brief versions and approval transactions | Save/cancel, print preview and active approval checks |
| 7 Graph | React Flow layout, selection and export | Graph model and persistence | Preapproval rejection and supported edges only |
| 8 SRS | SRS rules, viewer and export | Versioned SRS endpoints | IDs trace to evidence, approved changes regenerate |
| 9 History | Preview, compare and restore interactions | History query and append-only restore integrity | Restore retains current and previous snapshots |
| 10 Integration | Playwright, live AI evaluation and UI fixes | Pytest, Emulator tests and deployment | Public judge workflow in a clean browser |

Test and push each approved phase before the next checkpoint. Report changed files, contributors, checks, commit hashes, remaining work and the next phase, then wait for approval.

## 10. Risks, limitations and dependencies

- **Provider and cost.** Test the exact NVIDIA endpoint with the team's credentials. Budget request and output limits and establish acceptable timeout and quota behavior. Validate provider JSON locally and preserve the user's draft on provider failure.
- **Semantic accuracy.** Exact text can still be weak evidence for an interpretation. Use approximately 20 labelled requests spanning normal, vague, missing pages, dates, responsibilities, privacy, acceptance and both effective and ineffective clarification. Report quote accuracy, status/priority judgments, conflict detection and false positives, and recommendation provenance.
- **Concurrency.** Test duplicate submit, interrupted worker, stale result, conflicting edits and restore during analysis. Validate the proposed Firestore lease and worker setup on the selected Render plan before promising job durability.
- **Privacy and ingestion.** Treat documents and replies as untrusted data in prompts. Preserve offsets during supported text extraction and constrain upload size and MIME handling. Treat PDF/DOCX support as a pending scope decision. Confirm client data handling terms and retention expectations before live processing.
- **Deployment.** Requires GitHub repository access, Anne's handle, Firebase projects and service identity, NVIDIA API access, Netlify and Render accounts, authorized Firebase domains and allowed API origins. Run Emulator rules and API isolation tests, and verify the public app from a clean browser.
- **Demo access.** Proposed guest fixtures keep the judge walkthrough available without registration. If unauthenticated arbitrary live requests are required, approve a scoped guest quota and expiration model before implementation.

## Checkpoint

Phase 0 added this local report and reviewed the HTML source and isolated Chromium render. Only Codex contributed to this report. There is no application build or automated product test yet. GitHub verification, commit, push, PR and Anne's review remain pending. Phase 1 is the frontend foundation and begins after approval.

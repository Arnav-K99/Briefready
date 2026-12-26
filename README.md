# BriefReady

BriefReady helps freelancers and project teams turn an informal client request into a specification they can review and an approved Project Brief they can work from. It surfaces conflicting instructions early, asks the client for missing decisions, and keeps each confirmed requirement tied to the material that supports it.

[Open the live app](https://briefready-arnav-k99.netlify.app/) · [GitHub Actions](https://github.com/Arnav-K99/Briefready/actions/workflows/integration.yml)


## Try it

1. Open the live app and start a new project.
2. Start a **New project** and paste a client request. You can attach up to three plain-text `.txt` files, each up to 64 KiB. Review the source material and save the project.
3. Start analysis. If BriefReady finds a blocking contradiction, review the quoted statements, record the client’s clarification, and recheck the saved answers.
4. Review the **Specification**. Open any Confirmed, Unclear, or Missing item to inspect its evidence, question, or recommendation. Save client responses and re-analyse when you have new information.
5. Generate the **Project Brief**, edit the draft, and approve it when the scope is ready. You can copy or print the brief.

Here’s a fictional request to use in the walkthrough:

> We need a website for a neighbourhood market. Visitors should be able to browse vendor listings on their phones. Visitors must sign in to see vendor listings, but the listings must also be public without sign-in. The client will provide vendor names and photos.

Saved projects are available in the browser profile where you created them. For new visitors, clearing site storage removes access to that workspace.

## What the app does

| Area | How it works |
| --- | --- |
| **Intake and saved projects** | Saves the original request and supporting text. Signed-in users can reopen, rename, or delete their own saved projects. |
| **Contradiction review** | Shows conflicting source statements and asks for a client decision. Blocking conflicts pause the workflow before the Specification. Saved clarifications can be rechecked together. |
| **Specification** | Groups items into Confirmed, Unclear, and Missing. The first completed analysis aims to list at least seven review items. If the source is sparse, additional items are open decisions for the client. Re-analysis has no minimum and can reflect additions or removals in client scope. |
| **Required decisions** | Checks for Target Audience and Project Scope and asks about either topic when it is unresolved. Confirmed answers carry into newly generated briefs. |
| **Client questions and recommendations** | Users can copy questions, save answers, and accept, modify, reject, or copy concrete recommendations. If no practical recommendation is supported, the question stays open. |
| **Deliverables Checklist** | Lists confirmed functional features by name. The list updates when a confirmation saves and appears in newly generated Project Briefs. |
| **Project Brief** | Builds an editable brief from the reviewed specification. Users can approve it or return it for clarification, and can copy or print the document. |

## How the pieces fit together

```mermaid
flowchart LR
    User[Client request and supporting text] --> UI[React workspace]
    UI -->|Email and password| Auth[Firebase Authentication]
    UI -->|Firebase ID token| API[FastAPI]
    API -->|Projects, decisions, and briefs| DB[(Cloud Firestore)]
    API --> Worker[Analysis worker]
    Worker --> Extractor[Extractor]
    Extractor --> Skeptic[Skeptic]
    Skeptic --> Gate{Blocking contradiction?}
    Gate -->|Yes| Clarification[Record client clarification]
    Clarification --> UI
    Gate -->|No| Gaps[Gap Finder]
    Gaps --> Recommendations[Recommendation Agent]
    Recommendations -->|Validated result| API
    API -->|Specification and brief| UI
```

- **Frontend.** React, TypeScript, Vite, React Router, and TanStack Query. Netlify serves the workspace and its direct URLs.
- **Backend.** Python and FastAPI on Render. The API verifies Firebase ID tokens and checks project ownership. Analysis jobs run in a background worker, and the frontend polls for progress and results.
- **Authentication and storage.** Firebase Authentication creates a persistent anonymous session for new visitors. The API verifies the Firebase ID token and scopes all project access to its owner. Cloud Firestore stores saved projects, the original source text, analysis results, client responses, and briefs. Firestore rules and API ownership checks control access.
- **Analysis and documents.** LangGraph coordinates the four agents. Pydantic checks the structure of each response, and domain validation checks references and exact source excerpts. The backend assembles the brief from the reviewed analysis and saved decisions.

### The four agents

| Agent | Output |
| --- | --- |
| **Extractor** | Structured requirements with supporting quotes from the supplied material. |
| **Skeptic** | Contradictions and issues that affect how requirements can be confirmed. |
| **Gap Finder** | Missing or unclear decisions, phrased as questions for the client. |
| **Recommendation Agent** | Concrete options with rationale, benefits, and trade-offs. |

Re-analysis reuses the original material and saved client responses. The application tries to preserve confirmed decisions and unrelated open questions when new answers arrive. An answer that changes scope can change what appears in the next Specification.

## Models and inference configuration

| Provider | Default model | Backend key | Supported role |
| --- | --- | --- | --- |
| Groq | `openai/gpt-oss-120b` | `GROQ_API_KEY` | Primary when `AI_PROVIDER=groq`. |
| NVIDIA | `nvidia/nemotron-3-ultra-550b-a55b` | `NVIDIA_API_KEY` | Standalone primary or Groq fallback. |
| Google Gemini | `gemini-3.1-flash-lite` | `GEMINI_API_KEY` | Optional alternative Groq fallback. |

Set `GROQ_FALLBACK=nvidia`, `gemini`, or `none` when using Groq. With a fallback configured, an eligible rate limit, timeout, or connection failure can switch an individual call to that provider. The application uses one key per configured provider. Keys and model overrides belong in the backend environment. The Firebase web configuration belongs in the frontend build.

Provider output is validated before it becomes a saved analysis. When validation fails, the application can request a correction. An inference failure leaves the project and saved client responses available for retry.

## Run locally

Use Node.js 22, Python 3.12, and a JDK compatible with the Firebase CLI. Run the commands from the repository root.

```sh
python3.12 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements-dev.txt
npm ci --prefix frontend
npm install -g firebase-tools@15.39.0
```

Start the emulators in one terminal:

```sh
firebase emulators:start --project demo-briefready --only auth,firestore
```

Start FastAPI in a second terminal:

```sh
cd backend
set -a
. ./.env.example
if [ -f .env ]; then . ./.env; fi
set +a
.venv/bin/uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000 --no-access-log
```

To enable live inference locally, create a git-ignored `backend/.env` and set `AI_PROVIDER` and the corresponding provider key. For Groq with NVIDIA fallback, set `AI_PROVIDER=groq`, `GROQ_FALLBACK=nvidia`, and both provider keys. Load only synthetic client requests when testing a hosted provider.

For provider zero data retention, enable ZDR in [Groq Data Controls](https://console.groq.com/settings/data-controls) for the organization that owns the key. Set `AI_PROVIDER=groq-zdr`, `GROQ_ZDR_CONFIRMED=true`, and `GROQ_API_KEY` in the backend environment, then set `VITE_ANALYSIS_PROVIDER=groq-zdr` in the frontend environment. The confirmation variable attests to the Groq setting. This mode sends inference requests exclusively to Groq. Saved projects and analysis results remain in Firestore.

Start the frontend in a third terminal:

```sh
cd frontend
test -f .env.local || cp .env.example .env.local
npm run dev
```

Open [the local Vite app](http://127.0.0.1:5173/) or [the API documentation](http://127.0.0.1:8000/docs). The example environment points to the local Firebase emulators. See the [local runbook](docs/phase-2-local.md#run-all-three-services) for emulator behavior and troubleshooting.

## Tests and deployment

Run the integration suite from the repository root:

```sh
(cd frontend && npx playwright install chromium)
bash scripts/check-integration.sh
```

The script starts Firebase Auth and Firestore emulators, runs backend tests, and exercises the browser workflow in Chromium with scripted analysis results. The integration suite requires no hosted inference keys. GitHub Actions runs it on pushes to `main` and on pull requests.

For hosting, configure the Firebase web app values and API origin in Netlify. Configure Firebase Admin credentials, allowed origins, and the chosen provider credentials in Render. Use [the release runbook](docs/phase-10-release.md) with [netlify.toml](netlify.toml), [render.yaml](render.yaml), and [the Firestore rules](firebase/firestore.rules). Keep emulator host values local.

The repository also includes brief version management, a Dependency Graph, and an SRS viewer with PDF export. These are available in builds with `VITE_ROUND_3_FEATURES=true`. The public Round 2 interface focuses on intake through Project Brief approval.

## Known limitations

- Re-analysis can take longer because the agents make separate model calls and pass context between stages. That can increase token usage and make provider limits easier to hit. A rate limit or timeout may require a retry.
- Unsaved intake drafts are held in the tab. Save a project before closing or refreshing the page.
- Supporting documents currently use plain text. Convert PDF or Word notes to `.txt` before attaching them.
- AI-generated requirements and recommendations still need client or reviewer confirmation before they become part of the agreed scope.

## Repository guide

| Path | Contents |
| --- | --- |
| [frontend/](frontend/) | React workspace, authentication UI, project views, and Playwright tests |
| [backend/app/](backend/app/) | FastAPI routes, analysis worker, agent orchestration, and document generation |
| [backend/tests/](backend/tests/) | API, analysis, and Firebase Emulator tests |
| [firebase/](firebase/) | Firestore security rules |
| [scripts/](scripts/) | Local integration runner |
| [docs/](docs/) | [Architecture](docs/phase-0-architecture.md), implementation notes, and [release runbook](docs/phase-10-release.md) |

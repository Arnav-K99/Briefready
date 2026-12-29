# BriefReady

BriefReady helps freelancers and small teams turn a client message into requirements they can review and a Project Brief they can approve. It shows the evidence behind confirmed requirements, flags conflicting instructions, and gives the client specific questions to answer before work begins.

**[Open the live workspace](https://briefready-workspace-five.vercel.app/)** · [Explore the Neighbourhood Market demo](https://briefready-workspace-five.vercel.app/demo/market) · [Integration checks](https://github.com/Arnav-K99/Briefready/actions/workflows/integration.yml)

## Try it for the first time

The hosted workspace opens without a sign-up form. Start with the [read-only demo](https://briefready-workspace-five.vercel.app/demo/market) to see the workflow with sample data, or run through the steps below with your own **fictional** request. Projects are stored in Firestore under the anonymous session saved in your browser. You can reopen them from the same browser profile. A different profile or an incognito window starts its own workspace. An expiring client link gives access to the questions for that project.

1. Open **New project**. Paste a client request or choose **Neighbourhood Market** under **Try a sample request**. You can attach up to three `.txt` files of up to 64 KiB each. Click **Review request**. If you loaded a sample, click **Use as my request** to save it as a project. Give the project a unique name and click **Save project**.
2. Review the processing checkbox, check it, and select **Start analysis**. If BriefReady finds conflicting instructions, read the two quoted statements, enter the client's decision, and select **Recheck saved clarifications**.
3. Open **Specification**. Expand a requirement to see its evidence. **Confirmed** items contribute to the scope. **Unclear** items need a decision, and **Missing** items need information. The **Deliverables checklist** lists confirmed functional features and pages.
4. Open **Client questions**. Use **Record response** if you already know the answer, or use **Create a private link**. Pick an end date, click **Done**, create the link, and send it to the client. The client opens it without an account, answers the questions, and selects **Send answers**. BriefReady saves the answers and queues re-analysis when available. If you enter the answers yourself, choose **Re-analyse responses** in **Client responses**.
5. Open **Project brief** and select **Generate project brief**. Review and edit the draft, then click **Approve project brief** when it reflects the agreed scope. Use **Previous versions** to preview or compare drafts, or restore one as a new draft. You can also copy or print the brief.
6. Open **SRS** to generate the Software Requirements Specification, and **Dependency Graph** to map confirmed features and explicit prerequisites. Both use the approved brief's source analysis. Use **Full map** to expand the graph. Open **Saved projects** to return to your project later.

**How it works** in the sidebar shows each step with screenshots. If analysis fails, check the message and retry from the project. The saved request and responses stay available. Save before leaving the intake page if you want to keep the draft.

## Final Round 3 features

These are the three improvements named in the Round 2 submission.

| Improvement | What you can do |
| --- | --- |
| **Dependency Graph** | See confirmed requirements and their sub-features, inspect source evidence, and follow explicit prerequisite arrows. Search or focus a feature, zoom, use the minimap, or see the full map. Grouping connections show which sub-features belong together. |
| **Software Requirements Specification (SRS)** | Generate a structured document with a cover, contents, revision history, expanded requirements, verification guidance and references. Review open decisions separately from approved scope. Copy the document or print it to PDF. |
| **Brief Version Management** | Preview and compare saved snapshots, review approval history, and restore an older version as a new draft. SRS and graph artifacts are saved against the approved brief version and source analysis. |

Round 3 also completed the private client review flow, numbered responses and submission receipts, and re-analysis from saved answers. Saved projects gained search, date filters, sorting, duplicate-name checks, and an inline delete confirmation. The workspace now has light and dark themes, agent progress states, copy and submit feedback, and a ten-step walkthrough.

## Run locally from a fresh clone

Use **Node.js 22.12 or later in the 22.x line**, **Python 3.12**, **Java 21** and Git. The integration workflow uses Firebase CLI 15.39.0. Run these commands in a POSIX-compatible shell, such as Bash, Zsh, or WSL.

```sh
git clone https://github.com/Arnav-K99/Briefready.git
cd Briefready

python3.12 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements-dev.txt
npm ci --prefix frontend
npm install -g firebase-tools@15.39.0
```

The following three terminals assume your current directory is the repository root. This setup uses local Firebase emulators. You can save and reopen projects, try the read-only demo, and use the scripted test journey without cloud credentials or an AI key.

### Terminal 1 · Firebase emulators

```sh
firebase emulators:start --project demo-briefready --only auth,firestore
```

Wait for the Auth and Firestore emulators to start on ports **9099** and **8080**.

### Terminal 2 · API and local test model

```sh
cd backend
set -a
. ./.env.example
set +a
.venv/bin/python -m uvicorn --app-dir tests phase7_harness:factory --factory --host 127.0.0.1 --port 8000
```

The local test model is meant for the exact synthetic request below. The [API health endpoint](http://127.0.0.1:8000/health) should return `{"status":"ok"}`.

### Terminal 3 · Browser workspace

```sh
cd frontend
test -f .env.local || cp .env.example .env.local
VITE_SCRIPTED_ANALYSIS=true VITE_CLIENT_LINKS_ENABLED=true npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Open **[http://127.0.0.1:5173/](http://127.0.0.1:5173/)** and paste this as a new request to exercise the scripted workflow:

> Build a vendor directory. Deliver an accessible vendor listing. Include a contact page. Build a vendor profile with a Photo gallery. Vendor profile depends on Vendor directory.

Save it, start analysis, approve the brief, and generate the graph and SRS. The sample should show a prerequisite from Vendor directory to Vendor profile. To browse a finished example without starting an analysis, open the [local read-only demo](http://127.0.0.1:5173/demo/market).

### Use Groq for your own requests

To run live inference instead of the test model, enable Zero Data Retention (ZDR) in [Groq Data Controls](https://console.groq.com/settings/data-controls) for the organization that owns your key. Create `backend/.env` with these server settings. Keep this file out of Git.

```sh
AI_PROVIDER=groq-zdr
GROQ_ZDR_CONFIRMED=true
GROQ_API_KEY=your_groq_key
```

Stop the test API in Terminal 2 and, from `backend/`, start the regular API with the local defaults and your overrides:

```sh
set -a
. ./.env.example
. ./.env
set +a
.venv/bin/python -m uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000
```

In Terminal 3, restart Vite from `frontend/` with the matching provider label:

```sh
VITE_ANALYSIS_PROVIDER=groq-zdr VITE_CLIENT_LINKS_ENABLED=true npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

The ZDR profile sends inference requests to Groq only. The ZDR setting applies to the AI provider. BriefReady still stores saved project data in Firestore, or in the Firestore emulator during local development. Locally generated client links point to the local server. For a link that another device can open, use the hosted workspace.

## Architecture and deployment

- **Vercel** serves the [workspace](https://briefready-workspace-five.vercel.app/) and the separate [client review page](https://briefready-client-brown.vercel.app/client). The client review page opens a form when reached through a generated link.
- **Render** runs the Python/FastAPI API. The frontends proxy their API requests to it. Server credentials and inference keys stay on Render.
- **Firebase Authentication** creates anonymous sessions for the hosted workspace. **Cloud Firestore** persists projects, analyses, responses, version snapshots, approvals and generated artifacts. The API enforces sharing and access rules.
- **LangGraph** runs four stages in order. Extractor finds supported requirements, Skeptic checks contradictions and ambiguity, Gap Finder asks about missing decisions, and Recommendation proposes options. Pydantic and source-evidence checks validate outputs before they enter the workspace.
- **React, TypeScript and Vite** power the frontend. React Router handles navigation, TanStack Query handles server state, and React Flow and Dagre render and arrange graph nodes.

## Run the tests

Stop any local emulators started above before running the integration script. It starts its own Auth and Firestore emulators and runs backend tests and Chromium workflows against the scripted model. Run this from the repository root:

```sh
(cd frontend && npx playwright install chromium)
bash scripts/check-integration.sh
```

The same [GitHub Integration workflow](https://github.com/Arnav-K99/Briefready/actions/workflows/integration.yml) runs on pushes to `main` and pull requests. It covers input validation, persistence, contradiction review, brief approval and restore, and graph and SRS generation. Hosted inference tests require separate opt-in and credentials.

## Repository guide

| Path | Contents |
| --- | --- |
| [frontend/](frontend/) | React workspace, client form, graph, document views and Playwright tests |
| [backend/app/](backend/app/) | FastAPI routes, background analysis, agents, storage and document generation |
| [backend/tests/](backend/tests/) | Pytest suites and the key-free scripted test model |
| [firebase/](firebase/) | Firestore rules |
| [scripts/check-integration.sh](scripts/check-integration.sh) | Emulator and browser integration runner |
| [docs/](docs/) | Architecture and feature implementation notes |

# Integration checks

[Integration](integration.yml) runs on pull requests and pushes to main. The job uses Node 22, Python 3.12, Java 21, Firebase CLI 15.39.0 and Chromium.

The [runner](../../scripts/check-integration.sh) starts local Auth and Firestore emulators, runs Pytest, then starts the API on port 8012. Playwright exercises the workspace in Chromium with a scripted model. One browser worker prevents concurrent tests from competing for Firestore transaction locks.

## Reproduce a run

Follow the [setup instructions](../../README.md#run-locally-from-a-fresh-clone), install Chromium with `npx playwright install chromium` from the frontend directory and stop any running emulators. From the repository root, run `bash scripts/check-integration.sh`.

The browser suite uses manual client response entry. For a private-link release check, create a link from a sample project, open it in a separate browser and verify that the submitted answer appears in Client responses. Live inference checks require separate credentials.

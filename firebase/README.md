# Firestore access

The [rules](firestore.rules) govern direct Firestore client access. A signed-in user can read their own user record and projects whose owner_uid matches their Firebase UID. A direct project list query must constrain owner_uid to that UID. The rules grant no client writes or direct access to analysis runs, briefs or generated documents.

The workspace uses Firebase anonymous authentication. The browser retains its session and the API verifies the token. The backend uses the Admin SDK, so it performs its own ownership checks. An old shared flag does not grant access to another browser. Private client links use a separate API that checks the token and expiry.

## Check isolation locally

Run the [Integration suite](../scripts/check-integration.sh) with the repository's [emulator configuration](../firebase.json). The [ownership tests](../backend/tests/test_emulator.py) check direct Firestore access, project APIs and older shared records. A second user should receive an empty project list and a 404 for another user's project URL.

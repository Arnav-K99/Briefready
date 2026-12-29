# Round 3 release

The [workspace](https://briefready-workspace-five.vercel.app/) uses an anonymous browser session. The [read-only demo](https://briefready-workspace-five.vercel.app/demo/market) provides a finished example. For a fresh project, follow the [first-use guide](../README.md#try-it-for-the-first-time).

## Verify the three commitments

1. Approve a Project Brief and open Dependency Graph. Select a feature to inspect the source evidence and distinguish prerequisites from sub-feature grouping.
2. Generate the SRS from the approved brief. Check the numbered requirement index against the references in the document. Open Unresolved Decisions to review outstanding questions.
3. Edit a brief and open Previous versions. Compare two versions, restore an earlier one as a new draft and refresh. Verify that both earlier versions remain available.

## Release checks

Use the same browser profile to reopen saved projects. A different profile should start with its own list. Clearing site data removes the anonymous session needed to access earlier projects.

The [release integration run](https://github.com/Arnav-K99/Briefready/actions/runs/52574938471) passed 89 backend tests and 24 browser tests. It skipped 22 optional provider checks and evaluations. See the [workflow guide](../.github/workflows/README.md) for local reproduction.

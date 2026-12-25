# imgbuild (#2930) decisions

Block MC-16450..16459, assigned by lane A. Lane A folds these into Maintainer-Context.

### MC-16450 — A failed server image publish for a release tag opens a GitHub issue, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2930. Offered "Open a GitHub issue (Recommended)" and "GitHub's own email only", the maintainer chose the first: a small extra job files "Server image for <tag> was not published" with a link to the run. Only that job gets permission to write issues, and it runs only for release tags.
- Stated in the question, for both options: the build step gets a much shorter time limit and ends as "failed", not "cancelled".

### MC-16451 — Pull requests build and start the arm64 server image only when Docker files change, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2930. Offered "Only when Docker files change (Recommended)", "On every PR that builds the image", "Not in this ticket, build later" and "Never / not wanted", the maintainer chose the first: a separate workflow builds and starts arm64 without publishing, for pull requests that change the Dockerfile, `.dockerignore`, the dependency files or the publish workflow. Ordinary code pull requests keep the amd64 check only.

### MC-16452 — Publishing the server image does not start the arm64 image first; the pull request check covers it, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2930. Offered "No, the PR check is enough (Recommended)" and "Yes, block the publish", the maintainer chose the first: the publish job only builds and pushes, so an emulation failure in a start test cannot hold back a release.
- Stated in the question: every release pull request runs the arm64 check, because the version bump changes `package.json`. Accepted with it: an arm64 image that broke between the release pull request and the tag would be published.

### MC-16453 — Only a pushed version tag publishes the server image; the manual run is removed, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2930. Offered "Remove it (Recommended)" and "Keep it, test run by default", the maintainer chose the first: `docker-publish.yml` loses its "Run workflow" button, which pushed a public image at once. A failed release is recovered with GitHub's "Re-run failed jobs"; test builds use the separate check that does not publish.

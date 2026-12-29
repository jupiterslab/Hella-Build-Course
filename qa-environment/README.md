# Hella Build QA Environment

This folder documents the no-additional-hosting-cost QA environment for Hella Build.

## What this is

A repository-based QA workspace. It is **not** a second hosted Supabase project and does not create a paid Supabase branch. The automated authentication and database-policy tests run against a disposable local Supabase stack in GitHub Actions.

## Safety boundary

- Do not link this QA workflow to the production Supabase project.
- Do not apply candidate QA SQL to the hosted production database.
- Do not use production learner accounts or production learner data in automated tests.
- The workflow starts its own local Supabase instance, applies the baseline setup and candidate recovery-authorization SQL locally, runs auth/RLS and browser learner tests, then stops the local stack.
- Hosted signed-in learner testing remains a separate release gate; local tests do not prove hosted staging behavior.

## Automated checks

The workflow is `.github/workflows/course-qa.yml` and currently runs:

1. Basic JavaScript and course regression tests.
2. Playwright browser regression.
3. Disposable local Supabase authentication, RLS, and authenticated learner journey tests.

Run the workflow from the existing `qa/student-flow-dec19` work branch by pushing a commit or opening/updating its pull request against `main`.

## Release gate

Do not mark Hella Build ready for the official walkthrough until the current commit has successful workflow runs, the results have been reviewed, security findings are resolved or explicitly accepted, and hosted learner behavior has been verified without touching production learner data.

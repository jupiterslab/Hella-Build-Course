# Hella Build: Password Recovery QA

## Incident
A password-recovery email authenticated the student into a course page without presenting a new-password form.

Supabase intentionally creates a recovery session. The application must prompt for a new password using the PASSWORD_RECOVERY auth event and updateUser({ password }). This is a course authentication-flow problem, not by itself evidence of unauthorized access.

## Changes
- login.html now specifies a dedicated recovery redirect in resetPasswordForEmail.
- reset-password.html requires a recovery callback and authenticated session before showing the new-password form, confirms password, updates it, signs out, and tells the student to sign in again.
- app.js redirects legacy recovery callbacks away from course pages, with a temporary recovery-pending navigation guard in the same tab.
- index.html forwards recovery links that land on the public home page.

## Required Supabase dashboard action (not available from current connector)
Go to Auth → URL Configuration for the Hella Build Course project and allow the *exact production address* used by the reset link, currently:
https://jupiterslab.github.io/Hella-Build-Course/reset-password.html?recovery=1

Confirm that Auth's Site URL points to the actual public course homepage and that the recovery email template uses the intended confirmation/redirect URL, not a hardcoded course lesson.

If the course is actually hosted on a custom domain, allow the equivalent exact URL on that domain instead.

## Live test, using a dedicated test account
1. Open the course sign-in page in a private window. Click Forgot password after entering the test address.
2. Check the email: the link must open reset-password.html and display the password fields, not a lesson.
3. Attempt to open a course module **before** updating the password, in the same tab; the app should lead back to the password page.
4. Submit mismatched passwords: verify a helpful error, no mutation.
5. Submit a new, unique strong password: verify success and sign-out.
6. Verify the old password no longer authenticates and the new password does.
7. Return to the lesson after logging in and check worksheet/progress continuity.
8. Request another link and test an expired/used link: verify the error state and clear way to request a fresh link.
9. Repeat using any Supabase dashboard-generated recovery email to verify the configured default Site URL/template.
10. Test desktop, mobile and keyboard navigation. Never paste raw recovery URLs or access tokens into issue comments.

## Verification status
Code changes committed. Live Supabase redirect allowlist/template and the end-to-end email-to-password-change flow remain **unverified** until tested with an actual email and authenticated test account. Source inspection alone is not a security acceptance test.

## Additional security advisor warnings (triage separately)
- public.rls_auto_enable() is a SECURITY DEFINER event-trigger function with EXECUTE available to anon and authenticated roles. Inspect and restrict its EXECUTE privileges if they are not needed; avoid changing the trigger function definition without reviewing dependencies.
- Supabase Auth leaked-password protection is currently disabled; enable through Auth settings when available.
- Several RLS-protected tables have no policies. Determine whether intentionally inaccessible before changing access rules.

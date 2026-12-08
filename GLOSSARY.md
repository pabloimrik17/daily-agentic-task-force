# Repository tooling

The checks this repository runs on its own changes, in the git hooks and in CI.
The language of each plugin lives in that plugin's own glossary; this one covers
the repository itself.

## Language

### Secrets

**Secret scan**:
The check that fails a change when the change, or the history it builds on, adds text matching a credential pattern.
_Avoid_: leak check, gitleaks.

**False positive**:
A Secret scan match that is not a credential, recorded with a reason so the Secret scan skips it. A real credential is never one: it is revoked and becomes a Revoked secret.
_Avoid_: whitelist, allowlist, ignored leak, exception.

**Revoked secret**:
A real credential that stays in history after it was revoked, recorded with its revocation date so the Secret scan skips that one occurrence; the same credential added again fails the Secret scan.
_Avoid_: False positive, ignored leak.

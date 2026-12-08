# Onix: Azure-signed Windows agents

The Windows agent service executables (`MeshService.exe`, `MeshService64.exe`, `MeshServiceARM64.exe`) in the
Onix image are signed with Azure Artifact Signing as **Onix informatika d.o.o. (HR)**, the same signing account
and certificate profile as OnixManagedSqlBackup. Upstream MeshCentral downloads the pinned agent releases
(`agents/agent-defaults.json`) and signs them at start with its self-signed certificate; this fork serves the
publicly trusted copies instead.

## How it works

1. `.github/workflows/onix-docker-postgresql.yml`, job `sign-agents` (GitHub-hosted `windows-2025`,
   environment `meshcentral-signing`, master only): downloads the three files pinned in
   `agents/agent-defaults.json` from their GitHub releases, checks size and SHA-384, signs them through
   GitHub OIDC (no PFX, no client secret), verifies a valid timestamped signature with
   O=Onix informatika d.o.o., C=HR, and writes them to `agents/presigned/` with
   `agents/presigned-agents.json` (signed SHA-256, source release and source SHA-384).
2. Job `build` puts those files into the image, checks the hashes and builds it.
3. At each signing pass, `obj.getPresignedAgent()` in `meshcentral.js` uses the pre-signed copy only when its
   SHA-256 matches and the release file the server would otherwise sign has the recorded source SHA-384.
   It is then served as is and never re-signed; older copies in `meshcentral-data/signedagents` are ignored.
   When an administrator activates another agent release, or a hash does not match, the server signs that
   file itself as upstream does (with a warning for a mismatch).

MeshCmd (`MeshCmd*.exe`) is built at runtime from the service executable and `meshcmd.js`, so the server
still signs it with its own certificate.

Per-group installers keep working: the `.msh` (server, group) is added at download time into the
signature's unauthenticated padding, which leaves the Authenticode signature valid (except on machines
with the `EnableCertPaddingCheck` hardening, as with upstream signed agents).

A file in `meshcentral-data/agents/` still overrides everything, as upstream.

Because `AgentAutoUpdate` is on, the first image with signed agents updates every Windows agent.

## One-time setup

Azure (the app registration behind `AZURE_CLIENT_ID` of the `managed-sql-backup-signing` environment, or a
separate one):

- Federated credential: issuer `https://token.actions.githubusercontent.com`, subject
  `repo:onix-informatika/MeshCentral:environment:meshcentral-signing`, audience `api://AzureADTokenExchange`.
- Role **Artifact Signing Certificate Profile Signer** on the certificate profile (already there when
  reusing the OnixManagedSqlBackup identity and profile).

GitHub, repository `onix-informatika/MeshCentral`:

- Environment `meshcentral-signing`, deployment branches: `master` only.
- Environment variables: `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`,
  `ARTIFACT_SIGNING_ENDPOINT`, `ARTIFACT_SIGNING_ACCOUNT_NAME`, `ARTIFACT_SIGNING_CERTIFICATE_PROFILE`
  (same values as OnixManagedSqlBackup's `managed-sql-backup-signing`).

## Updating agents from upstream

When a merge from upstream changes the pins in `agents/agent-defaults.json`, the next image build signs the
new release files. Never commit `agents/presigned/` or `agents/presigned-agents.json`: they only exist inside
the image.

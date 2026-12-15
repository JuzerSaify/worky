# Signing the Windows installer

Unsigned installers work, but Windows SmartScreen warns people before they run them ("Windows protected your PC"), and some antivirus tools are more suspicious of them. Signing tells Windows who published Worky, so the warning goes away once the signature has built up reputation.

The release workflow (`.github/workflows/build.yml`) is ready for either kind of signing below. It signs only when the secrets exist, and only for builds that publish a release (pushes to `main` and `v*` tags), so branch and pull request builds never see the credentials. With no secrets set, it builds unsigned, as it always has.

Nothing has been bought or set up yet. Pick one option.

## Option 1: Azure Trusted Signing (recommended)

Microsoft's signing service. There is no certificate file to protect, the signing key never leaves Microsoft's hardware, and Windows SmartScreen trusts it from the first release.

What you need:

1. An Azure account with a subscription.
2. A **Trusted Signing account** and an identity validation for the publisher name (your name, or your company's). Microsoft checks the identity before it issues anything. Eligibility (countries, individuals or organisations) and the monthly price change over time; check Microsoft's current Trusted Signing pricing and availability pages before you start.
3. A **certificate profile** (Public Trust) in that account.
4. An app registration (service principal) in Microsoft Entra ID with the **Trusted Signing Certificate Profile Signer** role on the account, and a client secret for it.

Then, in the GitHub repository's **Settings → Secrets and variables → Actions**, add:

| Kind     | Name                   | Value                                                                 |
| -------- | ---------------------- | --------------------------------------------------------------------- |
| Secret   | `AZURE_TENANT_ID`      | The Entra ID tenant ID                                                |
| Secret   | `AZURE_CLIENT_ID`      | The app registration's client ID                                      |
| Secret   | `AZURE_CLIENT_SECRET`  | The app registration's client secret                                  |
| Variable | `AZURE_SIGN_ENDPOINT`  | The account's endpoint, e.g. `https://eus.codesigning.azure.net/`     |
| Variable | `AZURE_SIGN_ACCOUNT`   | The Trusted Signing account name                                      |
| Variable | `AZURE_SIGN_PROFILE`   | The certificate profile name                                          |
| Variable | `AZURE_SIGN_PUBLISHER` | The publisher name exactly as validated (it must match the certificate) |

## Option 2: a code signing certificate

A certificate bought from a certificate authority (an "OV" or "EV" code signing certificate). Since June 2023 these keys must live on a hardware token or a cloud HSM, so most authorities now offer cloud signing rather than a downloadable file; check that the one you choose can export a `.pfx` for CI, or use their cloud signing tool instead (which needs a different workflow step). SmartScreen reputation builds up over the first downloads.

If you have a `.pfx` file:

| Kind   | Name                   | Value                                   |
| ------ | ---------------------- | --------------------------------------- |
| Secret | `WIN_CSC_LINK`         | The `.pfx` file, base64-encoded         |
| Secret | `WIN_CSC_KEY_PASSWORD` | The `.pfx` password                     |

To base64-encode it in PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("worky.pfx")) | Set-Clipboard`.

## Checking it worked

The next release build's summary says which way it was signed. On Windows, right-click the downloaded installer → **Properties** → **Digital Signatures**: it should list the publisher name.

## Keeping it safe

- Signing credentials are only exposed to the Windows job on `main` and `v*` tags. Protect `main` (Settings → Rules) so only reviewed changes reach it.
- Rotate the Azure client secret before it expires, and remove the secrets from GitHub if you stop signing.
- Never commit a certificate or password to the repository.

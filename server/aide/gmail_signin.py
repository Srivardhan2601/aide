"""One-time Gmail sign-in for Aide 2: python -m aide.gmail_signin

Needs the OAuth client file from Google Cloud at data/secrets/credentials.json (how to get it:
aide-backend/GMAIL_SETUP.md). Opens Google's sign-in page and saves data/secrets/token.json.
Both files are private: git-ignored and never in backups. Aide uses Gmail from its next start.
"""
import sys

from .channels.gmail import CREDENTIALS_FILE, SCOPES, SECRETS_DIR, TOKEN_FILE


def main() -> int:
    if not CREDENTIALS_FILE.is_file():
        SECRETS_DIR.mkdir(parents=True, exist_ok=True)
        print(f"Missing {CREDENTIALS_FILE}\nDownload your OAuth client (Desktop app) from Google Cloud and save it "
              "there.\nStep by step: aide-backend/GMAIL_SETUP.md")
        return 1
    from google_auth_oauthlib.flow import InstalledAppFlow

    creds = InstalledAppFlow.from_client_secrets_file(str(CREDENTIALS_FILE), SCOPES).run_local_server(
        port=0, prompt="consent")
    TOKEN_FILE.write_text(creds.to_json(), encoding="utf-8")
    print('Signed in. Now restart Aide: "Stop Aide", then "Aide", in the Start menu.')
    return 0


if __name__ == "__main__":
    sys.exit(main())

# WebSling 2026 — Flask + Google Sheets registration

## Project structure

```text
websling2026/
├── app.py
├── Code.gs
├── requirements.txt
├── .env.example
├── templates/
│   └── index.html
└── static/
    ├── style.css
    └── script.js
```

## 1. Create the Google Sheet

Create a Google spreadsheet. Copy its spreadsheet ID from the URL:

`https://docs.google.com/spreadsheets/d/SPREADSHEET_ID/edit`

Open **Extensions → Apps Script**, replace the editor contents with `Code.gs`, and save.

In Apps Script open **Project Settings → Script Properties** and add:

| Property | Value |
|---|---|
| `SPREADSHEET_ID` | The spreadsheet ID copied above |
| `API_SECRET` | A long random secret (use the same value as `APPS_SCRIPT_API_KEY` in Flask) |

The script creates the `Users` and `Registrations` tabs and their headers automatically on the first valid API request.

## 2. Deploy Apps Script as a Web App

1. Select **Deploy → New deployment**.
2. Choose **Web app** as the deployment type.
3. Set **Execute as** to **Me**.
4. Set **Who has access** to **Anyone**.
5. Deploy and complete Google's authorization prompt.
6. Copy the Web App URL ending in `/exec`. Use this as `APPS_SCRIPT_URL`.
7. If you change `Code.gs` later, create a new version through **Deploy → Manage deployments → Edit → New version → Deploy**.

The Web App must be reachable by your Flask server. The API secret is checked on every POST request. Do not put that secret in browser JavaScript or HTML.

## 3. Run Flask locally

Python 3.10+ recommended.

```bash
python -m venv .venv
# Windows:
.venv\\Scripts\\activate
# macOS/Linux:
source .venv/bin/activate

pip install -r requirements.txt
```

Set environment variables in the terminal (or load them with your preferred `.env` loader):

**Windows PowerShell**
```powershell
$env:FLASK_SECRET_KEY="a-long-random-secret-for-flask-sessions"
$env:APPS_SCRIPT_URL="https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec"
$env:APPS_SCRIPT_API_KEY="the-same-value-as-Apps-Script-API_SECRET"
$env:FLASK_DEBUG="true"
python app.py
```

**macOS/Linux**
```bash
export FLASK_SECRET_KEY="a-long-random-secret-for-flask-sessions"
export APPS_SCRIPT_URL="https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec"
export APPS_SCRIPT_API_KEY="the-same-value-as-Apps-Script-API_SECRET"
export FLASK_DEBUG="true"
python app.py
```

Open **http://127.0.0.1:5000**.

## Registration rules implemented

- Account passwords are hashed in Flask with Werkzeug `generate_password_hash`; login uses `check_password_hash`. Plain-text passwords are never sent to Apps Script or written to Sheets.
- Flask sessions identify the authenticated team leader. Team data endpoints require a session; update ownership is independently checked in Apps Script.
- Exactly two members are required. Names and emails must be present, email syntax is validated, and the leader plus both members must have distinct email addresses.
- For each event, Apps Script checks all three addresses against leader/member addresses in every other team. Conflicts return the exact email that is already registered.
- Team writes are guarded by `LockService` to reduce simultaneous duplicate-registration races.
- The same leader cannot create a second registration for the same event.
- A leader may edit only their own registration; editing excludes that registration from its own duplicate check.

## Important deployment/security notes

- This starter app uses Flask's signed client-side session cookie, not a server-side session store. The cookie contains only the leader email, is HTTP-only, and uses SameSite=Lax. For production, use HTTPS (`COOKIE_SECURE=true`), a strong secret, rate limiting, CSRF protection for state-changing routes, and preferably a server-side session store.
- Restrict who can access the spreadsheet itself. Apps Script executes as the deploying account, so anyone who obtains the API secret could call the API. Keep the secret only in server environment variables and Apps Script Script Properties; rotate it if exposed.
- For a production deployment, consider adding account verification, password reset, audit logging, request throttling, and stricter event eligibility checks.
- The app's `doGet` is a simple health check; registration actions are handled through `doPost`.
- Google Sheets is suitable for a small event registration workflow, but it is not a transactional database. `LockService` serializes the Apps Script writes; for high-volume registration, use a database with unique constraints.

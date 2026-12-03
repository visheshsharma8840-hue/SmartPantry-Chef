# NutriForge / Smart Pantry Chef

NutriForge is a full-stack pantry, meal-planning, and physique-planning application. It combines a user's available groceries with deterministic nutrition calculations, budget-gap optimization, daily mandi price data, 7-day meal schedules, and gym or home workouts.

**Live application:** https://smart-pantry-chef-tau.vercel.app/

## What the Application Provides

- **Biometric and target calculations:** Mifflin-St Jeor quick estimates, scan-based Katch-McArdle calculations, and tape-measure body-composition predictions.
- **Pantry-aware plans:** A pantry sufficiency audit, minimum grocery gap calculation, and optional extra-budget shopping upgrades.
- **Deterministic meal planning:** 7-day breakfast, lunch, snack, and dinner plans with ingredient quantities, exact macros, dish swaps, serving multipliers, and recipe links.
- **Adaptive workouts:** 3–6 day gym or home splits, exercise completion tracking, and YouTube form guides.
- **Progress tracking:** Weight check-ins, roadmap projections, stalled-progress detection, and calorie adjustments.
- **Multi-user accounts:** Registration, email OTP verification, password login/reset, access and refresh JWTs, session management, and isolated user data.
- **Price support:** Baseline catalog prices, local user overrides, and optional daily AGMARKNET synchronization.
- **Offline catalog fallbacks:** Bundled foods, dishes, and exercises remain available in the frontend if the API is unreachable.

The calculation engine does not use an LLM. Dish macros, recipe ingredients, prices, and workout data come from structured project datasets. Meal calories follow the Atwater identity:

```text
calories = round((protein_g * 4) + (carbs_g * 4) + (fat_g * 9))
```

## Technology Stack

| Area | Technologies |
| --- | --- |
| Frontend | React 18, Vite 5, Tailwind CSS 3, Recharts 3, Lucide React |
| Backend | Python 3.11+, FastAPI, Pydantic 2, SQLAlchemy 2 |
| Database | SQLite for local development; PostgreSQL for cloud deployments |
| Authentication | bcrypt, PyJWT, refresh-token cookies, email OTP |
| ML | scikit-learn `GradientBoostingRegressor`, NumPy, joblib |
| Scheduling | APScheduler daily at 14:30 IST |
| Testing | pytest, FastAPI TestClient |
| Deployment | Vercel for the frontend; Render for the backend |

## Project Structure

```text
SmartPantry-Chef/
├── src/                    # React application
│   ├── api/                # Fetch wrapper, JWT refresh, and API error handling
│   ├── components/         # Views and reusable interface components
│   ├── context/            # Authentication and photo-theme providers
│   ├── data/               # Bundled fallback JSON and preset ingredients
│   └── services/           # Frontend API and fallback engine helpers
├── backend/
│   ├── main.py             # FastAPI application and REST endpoints
│   ├── engine.py           # Biometrics, pantry, meal, and workout calculations
│   ├── database.py         # SQLite/PostgreSQL setup and migrations
│   ├── models.py           # SQLAlchemy models
│   ├── auth.py             # Password, JWT, session, and CORS handling
│   ├── otp_service.py      # OTP generation and Brevo/console email delivery
│   ├── ml_bodycomp.py      # Body-composition prediction
│   ├── price_sync.py       # AGMARKNET synchronization
│   ├── data/               # Foods, dishes, and exercises
│   ├── photos/             # Dashboard and workout images
│   ├── scripts/            # Data validation and persona verification tools
│   └── tests/              # API, authentication, engine, and pricing tests
├── public/photos/          # Public image copies
├── docs/SRS.md             # Software requirements specification
├── SRS/                    # Submitted IEEE-style SRS PDF
└── PPT/                    # Presentation source, PDF, and PowerPoint
```

## Local Setup

### Prerequisites

- Node.js 18 or newer
- npm
- Python 3.11 or newer

### 1. Install the frontend

From the project root:

```bash
npm install
```

### 2. Create and activate a Python environment

```bash
cd backend
python -m venv .venv
```

Windows PowerShell:

```powershell
.venv\Scripts\Activate.ps1
```

Windows Command Prompt:

```bat
.venv\Scripts\activate.bat
```

macOS/Linux:

```bash
source .venv/bin/activate
```

Install the backend dependencies:

```bash
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

### 3. Configure environment variables

Frontend environment template:

```text
VITE_API_URL=
```

Leave `VITE_API_URL` empty for local development. Vite proxies `/api` requests to `http://127.0.0.1:8000`.

Copy the backend example and edit it if needed:

```bash
# From backend/
copy .env.example .env
```

For a normal local run, the defaults are sufficient:

```text
APP_ENV=development
DATABASE_URL=
EMAIL_MODE=console
ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
```

In development, OTP codes are printed in the backend terminal. Set `EMAIL_MODE=brevo` and provide `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, and an optional `BREVO_SENDER_NAME` to deliver real emails.

Production requires `JWT_SECRET_KEY` with at least 32 characters. It may be generated with:

```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

The following variables are optional:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL URL; blank or omitted uses `backend/nutriforge.db` |
| `DATA_GOV_IN_KEY` | Enables AGMARKNET price synchronization |
| `PRICE_STATE` | Mandi state filter; defaults to `Uttar Pradesh` |
| `RETAIL_MARKUP` | Wholesale-to-retail multiplier; defaults to `1.30` |
| `SYNC_SECRET` | Protects the manual price-sync endpoint |

### 4. Start the backend

Return to the project root, then run:

```bash
cd backend
python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

Backend API documentation:

- Swagger UI: http://127.0.0.1:8000/docs
- OpenAPI JSON: http://127.0.0.1:8000/openapi.json
- Health check: http://127.0.0.1:8000/api/health

### 5. Start the frontend

Open another terminal in the project root:

```bash
npm run dev
```

Vite serves the application at http://localhost:3000.

## Available npm Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite development server |
| `npm run build` | Create a production frontend build in `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Run the project lint script (currently a Vite build) |

## Testing

Run the backend test suite from the backend directory:

```bash
cd backend
python -m pytest tests
```

The suite covers API behavior, authentication security, diet invariants, engine calculations, price synchronization, recipe links, and roadmap/check-in behavior.

## Database Behavior

- Without `DATABASE_URL`, SQLAlchemy creates `backend/nutriforge.db`.
- With a PostgreSQL URL, the application uses PostgreSQL and enables persistent cloud storage.
- PostgreSQL URLs beginning with `postgres://` or `postgresql://` are normalized automatically for SQLAlchemy.
- Startup migrations are additive and do not wipe existing verified users.
- Legacy pre-auth SQLite databases are archived before the multi-user schema is initialized.
- Render's health response identifies ephemeral SQLite storage with `ephemeral_warning`.

## API Overview

Public endpoints include:

- `/api/health`
- `/api/foods`
- `/api/dishes`
- `/api/exercises`
- `/api/photos`
- `/api/auth/*`

JWT-protected endpoints cover profiles, pantries, meal generation and swaps, workout progress, weight logs, price overrides, and the current saved plan.

The frontend stores access tokens in browser storage and refreshes them transparently near expiry or after a 401 response. Refresh tokens may use a secure cookie in production.

## Deployment

### Frontend: Vercel

`vercel.json` defines Vite build settings, SPA routing, and security headers. Set `VITE_API_URL` to the deployed backend URL, including `/api`, for example:

```text
VITE_API_URL=https://your-backend.example.com/api
```

### Backend: Render

`render.yaml` runs `uvicorn main:app --host 0.0.0.0 --port $PORT` from the `backend` directory. Configure at least:

- `APP_ENV=production`
- `JWT_SECRET_KEY`
- `ALLOWED_ORIGINS`
- `DATABASE_URL` for PostgreSQL
- `EMAIL_MODE` and Brevo settings when live OTP email delivery is required

For persistent cloud data, use PostgreSQL instead of SQLite. The Render configuration alone does not provide a persistent database.

## Course Deliverables

- [Presentation README](./PPT/README.md)
- [Presentation Markdown](./PPT/NutriForge_Presentation.md)
- [Presentation PDF](./PPT/NutriForge_Presentation.pdf)
- [Presentation PowerPoint](./PPT/NutriForge_Presentation.pptx)
- [IEEE-style SRS Markdown](./docs/SRS.md)
- [IEEE-style SRS PDF](./SRS/Smart%20Pantry%20Chef%20(NutriForge)%20%E2%80%94%20IEEE%20Std%20830-1998%20SRS.pdf)

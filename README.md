# Final Year Project Selection Portal

A complete, lightweight, and secure full-stack academic portal where final-year students can browse project domains, read complete abstracts, and reserve a project. Once selected, a project is atomically locked at the MySQL database level until an authorized administrator manually unlocks it.

---

## 1. Technology Stack

- **Frontend:** React 18, Vite, Tailwind CSS, Lucide React, React Router DOM
- **Backend:** Node.js, Express.js, `express-session`, `express-mysql-session`, `bcrypt`, `helmet`, `express-rate-limit`
- **Database:** Local MySQL Server 8.0 (`mysql2/promise`), managed via MySQL Workbench
- **Version Control:** Standalone Git repository

---

## 2. Project Structure

```text
final-year-project-portal/
├── frontend/
│   ├── src/
│   │   ├── admin/          # AdminLayout, Dashboard, Domains, Projects, Selections, Export
│   │   ├── components/     # ProjectCard, Modals, StatCard, StatusBadge, ToastContainer
│   │   ├── pages/          # StudentPortal, AdminLogin
│   │   ├── services/       # API client with CSRF and credentials support
│   │   ├── utils/          # Asia/Kolkata (IST) date & time formatters
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── .env.example
│   ├── netlify.toml
│   ├── vercel.json
│   ├── package.json
│   └── vite.config.js
│
├── backend/
│   ├── certs/              # Trusted MySQL RSA public key (mysql-public-key.pem)
│   ├── config/             # MySQL pool (UTC, pinned RSA key) & MySQL session store
│   ├── controllers/        # Public & Admin controllers
│   ├── middleware/         # Auth, CSRF verification, rate limiters, error handler
│   ├── routes/             # Public & Admin Express routers
│   ├── scripts/            # CLI createAdmin.js script
│   ├── tests/              # Automated backend API, concurrency & CSV tests
│   ├── utils/              # Input validators & formula-safe CSV exporter
│   ├── app.js
│   ├── server.js
│   ├── package.json
│   └── .env.example
│
├── database/
│   ├── schema.sql          # MySQL Workbench-compatible schema
│   └── SETUP_GUIDE.md      # Step-by-step MySQL Workbench & user setup guide
│
├── .gitignore
└── README.md
```

---

## 3. Local MySQL Database Setup (MySQL Workbench)

See [database/SETUP_GUIDE.md](./database/SETUP_GUIDE.md) for full details. Summary:

1. Ensure the local MySQL Server service (`MYSQL80`) is running.
2. Open **MySQL Workbench** and connect to your local MySQL Server (`127.0.0.1:3306`).
3. Open `database/schema.sql` (`File -> Open SQL Script...`) and execute it (`Ctrl + Shift + Enter`).
4. Verify that database `final_year_project_portal` contains `admins`, `domains`, `projects`, `selection_history`, and `sessions`.
5. Create the dedicated limited-permission MySQL user (`project_portal_user`) with `SELECT, INSERT, UPDATE, DELETE` privileges on `final_year_project_portal.*` only (do **not** use `root` for running the app):

```sql
CREATE USER IF NOT EXISTS 'project_portal_user'@'localhost' IDENTIFIED BY 'REPLACE_WITH_STRONG_PASSWORD';
CREATE USER IF NOT EXISTS 'project_portal_user'@'127.0.0.1' IDENTIFIED BY 'REPLACE_WITH_STRONG_PASSWORD';

GRANT SELECT, INSERT, UPDATE, DELETE ON `final_year_project_portal`.* TO 'project_portal_user'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON `final_year_project_portal`.* TO 'project_portal_user'@'127.0.0.1';
FLUSH PRIVILEGES;
```

---

## 4. Environment Configuration & Initial Admin Account

### Backend `.env`

In Windows PowerShell:

```powershell
cd backend
Copy-Item .env.example .env
```

Edit `backend\.env` and set:
- `DB_PASSWORD`: the password created for `project_portal_user`
- `DB_PUBLIC_KEY_PATH` (optional): defaults to `./certs/mysql-public-key.pem` (resolved relative to `backend/` regardless of working directory)
- `SESSION_SECRET`: a random secret of at least 32 characters, generated with:
  ```powershell
  node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
  ```

### Trusted MySQL RSA Public Key (`caching_sha2_password`)

`mysql2` connects to MySQL 8.0 (`caching_sha2_password`) with `allowPublicKeyRetrieval: false` and authenticates using the pinned server RSA public key at `backend/certs/mysql-public-key.pem`.

- On a fresh MySQL Server 8.0 installation, copy **only** the public key (`C:\ProgramData\MySQL\MySQL Server 8.0\Data\public_key.pem`) to `backend\certs\mysql-public-key.pem`.
- **Never** copy, commit, or expose `private_key.pem`.

### Install Dependencies & Create First Admin Account

```powershell
cd backend
npm install
node scripts/createAdmin.js
```

Follow the interactive prompts to enter the administrator username and password (bcrypt-hashed with cost factor 12; passwords are never hardcoded).

---

## 5. Local Development (Windows PowerShell)

Start the backend (port `5000`) in Terminal 1:

```powershell
cd backend
npm install
npm run dev
```

Start the frontend (port `5173`) in Terminal 2:

```powershell
cd frontend
npm install
npm run dev
```

Expected local URLs:
- **Student Portal:** `http://localhost:5173`
- **Admin Login:** `http://localhost:5173/admin/login`
- **Backend API:** `http://localhost:5000` (Vite proxies `/api/*` requests to `http://127.0.0.1:5000`)

---

## 6. Production Build & Local Wi-Fi Network Access

Express automatically serves the compiled React frontend from `frontend/dist` when built, enabling single-origin hosting for students on the same local Wi-Fi network.

### Build and Start Complete Application

```powershell
cd frontend
npm run build
cd ..\backend
$env:NODE_ENV="production"
npm start
```

### Find Host Computer's Local IP Address

```powershell
ipconfig
```

Look for the **IPv4 Address** under your active Wi-Fi adapter (for example `192.168.1.25`). Students on the same Wi-Fi network can open:

`http://192.168.1.25:5000`

### Safe Windows Firewall Rule (Private Network Only)

Allow inbound TCP port `5000` **only** on Private network profiles (never Public networks, and **never** expose MySQL port `3306`):

Run in an **Administrator PowerShell** prompt:

```powershell
New-NetFirewallRule -DisplayName "FYP Portal Backend (Private LAN)" -Direction Inbound -Protocol TCP -LocalPort 5000 -Profile Private -Action Allow
```

To remove the rule later:

```powershell
Remove-NetFirewallRule -DisplayName "FYP Portal Backend (Private LAN)"
```

---

## 7. Git & GitHub Setup

This project has its own isolated Git repository inside `final-year-project-portal/`. Never commit `.env` files.

```powershell
cd final-year-project-portal
git status
git add .
git commit -m "Initial Final Year Project Selection Portal implementation"
git branch -M main
git remote add origin https://github.com/<your-username>/final-year-project-portal.git
git push -u origin main
```

---

## 8. Optional Vercel / Netlify Frontend Deployment

`frontend/vercel.json` and `frontend/netlify.toml` are included so the React SPA can be deployed to Vercel or Netlify if desired.

**Important Architectural Limitations:**
- A publicly hosted frontend on Vercel/Netlify **cannot directly connect to `http://localhost:5000` or `127.0.0.1:3306`**.
- The Express backend and MySQL database remain on your local computer.
- If internet access is explicitly approved and required:
  1. Keep MySQL bound strictly to `127.0.0.1:3306` (never configure router port forwarding or expose MySQL directly).
  2. Expose **only** the local Express application via an authorized HTTPS tunnel (e.g., Cloudflare Tunnel or ngrok).
  3. **Recommended:** Serve both the compiled React frontend and `/api` from Express over that single HTTPS tunnel origin so session cookies remain first-party (`SameSite=Lax`, `Secure` via `trust proxy`) without cross-site cookie restrictions.
  4. If hosting the frontend separately on Vercel/Netlify instead, set `VITE_API_BASE_URL` to the HTTPS tunnel URL and add the Vercel/Netlify URL to `CLIENT_ORIGIN` in `backend/.env`. (Note that cross-origin session cookies require `SameSite=None; Secure` and may be blocked by strict browser privacy settings.)

---

## 9. Testing

Run the automated backend test suite (includes concurrency race-condition tests, atomic locking, admin RBAC, CSRF validation, and CSV formula injection protection):

```powershell
cd backend
npm test
```

To run live MySQL integration & concurrency tests against a separate dedicated test database (`final_year_project_portal_test` — never against the production student database):

```powershell
$env:TEST_DB_HOST="127.0.0.1"
$env:TEST_DB_PORT="3306"
$env:TEST_DB_USER="project_portal_user"
$env:TEST_DB_PASSWORD="YOUR_PASSWORD"
$env:TEST_DB_NAME="final_year_project_portal_test"
# Optional: defaults to backend/certs/mysql-public-key.pem
# $env:TEST_DB_PUBLIC_KEY_PATH="./certs/mysql-public-key.pem"
npm test
```

---

## 10. Known Limitations

- Designed for single-institution / departmental cohorts using a local MySQL instance; if the host computer sleeps or shuts down, students cannot access the portal until it restarts.
- Students do not authenticate individually, so name correctness relies on student honesty and the confirmation modal; administrators can correct typos or unlock erroneous reservations from the Admin Dashboard.
- All timestamps are stored in UTC in MySQL and rendered in Indian Standard Time (`Asia/Kolkata`).

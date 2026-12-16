# Local MySQL Database Setup Guide (MySQL Workbench)

Follow these exact steps to initialize the isolated `final_year_project_portal` database and create a limited-permission application user. Never use the `root` account in the application `.env` file, and never modify or drop any existing databases.

## Prerequisites

- Local **MySQL Server 8.0** installed and running (Windows service `MYSQL80`).
- **MySQL Workbench** installed on the same machine.

> If the `MYSQL80` Windows service is stopped, start it from Windows **Services** (`services.msc`) or an elevated PowerShell prompt:
> ```powershell
> Start-Service MYSQL80
> ```

---

## Step 1: Open MySQL Workbench

1. Launch **MySQL Workbench** from the Start menu.

## Step 2: Connect to the Local MySQL Server

1. On the MySQL Workbench home screen, double-click your local MySQL connection (usually `Local instance MySQL80` at `127.0.0.1:3306`).
2. Enter your administrator/root password when prompted. (Do not store or share this password in project files.)

## Step 3: Open `schema.sql`

1. In MySQL Workbench, select **File -> Open SQL Script...** (or press `Ctrl + Shift + O`).
2. Browse to `final-year-project-portal/database/schema.sql` and click **Open**.

## Step 4: Execute the SQL Script

1. Click the **Execute** lightning bolt icon (or press `Ctrl + Shift + Enter`) to run the entire script.
2. Check the **Action Output** pane at the bottom to confirm all statements succeeded with green checkmarks.

## Step 5: Verify the Created Database and Tables

Run the following verification query in a new SQL tab:

```sql
USE final_year_project_portal;
SHOW TABLES;
```

You should see exactly 5 tables:
- `admins`
- `domains`
- `projects`
- `selection_history`
- `sessions`

Verify engine and charset:

```sql
SELECT TABLE_NAME, ENGINE, TABLE_COLLATION
FROM information_schema.TABLES
WHERE TABLE_SCHEMA = 'final_year_project_portal';
```

## Step 6: Create a Limited-Permission Application Database User

Open a new query tab in MySQL Workbench and execute the following (replace `REPLACE_WITH_STRONG_PASSWORD` with a unique, strong password you generate):

```sql
CREATE USER IF NOT EXISTS 'project_portal_user'@'localhost'
  IDENTIFIED BY 'REPLACE_WITH_STRONG_PASSWORD';

CREATE USER IF NOT EXISTS 'project_portal_user'@'127.0.0.1'
  IDENTIFIED BY 'REPLACE_WITH_STRONG_PASSWORD';

GRANT SELECT, INSERT, UPDATE, DELETE
  ON `final_year_project_portal`.*
  TO 'project_portal_user'@'localhost';

GRANT SELECT, INSERT, UPDATE, DELETE
  ON `final_year_project_portal`.*
  TO 'project_portal_user'@'127.0.0.1';

FLUSH PRIVILEGES;
```

Verify the grants:

```sql
SHOW GRANTS FOR 'project_portal_user'@'127.0.0.1';
```

Notice that `project_portal_user` has **only** `SELECT, INSERT, UPDATE, DELETE` on `final_year_project_portal.*` and cannot `DROP`, `ALTER`, or access any other database.

## Step 7: Configure the Backend Database Connection

1. Navigate to `final-year-project-portal/backend`.
2. Copy `.env.example` to `.env`:
   ```powershell
   Copy-Item .env.example .env
   ```
3. Open `.env` and fill in `DB_PASSWORD` (the password you created in Step 6) and a strong random `SESSION_SECRET` (for example, generated via `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`).
4. Create your first admin account using the CLI script:
   ```powershell
   node scripts/createAdmin.js
   ```

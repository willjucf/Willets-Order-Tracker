# Willet's Order Tracker v1.7.2

Desktop app that scans your email for Pokemon Center, Walmart, Target, Best Buy, Costco and Sam's Club orders and tracks status, spending, and item stick rates.

Works with standard mailboxes (Gmail, Outlook/Hotmail, iCloud, Yahoo, AOL) **and with [AYCD Inbox](https://aycd.io/inbox)** via its built-in IMAP server — so you can point the tracker at one unified inbox that spans all of your synced mail accounts.

## Install (most people)

1. Go to the [**Releases**](https://github.com/willjucf/Willets-Order-Tracker/releases/latest) page and download **`Willets Order Tracker Setup 1.7.2.exe`**.
2. Run it. Windows SmartScreen may say *"Windows protected your PC"* because the installer isn't code-signed. Click **More info**, then **Run anyway**.
3. Pick **Only for me** (recommended) or **Anyone who uses this computer**, and keep or change the install folder.
4. Finish. The app opens, and you get a **Start Menu** and **Desktop** shortcut named *Willet's Order Tracker*. You uninstall it from **Settings → Apps** like any other program.

| | Only for me (default) | Anyone who uses this computer |
|---|---|---|
| Install folder | `%LOCALAPPDATA%\Programs\order-tracker` | `C:\Program Files\order-tracker` |
| Needs admin | No | Yes |

**System requirements:** Windows 10 or 11, 64-bit. About 350 MB of disk space. Nothing else to install: Python and Node.js are bundled inside the app. Installing a new version over an old one keeps your orders, scan history, saved login and theme.

Then connect your email (see [Email Providers](#email-providers)) and run a scan.

---

## Build From Source

You only need this to change the code or build the installer yourself.

### Prerequisites

| Tool | Version | Notes |
|------|---------|-------|
| Windows | 10 / 11, 64-bit | The app and the build are Windows-only. |
| [Node.js](https://nodejs.org) | **20 LTS or newer** | Use the default installer options. |
| [Python](https://www.python.org/downloads/windows/) | **3.13** (3.11 and 3.12 also work; **not 3.15**) | Use the python.org installer, which includes the `py` launcher. Or run `winget install Python.Python.3.13`. |
| [Git](https://git-scm.com/download/win) | any | Optional. You can also download the source as a ZIP. |

> **Don't bundle with Python 3.15.** `cryptography` on 3.15 needs `python3t.dll`, which PyInstaller (the tool that bundles the backend) leaves out. The build seems to succeed, but the app's backend then dies on startup with `DLL load failed while importing _rust`, and in the app that shows up as an empty **Provider** list and **Failed to fetch** on Connect. Python 3.14 hasn't been tested. Keep your newer Python if you have one. Install 3.13 alongside it, and `build.bat` picks 3.13 automatically through the `py` launcher.

### Build the installer

```
git clone https://github.com/willjucf/Willets-Order-Tracker.git
cd Willets-Order-Tracker
.\build.bat
```

(Or download the ZIP, extract it, and double-click **`build.bat`**.)

`build.bat` does everything in one go:

1. Checks for Node.js 20+ and Python 3.11–3.13, and tells you what to install if one is missing.
2. Installs the Node packages (`npm install`).
3. Creates `backend\.venv` with Python 3.13 (or 3.12 or 3.11) and installs the backend's Python packages into it. Your global Python isn't touched.
4. Bundles the backend into `order-tracker-backend.exe` with PyInstaller, then starts that exe once to check that it really works.
5. Builds the installer with electron-builder:

```
release\Willets Order Tracker Setup 1.7.2.exe
```

The first build downloads about 300 MB (Electron, npm and pip packages) and takes a few minutes. Later builds are faster. Add `nopause` (`build.bat nopause`) to skip the "Press any key" prompt at the end when running from a terminal.

### Run in dev mode

The frontend hot-reloads, and the backend restarts when its Python files change.

```
npm install
py -3.13 -m venv backend\.venv
backend\.venv\Scripts\python -m pip install -r backend\requirements.txt
npm run dev
```

You only need the first three commands once (and you can skip them after running `build.bat`, which sets up the same things). `npm run dev` starts the FastAPI backend on `127.0.0.1:8420` using `backend\.venv`, then starts Vite and Electron. Dev mode works on any Python 3.11 or newer. Only bundling needs 3.11–3.13.

### Releasing a new version

```
npm run version:set 1.7.3      # updates package.json, backend/utils/config.py and README.md
.\build.bat
```

Then commit, tag (e.g. `1.7.3`), push, and create a GitHub Release for that tag with the installer attached. The app's update banner checks the **latest GitHub Release**, so pushing a tag alone doesn't notify anyone.

---
## Email Providers

Pick your provider from the **Provider** list in the **Email** section of the sidebar.

### Standard mailboxes (Gmail, Outlook, iCloud, Yahoo, AOL)

Enter your email address and an **app password** (generated from your email provider's security settings — *not* your normal login password), then click **Connect**. IMAP must be enabled on the account.

### AYCD Inbox (IMAP)

AYCD Inbox can expose all of your synced mail accounts through a single, local **IMAP server**. The tracker logs into that server's **Unified Inbox** (`inbox@aycd.me`) and reads every exposed account at once — ideal for tracking orders across a large fleet of accounts.

#### Quick start — everything on one PC (the simple version)

New to this? This is the easiest setup, and it uses **zero UpLink data**. Do all of it on the computer where AYCD Inbox is installed.

1. **Open AYCD Inbox** and make sure your mail accounts are added and syncing (you can see emails on the Mail screen).
2. Go to **Settings → IMAP Server** and switch **Enable IMAP Server** on. The **Status** should change to **Running**.
3. Leave **Bind Address** on **Localhost Only** and **TLS/SSL** on **Off**. Write down the **Port** number shown (e.g. `43828`).
4. Under **Accounts**, click **Configure Accounts** and **tick every email account** that receives order confirmations. Set **Email Lookback Duration** to how far back you want to search (e.g. 60 days).
5. Set **Max Connections** to at least **16**, then click **Save**.
6. **Copy the Password** shown on that page (click it to copy).
7. Go to **Mail → Sync**, tick those same accounts to turn on **Intelligent Sync**, set **Priority** to **Coverage**, and give it a few minutes to sync.
8. **Open Willet's Order Tracker** on the same PC. In the sidebar's **Email** section:
   - **Provider:** AYCD Inbox (IMAP)
   - **Username:** `inbox@aycd.me`
   - **Host:** `127.0.0.1`  ·  **Port:** the number from step 3
   - **Use TLS/SSL:** leave **unchecked**
   - **IMAP server password:** paste from step 6
9. Click **Connect**, then run a scan.

That's the whole thing. Connecting from a **different** computer instead? See *Remote (UpLink)* below — that path uses AYCD data.

#### The two ways to connect

Read the bandwidth note before choosing.

| Connection | When to use | Host / Port / TLS | UpLink data used |
|------------|-------------|-------------------|------------------|
| **Local (recommended)** | Tracker runs on the **same machine** as AYCD Inbox | `127.0.0.1` · your IMAP Server port · **TLS off** | **None** — localhost is not metered |
| **UpLink (remote)** | Tracker runs on a **different machine/network** | your `…-inbox-imap.aycd.net` host · `993` · **TLS on** | **Yes** — every scan counts on AYCD plan |

> ⚠️ **UpLink bandwidth is metered and resets monthly.** AYCD gives you a data allowance tied to your plan that refreshes on a rolling ~30-day cycle. Every scan over UpLink pulls the matched order emails through the tunnel, so remote testing eats into that allowance quickly — a few big scans can burn a noticeable chunk. **Run the tracker on the same PC as AYCD Inbox and connect over `127.0.0.1`, which is free and unmetered.** Only use UpLink when you genuinely need remote access, and turn Remote Access **off** when you're done. Also stay on the latest build.

#### Step 1 — AYCD → Settings → IMAP Server

| Setting | Set to | Notes |
|---------|--------|-------|
| **Enable IMAP Server** | **ON** — Status must read **Running** | **Stays ON** while you use the tracker. Click **Save**. |
| **Bind Address** | **Localhost Only (127.0.0.1)** | Keep this for local use. Only change if you have a specific network reason — UpLink does **not** need "All Interfaces". |
| **Port** | Your choice (e.g. `43828`) | Note it — you enter the same number in the tracker (local mode). |
| **TLS/SSL** | **Off** | This is the *local* server. It **stays off** — leave the tracker's "Use TLS/SSL" box unchecked for local connections. |
| **Password** | Copy it | Paste into the tracker's **IMAP server password** field. Use the redo icon to rotate if needed. |
| **Accounts (exposed)** | **Select every account that receives order emails** | Un-exposed accounts are invisible to the tracker. |
| **Email Lookback Duration** | **≥ your scan date range** (default 30 days) | Mail older than this is hidden from the tracker, so older orders won't be found. Higher values use more memory/bandwidth — set only as far back as you need. |
| **Max Connections** | **At least 16** | The tracker opens ~8 parallel fetch connections + 1. Too low a limit drops fetches. |
| **Remote Access (UpLink)** | **Off for local use** | Only turn on for remote connections — see Step 3. |
| **Unified Inbox username** | `inbox@aycd.me` | This is the username you enter in the tracker. |

#### Step 2 — AYCD → Mail → Sync

The Unified Inbox only shows mail that AYCD has synced, so keep syncing running.

| Setting | Set to | Notes |
|---------|--------|-------|
| **Intelligent Sync** | **ON** — select all order-receiving accounts | Auto-enables once accounts are selected. **Stays ON.** |
| **Intelligent Sync Priority** | **Coverage** | Order emails can arrive on any account, including quiet ones. Coverage polls every account evenly. |
| **Concurrent Sync Limit** | As high as your proxies sustain | Higher = faster refresh, more bandwidth. |
| **Sync Speed** | **Automatic** | Raise toward Maximum only if your proxies have headroom. |
| **Priority Mail Monitoring** | **Off** | Can degrade sync performance; not needed here. |
| **Sync Mail On Startup** | **Off** | Deprecated — Intelligent Sync replaces it. |

> 💡 **Running lots of accounts? Use proxies.** Proxies are set **on your AYCD accounts** (Mail → Accounts, per account — *not* in this tracker), and it's the **IMAP proxy** that paces syncing. One proxy shared across many mailboxes is the bottleneck: spread accounts across **more IMAP proxies / subnets** so AYCD syncs the whole fleet faster, and new orders reach the Unified Inbox — and your scans — sooner. Without enough proxies, a large fleet can take hours to refresh.

#### Step 3 — Remote only: AYCD → Settings → UpLink Remote

Skip this entirely if the tracker runs on the same machine as AYCD Inbox.

1. Click **Enable Remote Access for Inbox IMAP**. It fills in **Protocol / Host / Port** (typically `imaps` / `…-inbox-imap.aycd.net` / `993`).
2. In the tracker, set **Host** and **Port** to those values and **turn Use TLS/SSL ON** (because the Protocol is `imaps`). You can leave the IMAP Server bind on **Localhost Only** — UpLink tunnels it for you.
3. **Turn Remote Access OFF when you're done.** ✅ **This is the switch that saves your UpLink data** — while it's on, remote scans keep drawing from your bandwidth.

#### What stays on vs. what to turn off

- **Stays ON while using the tracker:** IMAP Server (Enabled / Running), the exposed **Accounts**, and **Intelligent Sync**. The local server's **TLS/SSL stays Off**.
- **Turn OFF after use:** **UpLink Remote Access** — the main bandwidth saver. Leave it off unless you're actively connecting from another machine.

#### What to enter in the tracker

| Field | Local | UpLink (remote) |
|-------|-------|-----------------|
| Provider | AYCD Inbox (IMAP) | AYCD Inbox (IMAP) |
| Username | `inbox@aycd.me` | `inbox@aycd.me` |
| Host | `127.0.0.1` | your `…-inbox-imap.aycd.net` host |
| Port | your IMAP Server port | `993` |
| Use TLS/SSL | ☐ off | ☑ on |
| IMAP server password | from the IMAP Server page | same |

Credentials are remembered **per provider**, so switching between Gmail and AYCD keeps each login separate.

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| *"Windows protected your PC"* when running the installer | The installer isn't code-signed. Click **More info**, then **Run anyway**. |
| Windows blocks the downloaded file | Right-click the file → **Properties** → tick **Unblock** at the bottom → **OK**. |
| Error box: *"The background service failed to start"* | The message shows the last lines of the backend's output. The full log is at `%APPDATA%\WalmartOrderTracker\backend.log`. The most common cause is another copy of the app already running, or another program using port **8420**. Close it (Task Manager → end **order-tracker-backend.exe**) and reopen the app. |
| Provider list is empty and Connect says **Failed to fetch** | Same cause: the backend isn't running. Reopen the app and read the error box. If you built it yourself, rebuild with Python 3.13 (see *Build From Source*). |
| Gmail: login rejected | Gmail needs **2-Step Verification** turned on, then an **app password** from [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords). Your normal Google password won't work. |
| Installer says it *"cannot write"* a file while upgrading | An old copy is still running. Close the app (and end **order-tracker-backend.exe** in Task Manager if it's still there), then run the installer again. |
| `build.bat`: *"Python 3.13, 3.12 or 3.11 was not found"* | Install Python 3.13 from python.org (or `winget install Python.Python.3.13`), then open a **new** terminal. |
| `build.bat`: *"Node.js was not found"* / *"too old"* | Install Node.js 20 LTS or newer, then open a **new** terminal. |
| `build.bat`: *"the bundled backend did not start"* | Run `backend-dist\order-tracker-backend.exe` in a terminal to see the error. Make sure nothing else is using port 8420. |
| `build.bat`: *"Cannot create symbolic link"* | Turn on Developer Mode: **Settings → System → For developers → Developer Mode**, then run `build.bat` again. |
| `npm run dev`: *"running scripts is disabled on this system"* | Run once in PowerShell: `Set-ExecutionPolicy RemoteSigned -Scope CurrentUser`. |
| AYCD: "Could not reach IMAP server…" | IMAP Server isn't **Running**, or wrong host/port. Local uses `127.0.0.1` + your port; from another machine you must use UpLink (host + `993` + TLS on). |
| AYCD: "reached but rejected login" | Wrong username or password. Use `inbox@aycd.me` and the IMAP Server password (rotate/re-copy it if unsure). |
| AYCD: scan finds 0 orders | Widen the tracker's date range **and** raise AYCD's **Email Lookback Duration** to cover it; make sure the order accounts are **exposed** and have **synced**. |
| AYCD: UpLink data disappearing fast | You're scanning over UpLink. Run the tracker on the AYCD machine and connect via `127.0.0.1`, and **turn Remote Access off** when not in use. |

## Data Storage

All data lives in `%APPDATA%\WalmartOrderTracker\`: the order database (`orders.db`), `settings.json`, uploaded backgrounds and `backend.log`. Uninstalling the app leaves this folder in place. Delete it yourself if you want a clean start. Saved email passwords are encrypted with a key tied to the PC, so after moving to a new PC you need to enter them again.

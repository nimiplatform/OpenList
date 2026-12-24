# OpenList

OpenList is a unified multi-storage file list and WebDAV server powered by the real embedded Go and SQLite (`glebarez/sqlite` / `modernc.org/sqlite`) OpenList v4 engine and its official OpenList Frontend. Browse and manage local directories alongside optional S3, WebDAV, FTP/SFTP, and cloud storage drives inside one native desktop workspace, expose read-only storage listings to authorized Nimi apps, and open the on-demand **Storage Copilot** (`Alt+O`) for grounded file organization and storage diagnostics.

## First Steps

1. **Launch Directly into Real OpenList** — OpenList starts an isolated local Go + SQLite server inside your Nimi host profile (`openlist-data/`), binds strictly to loopback (`127.0.0.1`), bootstraps a per-profile local admin credential, and mounts a ready-to-use default local folder (`openlist-data/files` at `/local-files`) on first start. No Nimi sign-in or external account is required to browse or manage local files.
2. **Mount Local or Cloud Storages** — Open **Manage → Storages** inside OpenList to mount additional local directories or optional third-party storage drivers (WebDAV, S3, SMB, FTP/SFTP, OneDrive, Google Drive, Aliyun Drive, and more).
3. **Open Storage Copilot on Demand (`Alt+O`)** — Click **Storage Copilot** in the bottom-right corner (or press `Alt+O`) whenever you want AI organization plans, naming/tagging advice, storage diagnostics, or mount-rule recommendations grounded in your live OpenList mounts and directory listings.

## On-Demand Storage Copilot (Nimi Runtime)

The floating **Storage Copilot** drawer uses the `assistant` (`text.generate`) model slot strictly when you click **Run Copilot**:

- **Organize & Tag**: Reads your live storage mounts (`/api/admin/storage/list`) and directory contents (`/api/fs/list`) at the selected virtual path and recommends folder hierarchy improvements, naming conventions, and tagging plans grounded in actual filenames and sizes.
- **Storage Diagnostics**: Audits real mount status, driver types, proxy/WebDAV policies, disabled mounts, and reported disk space details so you can spot broken or misconfigured mounts quickly.
- **Mount & Rules Advisor**: Advises on mount paths, WebDAV policies, cache expiration, and access rules tailored to your active OpenList storage topology.

If Nimi Runtime is disconnected or no model is selected for `assistant`, triggering generation opens Nimi Center to connect or choose a model while keeping your running OpenList server and files uninterrupted.

## Cross-App Storage Integration

When connected to Nimi Runtime, OpenList passively registers the Nimi Integration `io.github.nimiplatform.openlist.storage.v1` backed directly by the live local OpenList server:

- `storage.list_mounts` (read) — Returns sanitized metadata for configured storage mounts (mount path, driver, status, enabled state, remark, WebDAV/proxy policies, and disk space details — never driver credentials or secrets).
- `storage.list_files` (read) — Lists files and folders at a validated POSIX virtual path via OpenList's live `/api/fs/list` API, failing closed on path traversal or malformed inputs.

## Data Handling, Storage & Networking

- **App-owned OS storage**: OpenList stores its SQLite database (`openlist-data/data.db`), server config (`config.json`), per-profile local admin secret (`.nimi-admin-secret`), default local files folder (`openlist-data/files/`), search index (`bleve/`), temporary caches (`temp/`), and logs (`log/`) inside your Nimi-assigned Electron `userData` directory on this computer, alongside any additional local folders you mount. This storage is machine-local and **not** isolated per Nimi account.
- **Account sign-out behavior**: Signing out of or switching a Nimi account resets only the renderer's Nimi AI and Integration session (`io.github.nimiplatform.openlist.storage.v1`); your local `openlist-data/` SQLite database, configured mounts, and files remain intact on this PC.
- **Loopback server & optional cloud storage mounts**: The embedded OpenList HTTP/WebDAV engine binds strictly to `127.0.0.1` on an ephemeral port with zero external listening sockets. Outbound network connections occur only when you explicitly configure remote/cloud storage mounts (such as S3, WebDAV, or cloud drive providers) or trigger optional remote operations inside OpenList.
- **AI privacy**: Only explicit, user-triggered clicks in **Storage Copilot** send your prompt plus compact, credential-stripped mount metadata and directory filenames/sizes (never file contents or driver secrets) to your selected Nimi Runtime text model.

## Limitations & Process Lifecycle

- **Active window lifecycle**: The embedded `openlist` Go server runs while the OpenList application window is open. Closing the application cleanly terminates the `openlist` child process so no background server or orphan process remains.
- Built-in remote CDN asset fetching is disabled; OpenList serves the embedded official OpenList Frontend directly from the local binary.

## Help & Upstream Project

- [Nimi fork](https://github.com/nimiplatform/OpenList) · [Report an issue](https://github.com/nimiplatform/nimi/issues)
- Upstream OpenList project (AGPL-3.0 License): https://github.com/OpenListTeam/OpenList
- Official OpenList documentation: https://doc.oplist.org/

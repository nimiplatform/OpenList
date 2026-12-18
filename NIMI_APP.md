# OpenList

A local-first unified multi-storage virtual file explorer—browse mounted drives, track live storage quotas, preview Markdown, code, JSON, CSV, images, and audio inline, drop local files straight into your drives, switch between English and Chinese (`中文 / EN`), and organize folders with an on-demand AI assistant, all with zero login wall.

## What you can do today

- **Unified Multi-Mount Virtual File Explorer**: Explore four pre-mounted starter storage drives (**Local Vault**, **WebDAV Archive**, **S3 Media Bucket**, and **Study & Docs Mount**) seeded with 18 realistic documents, code modules, datasets, images, and audio notes—navigate by breadcrumb paths, switch between **List Table** and **Thumbnail Grid** views, sort by Name, Size, or Modified date, search instantly, filter by Starred items or topic tags, create folders, and rename, move, or delete items.
- **Storage Mounts Manager**: View live storage quota usage bars across every mounted drive, add new virtual mounts (`Local`, `WebDAV`, `S3`, `FTP/SFTP`, `Docs`), customize mount paths and quota limits, and toggle mount active status, caching, and read-only protection flags.
- **Drag-and-Drop Local File Import**: Drag and drop real local `.md`, `.txt`, `.json`, `.csv`, code, image, or audio files directly into the explorer (or use the Import button) to store and preview them inside any writable mounted drive.
- **Rich Inline File Preview**: Open Markdown documents with clean rendered formatting and raw-source toggle, inspect JSON/code with line numbers and formatting, browse CSV files as structured data tables, inspect images in a zoomable lightbox, listen to audio clips, and copy virtual paths or download files in one click.
- **Bilingual Chinese & English Interface (`中文 / EN`)**: Switch cleanly between English and Simplified Chinese at any time; your language choice and workspace state are remembered automatically.
- **Use Nimi AI on demand**:
  - **AI Drive Organizer & Document Assistant**: Open the on-demand AI drawer to run natural-language file search and generate structured organization plans (folder moves, canonical tags, and a Markdown workspace index) that you can preview and apply in one click, or generate concise executive digests of selected Markdown, text, JSON, and CSV files and save them back to your drive.
- **Provide Cross-App File Access (`io.github.nimiplatform.openlist.files.v1`)**: When enabled in Nimi Home Integrations, other local Nimi apps can inspect your mounted storage drives (`files.list_mounts`) and search files across mounts (`files.search`).

## Setup and sign-in

- No sign-in, external Go server, cloud credentials, or Nimi PC connection is required to browse mounted drives, manage storage mounts, drag and drop local files, preview files, or switch languages.
- Connecting to Nimi PC is requested only on demand when you run the **AI Drive Organizer & Document Assistant** (`drive_assistant` text slot). Model selection is managed inside the AI drawer or Nimi Center, and cross-app integration access is controlled in Nimi Home Integrations.

## Data and storage

- Your virtual storage mounts, folder hierarchy, seeded and imported files, tags, starred status, view preferences, and language preference are stored locally in browser `localStorage`.
- Imported local files stay strictly on your device and are never uploaded to external servers. To stay within browser storage quotas, very large binary imports should be kept modest in size (under a few megabytes per file).
- When you invoke the AI Drive Organizer or File/Folder Digest, only your prompt and compact file metadata (or selected text excerpts for digests—never binary images or audio blobs) are sent to your selected Nimi Runtime model.

## Limits and help

- This local-first adaptation focuses on browser-native multi-mount file exploration, storage quota management, rich inline previews, bilingual UX, and on-demand AI file organization; upstream Go/Gin/Rclone server daemons, live remote cloud OAuth drivers, WebDAV server endpoints, and multi-user authentication are not bundled.
- AI organization plans and document digests are generated on demand from your current virtual drive state; review proposed folder moves and tags before clicking **Apply Plan**.
- Adapted from the AGPL-3.0-licensed [OpenList](https://github.com/OpenListTeam/OpenList) project by the OpenList Team and contributors. Report Nimi adaptation issues at [nimiplatform/openlist](https://github.com/nimiplatform/openlist/issues).

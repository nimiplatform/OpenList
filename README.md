# OpenList (Nimi Adaptation)

Local-first unified multi-storage virtual file explorer adapted from [OpenListTeam/OpenList](https://github.com/OpenListTeam/OpenList) for the Nimi App platform (`managed-web` + `web`).

## Attribution & License

This adaptation is derived from **OpenList** by the OpenList Team and contributors and remains licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)**. See [LICENSE](./LICENSE) for full terms.

## Features

- Unified multi-mount virtual file explorer with 4 starter mounts (**Local Vault**, **WebDAV Archive**, **S3 Media Bucket**, **Study & Docs Mount**) and 18 realistic starter files
- Storage Mounts Manager with live quota bars, custom mount creation, and caching / read-only / active flags
- Breadcrumb navigation, switchable List Table & Thumbnail Grid views, sorting, instant search, Starred & Tag filters, folder creation, rename/move/delete, and drag-and-drop local file import
- Rich inline File Preview modal for Markdown, Code/JSON, CSV tables, Images (zoom lightbox), and Audio/Notes with 1-click download & virtual path copy
- Bilingual `中文 / EN` toggle persisted in `localStorage`
- On-demand Nimi AI Drive Organizer & Document Assistant (`drive_assistant` text slot)
- Cross-app integration provider (`io.github.nimiplatform.openlist.files.v1`: `files.list_mounts`, `files.search`)

## Development

```bash
pnpm install
pnpm run dev:renderer   # http://127.0.0.1:4483
pnpm run typecheck
pnpm run test:app
pnpm run build
pnpm run build:web
pnpm exec nimi-app check --json
pnpm exec nimi-app pack --target desktop-universal --json
```

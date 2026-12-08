# Upgrading to 1.1 and rolling back

GistDock 1.1 adds Chrome-style tabs, persistent drafts and a new explorer. It upgrades the local database from **schema v1 to v2**.

## What the upgrade changes

| Item | Change |
|---|---|
| Database `%APPDATA%\app.gistdock.desktop\gistdock.db` | Two **new tables** are added: `workspace` (open tabs and explorer state, per account) and `drafts` (unsaved edits, per account). **No existing table or column is changed or removed.** `PRAGMA user_version` goes from 1 to 2. |
| Durability | `synchronous=FULL`. A write that is reported as committed survives a power loss, not just an app crash. |
| Settings | New keys are added *alongside* the old ones: `explorerWidth` (from `sidebarWidth`), `detailsPanelWidth` (from `detailWidth`), `startup`, `previewTabs`, and others. Old keys are kept. |
| Credentials | Unchanged (Windows Credential Manager, `GistDock / github:<login>`). |
| Collections, tags, favorites, activity, cache | Unchanged. |

## Automatic backup before migrating

The first time 1.1 opens a v1 database, it writes a consistent copy **before** changing anything:

```
%APPDATA%\app.gistdock.desktop\gistdock.db.bak-v1
```

- The copy is made with SQLite `VACUUM INTO`, which is safe with WAL and doesn't need the database to be idle.
- The copy is then **verified**: `PRAGMA integrity_check` must pass and `user_version` must equal 1.
- If the backup can't be written or verified, **the migration does not run** and the app reports the error.
- The migration runs inside a single transaction. A crash midway leaves the v1 database untouched.

## Rolling back to 1.0.0

The v1.0.0 installers are kept in `baseline/v1.0.0/`, with SHA-256 checksums.

**Option A — keep your 1.1 data (recommended).** Because v2 only adds tables, v1.0.0 opens a v2 database normally. Its migration code skips databases with `user_version >= 1`, and it never reads the new tables.
1. Quit GistDock from the tray menu.
2. Run `GistDock_1.0.0_x64-setup.exe` (or the 1.0.0 MSI).
3. Tabs and drafts are simply ignored by 1.0.0. They come back if you upgrade to 1.1 again.

This was verified with the real 1.0.0 executable; see [TESTING.md](TESTING.md#migration-and-rollback).

**Option B — restore the pre-upgrade database.**
1. Quit GistDock completely. Check that `gistdock.exe` is no longer running.
2. In `%APPDATA%\app.gistdock.desktop\`, rename `gistdock.db` to `gistdock.db.v2`, then delete `gistdock.db-wal` and `gistdock.db-shm`.
3. Copy `gistdock.db.bak-v1` to `gistdock.db`.
4. Install 1.0.0.

> **Option B discards drafts.** Any unsaved drafts made in 1.1 live only in the v2 database. Save them to GitHub, or copy them out, before restoring.

## Drafts: what is stored and where

- Drafts hold the **text you typed** in the in-tab editor. They are stored in the same local database as the gist cache, under your Windows profile. They are protected by your Windows account permissions but **not encrypted**, the same as cached gist contents.
- Drafts are scoped to the GitHub account that created them. Signing out keeps them for when that account signs in again.
- *Settings → Storage → Delete drafts* removes them. *Clear cache* does **not**.
- Drafts are never included in metadata backups.

## The Library + Reader layout (same 1.1 data, no database change)

This update changes only the user interface. The database schema stays at **v2**; no table or column is added, changed or removed, and GitHub, sign-in and sync are untouched.

| Item | What happens on first start |
|---|---|
| Open tabs | A pinned **Library** tab is added first. Your old **Home** and **Browse** tabs become the Library (if one was active, the Library is). Every gist tab, pinned tab and draft tab is kept with its file, view mode and scroll position. |
| Search tabs | **Kept exactly**, each with its own query, filters, match case / whole word, Titles/Contents, folded groups and scroll position. Several can be open. |
| Closed-tab history | Closed Home/Browse entries are dropped; closed gist and search tabs stay reopenable. |
| Settings | New keys are added (`libraryLayout`, `libraryExcerpts`, `showExtensions`, `libraryColumns`, `readingWidth`, `readingFont`, `libraryDocked`, `libraryDockedWidth`, `searchPreview`, `searchPreviewWidth`). **No existing key is changed or removed**; `density` keeps controlling row height. |
| Explorer state | Section, filters, sort and recent searches are kept. Two keys are added: `libGroup` and `libSearch`. |
| Drafts, collections, tags, favorites, cache, credentials | Unchanged. |

**Rolling back** to the previous build is safe: it ignores the Library tab and the new settings keys, and opens Home when no other tab is left.

A verified copy of the database was taken before this update (`baseline/pre-library-20261201/`, made with SQLite `VACUUM INTO` while the app was running, `PRAGMA integrity_check` = ok).

## 1.2.0: design B layout (same data, no database change)

1.2.0 changes only the user interface. The database schema stays at **v2**; GitHub, sign-in, sync and copy are untouched. On the first start a one-time settings update runs (marker key `uiLayout: 2`):

| Setting | Change |
|---|---|
| `libraryDocked` | Switched **on** (the gist sidebar sits beside readers), and `explorerCollapsed` set to false. It can be switched off again in *Settings → Library*; the update never runs twice. |
| `libraryDockedWidth` | 340 → **320**, only if it was still the 1.1 default (or unset). |
| `detailsPanelWidth` | 340 → **360**, only if it was still the 1.1 default (or unset). |
| `readingWidth` | Unchanged. The value `comfortable` now means 680 px centred (was 900 px left-aligned); `wide` (860 px) is new. |

No key is removed. Tabs, drafts, collections, favorites, the cache and credentials are unchanged.

**Rolling back to 1.1.0** is safe: 1.1 ignores `uiLayout` and reads the other keys as before (the sidebar stays on, as "Keep library docked"). A `readingWidth` of `wide` shows as full width in 1.1.

A verified copy of the database was taken before installing 1.2.0: `baseline/pre-1.2.0-20261202/` (local only). It holds the raw files and a `VACUUM INTO` copy made while 1.1.0 was running: `PRAGMA integrity_check` = ok, schema v2, 105 gist rows, 0 drafts.

## 1.2.3: comment titles (schema v2 → v3)

1.2.3 adds one table and changes nothing else:

| Item | Change |
|---|---|
| Database | New table `comment_titles` (`account`, `comment_id`, `gist_id`, `body_hash`, `title`, `source` = `builtin` / `ai` / `user`, `model`, `updated_at`; key `(account, comment_id)`) with an index on `(account, gist_id)`. **No existing table or column is changed or removed.** `PRAGMA user_version` goes from 2 to 3. |
| Backup | Before the upgrade, `gistdock.db.bak-v2` is written with `VACUUM INTO` and verified (`integrity_check`, `user_version` = 2), exactly like the v1 → v2 upgrade above. If it can't be written, the upgrade does not run. |
| Settings | New keys: `commentTitles` (on), `commentTitleProvider` (`builtin`), `ollamaModel` (none). Older versions ignore them. |
| GitHub | Nothing. Titles are local metadata; comments and gists are never modified. |

**Rolling back to 1.2.2** is safe: 1.2.2 opens a v3 database normally (its migrations only run for older versions) and never reads `comment_titles`. Titles come back if 1.2.3 is installed again. Restoring `gistdock.db.bak-v2` instead (Option B above, with `bak-v2`) also works but loses drafts written since the upgrade.

The migration is covered by `db::tests::migrates_v2_file_to_comment_titles_with_backup` (a v2 file with settings and a draft: upgraded, backup present, data intact, and the v2 tables still readable).

## 1.2.2: sync fixes (same data, no database change)

Schema **v2** is unchanged. One-time update of the saved workspace (explorer state `version: 2`): before 1.2.2 the Library search and the gist sidebar filter shared one text per section. That text moves to the Library search, and the sidebar filter starts empty. Sort, filters, grouping and every other setting are kept. Tabs and drafts are untouched.

**Rolling back to 1.2.1** is safe: 1.2.1 ignores the new `libQuery` field and `version` marker and shows the sidebar filter text as its shared search (empty after the update).

## 1.2.1: copy-first workspace (same data, no database change)

Only the user interface changes; schema **v2**, GitHub, sign-in, sync and copy are untouched. On the first start a one-time settings update runs (marker `uiLayout: 3`; from 1.1 it includes the 1.2.0 update too):

| Setting | Change |
|---|---|
| `readingWidth` | Now the **Preview** width, left-aligned. `comfortable` (the old default) or unset → **`wide`** (860 px). Narrow, Wide and Full width are kept. |
| `markdownView` | New, default `raw` (Markdown opens in Raw; `preview` opens it rendered). |
| `rawWrap` | New, default `true` (soft wrap in Raw view; Code view keeps `wordWrap`). |
| `readingMono` | Unchanged value; it now chooses the Raw font (Monospace / Proportional). |

Tabs saved with a per-file view keep it; a plain-text file saved as "preview" (1.2.0's Reading view) opens in Raw. No key is removed.

**Rolling back to 1.2.0** is safe: 1.2.0 ignores `markdownView` and `rawWrap`, reads `readingWidth` `wide` as 860 px centred, and the marker `uiLayout: 3` stops its own update from running again.

Backup before installing: `baseline/pre-1.2.1-20261202/` (local only): the raw files of the data folder (PowerShell copy) and a `VACUUM INTO` copy, `integrity_check` = ok, schema v2, 105 gist rows, 0 drafts.

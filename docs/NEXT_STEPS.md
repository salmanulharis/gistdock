# Next steps

Status as of 2 December 2026. The installed version is **1.1.0** with the Library + Reader layout.

Every item below has one of these labels:

| Label | Meaning |
|---|---|
| **Done** | Implemented, tested and in the installed build |
| **Bug** | Confirmed in the installed app; not fixed yet |
| **Proposed** | Designed or measured, waiting for the owner's approval |
| **Idea** | Not designed yet; needs discussion first |
| **Decided: no** | Discussed and rejected; don't propose it again |

Nothing in sections 1–3 is implemented. Code changes start only after the owner approves the design.

---

## 1. UI/UX refinement (Proposed, pending approval)

### Direction (agreed)

- **Keep the familiar layout:** a proper, resizable gist sidebar beside the reader, Chrome-style tabs, a comfortable reader, one-click Copy, and all existing search, collections, favorites and shortcuts.
- **The goal is breathing room:** better spacing, typography, visual hierarchy and less clutter.
- **Not the goal:** removing or shrinking the sidebar, adding panels, or turning the app into a chat-style interface.
- Breathing room does not mean empty space. Simplicity does not mean hiding features.
- Avoid oversized cards, heavy rounding and IDE-like density.

### Design review

- **Mockups and findings:** [design/ui-refinement-2026-12-02.html](design/ui-refinement-2026-12-02.html). Open the file in a browser; it is self-contained.
  - Interactive before/after views at 1920, 1320 and 1100 px.
  - Dark and light themes.
  - Comments and Info panels.
  - Three variants of the same layout.
- **Privacy:** all titles and text in the mockups are invented. Only the title lengths and capitalisation match the real library.
- **Private online copy:** <https://claude.ai/artifact/W9TD848cr5rpWaWLVvyFFk>

### Recommendation: design B, "Layered"

The tables below are the spec to implement once B is approved.

**Sidebar and tabs**

| Element | 1.1.0 today | Proposed |
|---|---|---|
| Sidebar width | 340 px (drag 260–520) | 320 px (drag 280–520); double-click the edge to reset |
| Sidebar header | "Library / Open Library", segmented scopes, search, an 85 px empty Collections box | Filter field and one sort/filter button; text scope tabs; a single 40 px Collections row at the bottom |
| Sidebar rows | TXT badge, 13.5 px semibold title, date on its own line | No badge for plain text; 14/20 px regular title (up to 2 lines); date to the right; language shown only when it isn't plain text |
| Copy in the sidebar | 28 px icon on hover or selection | Replaces the date on hover and on the open gist; keyboard Ctrl+Enter unchanged |
| Selection | Two highlights possible (cursor and open gist) | One highlight: a subtle fill plus a 3 px accent pill |
| Tabs | 36 px tall, at most about 170 px wide, TXT badge, active tab one shade lighter | 40 px tall, 132–232 px wide, a file icon instead of the badge; the active tab joins the reading surface; extra tabs scroll instead of shrinking to 4 letters |

**Reader**

| Element | 1.1.0 today | Proposed |
|---|---|---|
| Header | Meta line, title (26/34 bold), toolbar, monospace file bar | Title (24/32 semibold), then a meta caption with the filename moved into it, then one toolbar; Monospace moves into the view menu |
| Reading text | 16/28, column 900 px (about 125 characters) | 17/28, column 680 px centred (about 90 characters); Narrow 600, Wide 860 and Full width stay available |

**Theme**

| Element | 1.1.0 today | Proposed |
|---|---|---|
| Dark surfaces | #161719 sidebar, #1e1f23 content, 1 px lines everywhere | #141517 base (tabs and sidebar), #1e1f23 reading surface with a rounded corner, #222327 panel; most lines removed |
| Dark text | #e7e8ec and one grey (#a3a9b3) | #e8e9ec titles, #d9dbe0 reading text, #a9aeb7 secondary, #868b95 tertiary |
| Light | #f3f3f1 sidebar, #fff content | #eef0f3 base, #fff reading surface, #fafbfc panel |

**Measured in the mockups** (1320 × 840 unless noted)

| | Today | Design B |
|---|---|---|
| Sidebar rows fully visible | 7 | 13 |
| Reading line with Comments open | 544 px | 584 px |
| Reading line with Comments open at 1920 | 900 px | 680 px |
| Comments at 1100 px | Covers the text | Docked beside the text |

At 1920 px the line is intentionally shorter: about 91 characters instead of 129.

**Rejected variants**

- **A "Refined"** is closest to today's look: lines kept, noise removed. It shows only 8 rows.
- **C "Compact"** uses one-line rows and shows 17. It works best as the existing *Compact* density setting on top of B, not as the default, because it truncates titles.

### Panel rule (Comments, History, Info)

The sidebar is never moved or hidden by a panel. The panel chooses its mode from the space actually left for the reader, not from the window width:

1. Dock it at its saved width (360 px) if the reader keeps at least 440 px.
2. Otherwise dock it at 300 px if the reader keeps at least 440 px.
3. Otherwise show it as a floating sheet over the reader. Esc closes it.

| Window | Sidebar | Reader | Panel |
|---|---|---|---|
| 1920 | 320 | 1240 | 360, docked |
| 1320 | 320 | 640 | 360, docked |
| 1100 | 320 | 480 | 300, docked |
| Under about 1060 | 320 | full | floating sheet |

Below about 900 px wide, Ctrl+B shows the sidebar over the reader, as today.

### Decisions needed from the owner

1. Design B as the default, with C as the *Compact* density option?
2. Copy in the sidebar: shown on hover and on the open gist (B), or faint on every row (A)?
3. Reading column of 680 px as the default, with 600 px *Narrow* available?
4. Turn the docked sidebar on by default, and switch it on for the owner? The setting is "Keep library docked", currently off by default.

### Decided: no

- **Automatic reformatting of plain text.** No guessed headings or lists: plain text is shown exactly as typed.
- **A sidebar that steps aside when a panel opens** (from the 1 December review). It is an unexpected layout change.
- **Icon-only rails, card grids in the sidebar, and chat-style comment bubbles.**
- **Replacing the sidebar with another structure.** Concept A's overlay-only quick library remains available, but the docked sidebar is the intended main layout.

---

## 2. Findings from the 2 December investigation

These were measured on the installed 1.1.0 app in dark mode with the real 104-gist library and "Keep library docked" turned on. Screenshots stayed local because they show real gist content. The setting was restored afterwards.

**Sidebar**
- TXT badges repeat on all 104 rows and on every tab, adding noise without information.
- "Library / Open Library" repeat the pinned Library tab. The empty Collections box takes 85 px of help text.
- Many titles are ALL CAPS. At 13.5 px semibold they turn into solid blocks.
- Only 7 rows fit at 1320 × 840, and 10 at 1920.

**Reader**
- The 900 px column gives about 125 characters a line at 16 px. Comfortable reading is 45–75, and about 80 is the practical upper limit (WCAG 1.4.8).
- Four rows of controls come before the text. The cyan Copy fill is the loudest element on screen.

**Tabs**
- 5 of 9 tab titles are cut even at 1920 px. At 1100 px most show only 4–6 letters.
- The active tab differs from the others by one shade.

**Overall**
- Dark surfaces are nearly identical (#161719 and #1e1f23), so 1 px lines do all the separating. This reads as IDE-like.
- One grey is used for all secondary text, so dates and counts compete with titles.

**Research used**
- Windows 11 type ramp (body 14/20, caption 12/16), Mica layering, and the guidance to use opaque panes for vertical navigation: Microsoft Learn, *Typography in Windows*, *Mica material*, *Acrylic material*.
- Line-length research: Baymard Institute, and Nanavati and Bias (2005, *Visible Language*).

---

## 3. Known UI bugs and accessibility issues

| # | Status | Issue |
|---|---|---|
| 1 | **Bug** | Docked list: filtering with content matches makes rows overlap (the virtualizer keeps stale row heights). |
| 2 | **Bug** | Docked list: the keyboard cursor and the open gist can both be highlighted, so two rows look selected. |
| 3 | **Bug** | The details panel floats over the text whenever the window is narrower than 1200 px, even when there is room. At 1100 px it cuts the gist title in half. |
| 4 | **Bug** | The docked list disappears without notice below 1000 px, and the tab-strip scrollbar becomes visible. |
| 5 | **Bug** | The hit line under a filtered row repeats the title when only the title matched. |
| 6 | Accessibility | Sidebar Copy is visible only on hover or selection, so keyboard users must know Ctrl+Enter. Design B shows it on the selected row, and its tooltip should name the shortcut. |
| 7 | Accessibility | Recheck contrast for the new tertiary grey (#868b95 dark, #686e77 light) with the axe scan after implementation. Both are designed for at least 4.5:1. |
| 8 | Accessibility | Truncated tab titles need the full title in a tooltip and in the accessible name. Verify this when changing tab widths. |

Bugs 1–5 will be fixed as part of section 1, or on their own if the redesign is postponed.

---

## 4. Remaining functional tests and polish

| Status | Item |
|---|---|
| Not tested | Forking a third-party gist live (see [LIVE_VERIFICATION.md](LIVE_VERIFICATION.md)) |
| Not tested | MSI installer, and uninstall of either installer |
| Not tested | Windows display scaling other than 100% |
| Not tested | Native notifications |
| Idea | Restoring the editor cursor after a restart (currently by design only scroll and view are restored) |
| Idea | Several signed-in accounts at once (data is already scoped per account) |
| Idea | Split view: two files side by side (needs separate approval) |
| Polish | A React `createRoot` warning appears once in the Vite dev log during the "several Search tabs" UI test. Tests pass; find the double mount. |
| Polish | Default global hotkey Ctrl+Alt+Space conflicts with another app on the owner's PC. Consider suggesting a free combination on first run. |

---

## 5. Version bump and release preparation

Do these after section 1 is approved, implemented and verified:

1. Bump the version to **1.2.0** in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`.
2. Add a `CHANGELOG.md` entry covering the UI refinement and the bug fixes.
3. Run `pnpm test:all` and `pnpm test:native`. Then do a live check on the real library at 1920, 1320 and 1100 px in both themes.
4. Back up app data, then build once with `pnpm tauri build` and install over 1.1.0. Confirm the data and workspace are preserved.
5. Record SHA-256 sums for the exe, the NSIS installer and the MSI in [TESTING.md](TESTING.md).
6. **Code signing (Idea):** the installers are unsigned, so Windows SmartScreen warns on first run. Decide whether to buy a certificate.
7. **GitHub release:** do not publish one until the owner asks. The repository is private.

---
inclusion: manual
---

# Development Journal (`/journal`)

The owner's development journal is `notes/kiro-journal.md`. It records design decisions and their reasons, blockers and resolutions, owner decisions on open questions, and technical discoveries.

## What you may do

- **Append** one new entry at the end of `notes/kiro-journal.md` when the owner runs `/journal` or when the journal hook (`.kiro/hooks/journal-remind.json`) fires after a session with significant progress, decisions or discoveries.
- No other write in `notes/`: never edit, move or delete any file there, and never change a past journal entry. Reading `notes/PRD.md` is allowed when a spec or the owner needs it (`core-rules.md`).

**Why:** `notes/` is the owner's private, git-ignored space. The journal is append-only so it stays a reliable record of what was decided and when.

## How to append

- Append with an append operation; do not rewrite the file.
- Do not reference the journal with a steering file reference: `notes/` is git-ignored and file references follow ignore rules, so the reference cannot resolve.
- Never `git add` the journal; `notes/` is not committed.
- Skip the entry when a session changed nothing worth recording.

## Entry format

```markdown
## YYYY-MM-DD — Entry title

**Context:** What triggered this entry.

**Decision/Progress/Blocker:** The main content.

**Impact:** What this affects downstream.

**References:** Specs, steering files, files changed, external sources.
```

Use the real date. Name owner decisions explicitly ("Owner decided: …") so they can be found later, and mark anything still open.

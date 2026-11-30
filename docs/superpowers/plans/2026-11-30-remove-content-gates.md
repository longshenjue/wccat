# Remove content gates implementation plan

> **For agentic workers:** Use superpowers:executing-plans for implementation; independent domains may use superpowers:dispatching-parallel-agents.

**Goal:** Implement the user's approval of the seven priority audit recommendations (1,2,3,4,5,7,8): usable content survives auxiliary missing material, incomplete translations and selection policy coupling.

**Architecture:** Keep provenance, edit revision and network safety checks. Make optional material and language diagnostics advisory. Preserve acquired prose and documents as independent usable inputs. Reuse existing data structures and introduce no new approval workflow.

**Tech Stack:** TypeScript / Next.js / SQLite / node:test.

**Spec:** User-approved audit in this chat, priority items 1,2,3,4,5,7,8.

## Global constraints
- No full test suite per user preference; run affected contract/integration tests, TypeScript, lint and build.
- No live paid AI, production data rewrite or deployment monitoring.
- Existing source identity and saved-edit conflict guards remain effective.

## Tasks
- [x] Export and column eligibility: missing optional images/comments/current research give advisory notices; publish/download actual saved copy. Backend job permits known user-selected columns before acquisition. Keep unknown columns rejected. Test real export/publication and job entry behavior.
- [x] Translation: retain good fields and complete identity-safe structure when auxiliary strings/rows are missing or include untranslated terms. Surface partial issues and retry only affected fields without discarding good prose; retain partial output when a bounded repair fails. Exercise identity rejection, partial replies, failure and cached read paths.
- [x] Generated prose: eliminate destructive regex cleanup; existing editor diagnostics may flag wording without altering it. Regression for real evidence limitations and generated paragraphs.
- [x] Hourly analysis: a valid detailed body survives absent summary; status records incompleteness. No invented summaries or fallback prose.
- [x] Daily selection: use genuine research/current article bodies as explanatory evidence, independently of AI availability. Do not make one topic's research flag a report-wide prerequisite for other supported topics. Keep the existing target of three supported stories.
- [x] Integrate affected consumers and tests, focused verification, fresh read-only review; commit completed changes.

**Review and browser findings:** Fixed research-only daily reader transport: project current article text/citations separately from private research diagnostics. Verified article-only daily UI, missing-material publication and actual PNG export, partial English preview/download. Independent review also caught and resolved related-stage article omission in English generation and metadata-only ghost translations. Final verification recorded below after checks.

**Final checks:** 196 targeted tests passed across 32 affected contract/integration suites (not the full test suite). TypeScript and production build passed; ESLint has zero errors and the existing image warning. Local Chrome QA used an isolated development database and disabled AI credentials: optional-image/comment draft prepared a publication and exported PNG, a cached partial English report previewed with an enabled download control, and public `/daily` displayed the acquired article body/link without AI. Fresh review findings were resolved. No production history or credentials were modified, and no live AI generation or deployment monitoring was performed.

**Final review followup:** Related-stage public article text/citations now render inside that stage's details. Its new projection-to-render regression and 11 adjacent cases pass (12/12). TypeScript, affected-file lint and production build pass again after this last fix; reviewer confirmed no remaining findings.

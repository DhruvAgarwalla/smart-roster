# Approach note

The hard part of this problem is that most brands have one owner, many run every day, and every owner needs a weekly off. So relief cover is the centre of the design, not an afterthought.

**Solution.** A rule-based engine builds the month and repairs gaps by moving weekly offs and swapping cover. A separately written validator checks the result and explains every issue. When something changes, the app shows what broke, ranks fixes it has already simulated, and changes as little as possible.

**Architecture.** Next.js and TypeScript, with Supabase Postgres for storage. The engine has no framework or database code, so the browser previews edits with the same code the server uses before publishing.

**Key decisions**

- *Rules, not AI, assign the work.* The result must be valid and repeatable, and each choice must be explainable.
- *Generator and validator are separate.* The validator caught real generator bugs during development.
- *Gaps are never hidden.* If cover is impossible, the manager sees why and decides.
- *Each roster version is saved whole.* A version cannot be half-saved, and an older one can be restored.
- *Checked against an optimal solver.* The engine matched the fewest possible gaps in 9 of 10 test cases.

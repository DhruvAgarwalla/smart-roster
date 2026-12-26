# Smart Roster

Plans monthly rosters for a team that covers many brands, checks them against every rule, and helps fix gaps when something changes.

The sample data has 37 people, 25 brands, 4 pods and 5 processes. All names are fictional.

**Live app:** https://smart-roster-three.vercel.app (one-click demo sign-in, no password)

## Try it

Choose **Continue as operations manager**. Then:

1. **Changes**: pick one of the four ready-made changes, such as "The only owner is away".
2. The roster shows what broke. Open a red gap to see ranked fixes and why other people were ruled out.
3. Use a fix, save it to a draft, and publish.
4. Go to February and generate a new month.
5. **Reset sample data** puts everything back.

## Run it locally

Needs Node 20.9 or later.

```
npm install
npm run dev
```

Open http://localhost:3000. With no settings, data is kept in `.data/db.json`.

| Command | What it does |
| --- | --- |
| `npm test` | Rule, engine and change tests, including 200 random teams |
| `npm run e2e` | Browser tests (run `npx playwright install chromium` once first) |
| `npm run typecheck` | Type check |

## Deploy

1. Create a Supabase project and run `supabase/schema.sql` in its SQL editor.
2. Import this repository in Vercel.
3. Add the variables from `.env.example`: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (the project's secret key), `SESSION_SECRET` and `CRON_SECRET`.
4. Deploy and open the site. The first sign-in fills in the sample data.

`vercel.json` runs the server in Mumbai (`bom1`). Change it to the region nearest your Supabase project, because each action makes several database requests.

Free Supabase projects can pause after a week with little activity. `vercel.json` sends one request a day to reduce that risk; it is not a guarantee.

## How it is built

| Part | Where |
| --- | --- |
| Rules about demand, absence and who may cover | `lib/engine/demand.ts` |
| Generator | `lib/engine/generate.ts` |
| Validator, written separately from the generator | `lib/engine/validate.ts` |
| Change impact, ranked fixes, scenarios | `lib/engine/change.ts` |
| Storage: Supabase or a local file, behind one interface | `lib/server/store.ts` |
| Screens | `components/` |

The engine is plain TypeScript with no framework or database code. The browser uses it to preview edits and the server uses the same code to check again before publishing.

## Assumptions

The brief leaves these open. The ones marked * can be changed in Setup.

- Everyone gets one weekly off in each full Monday to Sunday week. Leave does not count as the weekly off.
- Six working days in a row is preferred and nine is the hard limit.* With a hard limit of six, a weekly off could almost never move later or earlier without affecting the following weeks.
- Each process takes a share of a person's day.* Nobody goes over 100%.*
- A person works one shift a day, and it must contain the hours of everything they cover.*
- Each pod has a reliever.* Pod leads cover only as a last resort.*
- Working on a company holiday earns one comp-off, valid for 60 days.*
- The holiday list and comp-off policy are samples, not legal advice.

## How we think about it

**1. How did you model employees, brands, processes, pods, and their relationships?**
The unit being scheduled is a *brand-process*, such as Customer Support for one brand. It holds the operating calendar, minimum staff, hours and load. Assignments link people to brand-processes with optional dates. Brands and people each belong to a pod. The brand's operating calendar and a person's working schedule are separate, so neither is inferred from the other.

**2. How does your system generate a roster and determine whether it satisfies the required constraints?**
It works out demand per day, locks leave and fixed days, places weekly offs, assigns cover, then repairs gaps by moving offs and swapping cover. It keeps a change only if the whole roster scores better, and one gap always outweighs any number of preferences. A separate validator then checks every rule. Publishing runs it again on the server.

**3. How did you handle the difference between single-resource brands and brands with multiple employees?**
They use the same data and logic. The difference is who is available to cover: a shared brand has trained colleagues, while a single owner depends on relief. People whose absence is hardest to cover get their weekly offs placed first.

**4. What happens when an employee manages all processes for a brand but is unavailable on a required working day?**
Every process they own is flagged for that day. The app simulates each possible fix and ranks them: named backup, colleague on the brand, the pod's reliever, other relievers, trained colleagues, then the pod lead. It can also move someone's weekly off. The manager chooses.

**5. How does your system handle conflicting requirements or insufficient staffing?**
Mandatory rules beat preferences. If cover is impossible, the gap stays visible with a reason for each trained person. The app never cancels a leave or weekly off to hide it. Publishing with a gap needs a written reason, which is kept.

**6. Which parts of the process did you automate, and which did you leave under human control? Why?**
Generating, checking and suggesting are automatic. Approving leave, choosing a fix, accepting a gap and publishing stay with people, because they affect staff and clients and depend on things the data does not hold.

**7. If the company doubled its team and brand count, what would you change about your solution?**
Plan each pod separately and then share relievers between pods, move generation to a background job, and try an optimiser for the hardest months. I would also show only the affected pod on screen by default.

**8. If you had one additional week to work on this, what would you improve first?**
Replace the assumed load percentages with real ticket volumes, since every overlap check depends on them. Then add pod lead approval and notifications when a published roster changes.

## How good are the rosters?

I compared the engine with the OR-Tools solver, which can prove the fewest gaps possible. Pod leads were left out to make it harder. To repeat this, see `scripts/compare_optimal.py`.

| Month | Relievers | Engine gaps | Fewest possible |
| --- | --- | --- | --- |
| Jan 2027 | 0 | 4 | 0 |
| Jan 2027 | 1, 2, 3 or 4 | 0 | 0 |
| Feb 2027 | 0 to 4 | 0 | 0 |

The engine matched the best possible result in 9 of 10 cases, in 1.3 to 4 seconds. It is not guaranteed to find the best roster.

## Known limits

- Data edits and the roster are saved in two steps. If the second fails, the app shows that the roster no longer matches setup and offers to update it.
- The demo sign-in is one click. Set `DEMO_LOGIN=false` to require passwords. Real use would need individual accounts.
- Sunday offs are shared within a month, not tracked across months.
- Not built: notifications, pod lead approval, Google Sheets export and side-by-side comparison of alternative plans.

## License

MIT. See [LICENSE](LICENSE).

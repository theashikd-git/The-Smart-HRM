# AI Workflow

How AI assistance is used on Smart HRM.

1. **Source**: the proposal PDF is the only requirements source. No invented facts; unknowns are marked TBD.
2. **Planning docs**: `plan.md`, `task.md`, `tracker.md`, `AGENTS.md`, this file.
3. **Approval gate**: the module build order is shown to the owner (X-Pie) and approved before any code is built.
4. **Per module loop**
   1. Add the module's tasks to `task.md` (Database, Backend, Frontend, Roles).
   2. Build in that order, one small commit per step: `feat(module): message`.
   3. Tick tasks in `task.md`; add a line to `tracker.md` (date, module, what was done, who).
   4. Report in two lines: what was built and how to test it.
   5. Wait for the owner to say "next".
5. **Git rules**: author name X-Pie; no backdating; no history rewriting.
6. **Finish**: write the README (setup, run, test, structure, roles).
7. **Human review**: the owner reviews every module before the next begins.

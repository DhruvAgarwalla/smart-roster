"""Compares the engine's coverage gaps with the fewest possible, found by the OR-Tools CP-SAT solver.
pip install ortools; npx tsx scripts/export-instance.ts cases.json; python scripts/compare_optimal.py cases.json"""
import json, sys
from collections import defaultdict
from ortools.sat.python import cp_model

print("| Month | Relievers | Engine gaps | Fewest possible | Engine time |\n| --- | --- | --- | --- | --- |")
for c in json.load(open(sys.argv[1])):
    m = cp_model.CpModel(); P, D, B, S = len(c["can"]), len(c["need"]), len(c["load"]), len(c["shifts"])
    w = {(p, d): m.new_bool_var("") for p in range(P) for d in range(D)}
    cover, gaps = defaultdict(list), []
    for p in range(P):
        for d in range(D):
            if c["away"][p][d]: m.add(w[p, d] == 0)
            s = [m.new_bool_var("") for _ in range(S)]; m.add(sum(s) <= 1); terms = []
            for b in range(B):
                if c["need"][d][b] and c["can"][p][b]:
                    y = m.new_bool_var(""); m.add(y <= w[p, d]); m.add(y <= sum(s[k] for k in range(S) if c["shifts"][k][b]))
                    cover[d, b].append(y); terms.append(c["load"][b] * y)
            if terms: m.add(sum(terms) <= 100)
        weeks = defaultdict(list)
        for d in range(D): weeks[c["week"][d]].append(d)
        for ds in weeks.values():
            free = [d for d in ds if not c["away"][p][d]]
            if len(ds) == 7 and free: m.add(sum(w[p, d] for d in free) <= len(free) - 1)
        n = c["maxRun"] + 1
        for d in range(D - n + 1): m.add(sum(w[p, d + k] for k in range(n)) <= n - 1)
    for d in range(D):
        for b in range(B):
            if c["need"][d][b]:
                g = m.new_int_var(0, c["need"][d][b], ""); m.add(g >= c["need"][d][b] - sum(cover[d, b])); gaps.append(g)
    m.minimize(sum(gaps)); sol = cp_model.CpSolver(); sol.parameters.max_time_in_seconds = 45; sol.parameters.num_workers = 4
    st = sol.solve(m); lo, hi = round(sol.best_objective_bound), round(sol.objective_value)
    print(f"| {c['month']} | {c['relievers']} | {c['engineGaps']} | {hi if lo == hi else f'{lo} to {hi}'} | {c['engineMs']} ms |", flush=True)
    assert c["engineRuleBreaks"] == 0

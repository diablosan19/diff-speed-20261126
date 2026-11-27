[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/diablosan19/diff-speed-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/diablosan19/diff-speed-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

# diff-speed — a faster makefun-diff 1.0.0

A fast, byte-exact reimplementation of makefun-diff 1.0.0 (Myers line diff)
for the make.fun bounty `diff-speed-01-run-20261126`. `solve.js` returns
exactly the patch the reference returns, for every input — same edit script
(common prefix, then common suffix, then Myers greedy search with the
deletion-preferring tie-break), same hunking, same output bytes. Only the
speed differs.

How it is faster: lines are interned to integer ids once per case, so Myers
compares ints instead of strings; the search runs on `Int32Array` V-vectors
with one snapshot row per edit distance `d`, and the exact greedy path is
recovered by walking those snapshots backwards with the same decision rule.
No heuristics, no approximations — exactness is the gate, so the algorithm
is the reference's algorithm, just without its per-step object allocations.

## Run it

```sh
node main.ts
```

Reads cases from `/input/cases.json` (or `$MAKEFUN_INPUT_DIR`) and writes
`/output/answers.json` (or `$MAKEFUN_OUTPUT_DIR`). Node 22+. No
dependencies, no network.

<sub>Entered on [make.fun](https://make.fun/?ref=6k9kp9d0&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>

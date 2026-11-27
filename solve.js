// Fast, byte-exact reimplementation of makefun-diff 1.0.0 (Myers line diff).
//
// Semantics (from the kit's RULES.txt): a text is cut after every '\n' (a '\r'
// stays part of its line); a last line without '\n' is a line too. The edit
// script keeps the common prefix, then the common suffix of what is left; in
// between, Myers' greedy search keeps, on each diagonal, the path reaching
// furthest into the old text, and when a deletion and an insertion reach the
// same point the deletion wins. The patch lists deletions before insertions
// in each change run, shows up to 3 kept lines around a run, and merges runs
// at most 6 kept lines apart into one hunk. A line with no trailing newline
// is written with one and followed by a '%' line.
//
// Speed: lines are interned to integer ids once per case (string comparison
// happens once, at the Map, never inside Myers); Myers runs on Int32Array
// V-vectors with one snapshot row per edit distance d, and the exact greedy
// path is recovered by walking those snapshots backwards with the same
// deletion-preferring decision rule. No heuristics: every answer is the
// reference's, byte for byte.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** Scratch snapshot buffer, reused across run() calls (grows, never shrinks). */
let snapBuf = null;
let snapCap = 0;

/**
 * Myers' greedy search over the middle slices a[0..n), b[0..m) (already
 * trimmed of their common prefix/suffix). Returns the edit runs
 * [{ kind, count }] of the middle, in order.
 */
function myersRuns(a, b, n, m) {
  if (n === 0) return m === 0 ? [] : [{ kind: INSERT, count: m }];
  if (m === 0) return [{ kind: DELETE, count: n }];

  const max = n + m;
  const off = max + 1;
  // Vp/Vc hold this d and the previous d, indexed by diagonal + off; -1 is
  // "no path on this diagonal".
  let Vp = new Int32Array(2 * max + 3).fill(-1);
  let Vc = new Int32Array(2 * max + 3).fill(-1);
  // Snapshots: row d starts at d*d and holds V_d[k] at d*d + (k + d).
  let S = snapBuf;

  // d = 0: the snake from (0, 0); y == x on diagonal 0.
  let x = 0;
  const lim0 = n < m ? n : m;
  while (x < lim0 && a[x] === b[x]) x++;
  Vp[off] = x;
  if (x >= n && x >= m) return [{ kind: KEEP, count: x }];
  if (1 > snapCap) {
    S = new Int32Array(1 << 20);
    snapBuf = S;
    snapCap = 1 << 20;
  }
  S[0] = x;

  let D = -1;
  let kF = 0;
  outer:
  for (let d = 1; d <= max; d++) {
    const base = d * d;
    const need = base + 2 * d + 1;
    if (need > snapCap) {
      let nc = snapCap * 2;
      while (nc < need) nc *= 2;
      const ns = new Int32Array(nc);
      ns.set(S);
      S = ns;
      snapBuf = S;
      snapCap = nc;
    }
    let idx = off - d;
    let w = base;
    for (let k = -d; k <= d; k += 2, idx += 2, w += 2) {
      const x1 = Vp[idx - 1];
      const x2 = Vp[idx + 1];
      let xx;
      if (x1 >= 0 && x1 < n) {
        // Deletion candidate: one old line past the (d-1)-path on k-1.
        if (x2 >= 0 && (x2 - k - 1) < m) xx = x1 >= x2 - 1 ? x1 + 1 : x2;
        else xx = x1 + 1;
      } else if (x2 >= 0 && (x2 - k - 1) < m) {
        // Insertion candidate: one new line past the (d-1)-path on k+1.
        xx = x2;
      } else {
        Vc[idx] = -1;
        S[w] = -1;
        continue;
      }
      // The snake: follow equal lines as far as they go. lim is the single
      // bound (x < n and y = x - k < m, i.e. x < m + k).
      let lim = n;
      const lk = m + k;
      if (lk < lim) lim = lk;
      while (xx < lim && a[xx] === b[xx - k]) xx++;
      Vc[idx] = xx;
      S[w] = xx;
      // First path (d ascending, k ascending) to reach both ends wins.
      if (xx >= n && xx - k >= m) {
        D = d;
        kF = k;
        break outer;
      }
    }
    const t = Vp;
    Vp = Vc;
    Vc = t;
  }
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Backtrack the exact greedy path: at each d, recompute the same
  // deletion-preferring decision from the snapshot row d-1, then measure the
  // snake that followed it. Segments are collected in reverse and merged.
  const rev = [];
  const pushRev = (kind, count) => {
    const last = rev[rev.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else rev.push({ kind, count });
  };
  x = n;
  let k = kF;
  for (let d = D; d >= 1; d--) {
    const base = (d - 1) * (d - 1);
    // Diagonals outside [-(d-1), d-1] hold no (d-1)-path: read them as -1.
    const x1 = k >= -(d - 2) ? S[base + (k - 1) + (d - 1)] : -1;
    const x2 = k <= d - 2 ? S[base + (k + 1) + (d - 1)] : -1;
    const canR = x1 >= 0 && x1 < n;
    const canA = x2 >= 0 && (x2 - k - 1) < m;
    if (!canR && !canA) throw new Error('makefun-diff: backtrack reached a dead end');
    const del = canR && (!canA || x1 >= x2 - 1);
    let xPrev;
    if (del) xPrev = x1;
    else xPrev = x2;
    const xe = del ? xPrev + 1 : xPrev;
    const snake = x - xe;
    if (snake > 0) pushRev(KEEP, snake);
    pushRev(del ? DELETE : INSERT, 1);
    x = xPrev;
    k = del ? k - 1 : k + 1;
  }
  if (x > 0) pushRev(KEEP, x);
  rev.reverse();
  return rev;
}

/** makefun-diff 1.0.0's answer for one case's input { old, new }. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldText = input.old;
  const newText = input.new;

  // Tokenize: cut after every '\n'. parts[i] is a line without its '\n'
  // (except a bare last line, which has none). Intern each distinct line
  // content to an id; a bare last line gets a negative id so it can never
  // equal a '\n'-terminated line with the same content.
  const op = oldText.split('\n');
  const np = newText.split('\n');
  const oLast = op.length - 1;
  const nLast = np.length - 1;
  const oBare = op[oLast] !== '';
  const nBare = np[nLast] !== '';
  const oN = oBare ? op.length : op.length - 1;
  const nN = nBare ? np.length : np.length - 1;

  const ids = new Map();
  const bareIds = new Map();
  const a = new Int32Array(oN);
  const b = new Int32Array(nN);
  for (let i = 0; i < oN; i++) {
    const s = op[i];
    if (i < oLast) {
      let id = ids.get(s);
      if (id === undefined) {
        id = ids.size;
        ids.set(s, id);
      }
      a[i] = id;
    } else {
      let id = bareIds.get(s);
      if (id === undefined) {
        id = bareIds.size;
        bareIds.set(s, id);
      }
      a[i] = -(id + 1);
    }
  }
  for (let i = 0; i < nN; i++) {
    const s = np[i];
    if (i < nLast) {
      let id = ids.get(s);
      if (id === undefined) {
        id = ids.size;
        ids.set(s, id);
      }
      b[i] = id;
    } else {
      let id = bareIds.get(s);
      if (id === undefined) {
        id = bareIds.size;
        bareIds.set(s, id);
      }
      b[i] = -(id + 1);
    }
  }

  // Common prefix, then common suffix of what is left.
  let prefix = 0;
  const pLim = oN < nN ? oN : nN;
  while (prefix < pLim && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < oN - prefix && suffix < nN - prefix && a[oN - 1 - suffix] === b[nN - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  const mid = myersRuns(a.subarray(prefix, oN - suffix), b.subarray(prefix, nN - suffix), oN - prefix - suffix, nN - prefix - suffix);
  for (const r of mid) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  if (suffix > 0) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === KEEP) last.count += suffix;
    else runs.push({ kind: KEEP, count: suffix });
  }

  // Change runs: stretches of deletions/insertions between kept lines.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // Hunks: change runs at most 6 kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }

  // The patch. A line is pushed as (op, content, newline-or-'%') pieces so
  // the join, not concatenation, builds the output.
  const out = [`makefun-diff/1 old=${oN} new=${nN} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  const line = (mark, part, hasNL) => {
    out.push(mark, part, hasNL ? '\n' : '\n%\n');
  };
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, oN - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) line('=', op[at], at < oLast);
      for (let i = 0; i < c.dels; i++) line('-', op[c.o + i], c.o + i < oLast);
      for (let i = 0; i < c.ins; i++) line('+', np[c.p + i], c.p + i < nLast);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) line('=', op[at], at < oLast);
  }
  return out.join('');
}

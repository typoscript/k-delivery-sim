// Lane counts and one-way streets for the road graph (build-suwon-map.mjs).

const LANE_M = 3.2;
const SHOULDER_M = 1.4;

/**
 * Carriageway width (m): from the OSM `lanes` tag when present (lanes x 3.2m + shoulders, never more than 30% wider
 * than the class width so a road does not grow into the real buildings beside it); a one-way arterial without a lane
 * count is one half of a dual carriageway, so it is narrower than the two-way class width.
 */
export function roadWidthOf(cls, oneway, lanes) {
  let w = cls.width;
  if (lanes > 0) w = Math.min(Math.max(lanes * LANE_M + SHOULDER_M, 5.6), Math.min(22, cls.width * 1.3));
  else if (oneway && cls.major) w = Math.max(7.2, cls.width * 0.7);
  return Math.round(w * 10) / 10;
}

/** Strongly connected components of the driving graph (iterative Tarjan); returns comp id per node index */
export function drivingComponents(nodeCount, edges) {
  const out = Array.from({ length: nodeCount }, () => []);
  for (const e of edges) {
    out[e.a].push(e.b);
    if (!e.oneway) out[e.b].push(e.a);
  }
  const index = new Int32Array(nodeCount).fill(-1);
  const low = new Int32Array(nodeCount);
  const onStack = new Uint8Array(nodeCount);
  const comp = new Int32Array(nodeCount).fill(-1);
  const stack = [];
  let next = 0;
  let comps = 0;
  for (let s = 0; s < nodeCount; s++) {
    if (index[s] !== -1 || out[s].length === 0) continue;
    const work = [[s, 0]];
    index[s] = low[s] = next++;
    stack.push(s);
    onStack[s] = 1;
    while (work.length) {
      const top = work[work.length - 1];
      const v = top[0];
      if (top[1] < out[v].length) {
        const w = out[v][top[1]++];
        if (index[w] === -1) {
          index[w] = low[w] = next++;
          stack.push(w);
          onStack[w] = 1;
          work.push([w, 0]);
        } else if (onStack[w]) low[v] = Math.min(low[v], index[w]);
        continue;
      }
      work.pop();
      if (work.length) {
        const u = work[work.length - 1][0];
        low[u] = Math.min(low[u], low[v]);
      }
      if (low[v] === index[v]) {
        let w;
        do {
          w = stack.pop();
          onStack[w] = 0;
          comp[w] = comps;
        } while (w !== v);
        comps++;
      }
    }
  }
  return comp;
}

/**
 * Turns one-way edges back into two-way ones until every junction can reach every other legally (a car or the
 * navigator never ends up somewhere it cannot drive out of). When a one-way carriageway (1..4 lanes) opens to
 * two-way traffic, its lane count is doubled so a 2- or 3-lane carriageway does not shrink into a 2-lane street.
 * Returns how many edges were relaxed.
 */
export function relaxOneWays(edges) {
  let nodeCount = 0;
  for (const e of edges) nodeCount = Math.max(nodeCount, e.a + 1, e.b + 1);
  let relaxed = 0;
  for (let round = 0; round < 1000; round++) {
    const comp = drivingComponents(nodeCount, edges);
    const size = new Map();
    for (let i = 0; i < nodeCount; i++) if (comp[i] >= 0) size.set(comp[i], (size.get(comp[i]) ?? 0) + 1);
    if (size.size <= 1) break;
    let main = -1;
    let best = -1;
    for (const [c, n] of size) if (n > best) (best = n), (main = c);
    let changed = 0;
    for (const e of edges) {
      if (e.oneway && (comp[e.a] !== main || comp[e.b] !== main)) {
        e.oneway = false;
        if (e.lanes > 0 && e.lanes <= 4) e.lanes = Math.min(8, e.lanes * 2);
        changed++;
      }
    }
    relaxed += changed;
    if (changed === 0) break;
  }
  return relaxed;
}

/**
 * Korean OSM dual carriageways sometimes tag the combined two-way lane total (6..8) on each one-way half. When a
 * one-way edge has >= 6 lanes and an opposite-direction parallel one-way edge of the same street lies within 60 m,
 * halve it back to the per-direction lane count. Returns how many edges were adjusted.
 */
export function fixDualCarriagewayLanes(edges, nodes) {
  const byName = new Map();
  for (const e of edges) {
    if (!e.oneway || !e.name) continue;
    const list = byName.get(e.name);
    if (list) list.push(e);
    else byName.set(e.name, [e]);
  }
  let fixed = 0;
  for (const list of byName.values()) {
    if (list.length < 2) continue;
    for (const e of list) {
      if (!(e.lanes >= 6)) continue;
      const a = nodes[e.a];
      const b = nodes[e.b];
      const mx = (a.x + b.x) / 2;
      const mz = (a.z + b.z) / 2;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      const hasOpposite = list.some((o) => {
        if (o === e) return false;
        const oa = nodes[o.a];
        const ob = nodes[o.b];
        const omx = (oa.x + ob.x) / 2;
        const omz = (oa.z + ob.z) / 2;
        if (Math.hypot(omx - mx, omz - mz) > 60) return false;
        const odx = ob.x - oa.x;
        const odz = ob.z - oa.z;
        const olen = Math.hypot(odx, odz) || 1;
        return (dx * odx + dz * odz) / (len * olen) < -0.7;
      });
      if (hasOpposite) {
        e.lanes = Math.round(e.lanes / 2);
        fixed++;
      }
    }
  }
  return fixed;
}

/**
 * Propagates OSM `lanes` across segments of the same named street (`name + highway + oneway`): when some segments of
 * a road (e.g. 정조로, 효원로, 매영로) carry `lanes` and neighbouring segments of the same street do not, untagged
 * segments inherit the median lane count of the tagged segments. Returns how many edges were filled.
 */
export function propagateStreetLanes(edges) {
  const groups = new Map();
  for (const e of edges) {
    if (!e.name) continue;
    const k = `${e.name}|${e.highway}|${e.oneway ? 1 : 0}`;
    const list = groups.get(k);
    if (list) list.push(e);
    else groups.set(k, [e]);
  }
  let filled = 0;
  for (const list of groups.values()) {
    const tagged = [];
    for (const e of list) if (e.lanes > 0) tagged.push(e.lanes);
    if (tagged.length === 0 || tagged.length === list.length) continue;
    tagged.sort((a, b) => a - b);
    const median = tagged[tagged.length >> 1];
    for (const e of list) {
      if (!(e.lanes > 0)) {
        e.lanes = median;
        filled++;
      }
    }
  }
  return filled;
}

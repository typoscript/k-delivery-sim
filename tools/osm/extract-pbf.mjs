// Cuts the Suwon caches out of a Geofabrik extract instead of asking the (often overloaded) Overpass servers:
//   node tools/osm/extract-pbf.mjs [cache/south-korea-latest.osm.pbf]
// Writes cache/suwon-raw.json, suwon-crossings.json, suwon-shops.json, suwon-grounds.json and suwon-places.json in
// the same Overpass JSON shape (`out body geom`) fetch-suwon.mjs saves, so build-suwon-map.mjs reads them unchanged.
// The feature filters below mirror the Overpass queries of fetch-suwon.mjs: change both together.

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPbfFile } from './pbf.mjs';
import { SUWON_BBOX } from './suwon-config.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PBF = process.argv[2] ?? join(HERE, 'cache', 'south-korea-latest.osm.pbf');
/** Nodes this far (degrees, ~2km) outside the box are kept for the geometry of ways crossing its edge */
const MARGIN_DEG = 0.02;

const ROADS = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$/;
const FOOD = /^(restaurant|fast_food|cafe|food_court|ice_cream|pub|bar)$/;
const SERVICES = /^(pharmacy|bank|clinic|dentist|doctors|hospital|cafe|restaurant|fast_food|bar|pub|ice_cream|post_office|veterinary|kindergarten|library|police|fire_station|community_centre|cinema)$/;

/** One filter set per cache file: which nodes / ways / relations (by tags) go in */
export const OUTPUTS = {
  'suwon-raw.json': {
    node: (t) =>
      t.highway === 'traffic_signals' ||
      t.highway === 'bus_stop' ||
      FOOD.test(t.amenity) ||
      /^(bakery|pastry|confectionery|deli|convenience)$/.test(t.shop) ||
      t.amenity === 'fuel',
    way: (t) =>
      ROADS.test(t.highway) ||
      !!t.building ||
      /^(park|garden|playground)$/.test(t.leisure) ||
      /^(grass|recreation_ground|village_green)$/.test(t.landuse) ||
      t.natural === 'water' ||
      /^(river|stream|canal)$/.test(t.waterway) ||
      t.highway === 'pedestrian' ||
      t['area:highway'] === 'pedestrian' ||
      FOOD.test(t.amenity) ||
      t.amenity === 'fuel' ||
      (t.landuse === 'residential' && !!t.name),
    relation: (t) => !!t.building || t.leisure === 'park' || t.natural === 'water' || (t.landuse === 'residential' && !!t.name),
  },
  'suwon-crossings.json': {
    node: (t) => t.highway === 'crossing',
    way: (t) => t.footway === 'crossing',
  },
  'suwon-shops.json': {
    node: (t) =>
      !!t.name && (!!t.shop || SERVICES.test(t.amenity) || !!t.office || /^(fitness_centre|sports_centre)$/.test(t.leisure)),
  },
  'suwon-grounds.json': {
    way: (t) => t.amenity === 'parking' || /^(pitch|track)$/.test(t.leisure) || /^(wall|fence|retaining_wall)$/.test(t.barrier),
  },
  'suwon-places.json': {
    node: (t) => /^(suburb|quarter|neighbourhood)$/.test(t.place) || t.railway === 'station',
  },
};

const B = SUWON_BBOX;
const inBox = (lat, lon) => lat >= B.south && lat <= B.north && lon >= B.west && lon <= B.east;
const inMargin = (lat, lon) =>
  lat >= B.south - MARGIN_DEG && lat <= B.north + MARGIN_DEG && lon >= B.west - MARGIN_DEG && lon <= B.east + MARGIN_DEG;

// --- node store: ids come sorted in a PBF file -> parallel growable arrays + binary search
let nIds = new Float64Array(1 << 20);
let nLat = new Float64Array(1 << 20);
let nLon = new Float64Array(1 << 20);
let nCount = 0;
let sorted = true;
function storeNode(id, lat, lon) {
  if (nCount === nIds.length) {
    const grow = (a) => {
      const b = new Float64Array(a.length * 2);
      b.set(a);
      return b;
    };
    nIds = grow(nIds);
    nLat = grow(nLat);
    nLon = grow(nLon);
  }
  if (nCount > 0 && id < nIds[nCount - 1]) sorted = false;
  nIds[nCount] = id;
  nLat[nCount] = lat;
  nLon[nCount] = lon;
  nCount++;
}
function findNode(id) {
  let lo = 0;
  let hi = nCount - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const v = nIds[mid];
    if (v === id) return mid;
    if (v < id) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

const taggedNodes = []; // in-box nodes with tags
const ways = new Map(); // id -> { refs, tags, inBox }
const relations = []; // { id, members, tags }
let timestamp = '';

const t0 = Date.now();
let lastPct = -1;
readPbfFile(
  PBF,
  {
    header: (h) => (timestamp = h.timestamp),
    node(id, lat, lon, tags) {
      if (!inMargin(lat, lon)) return;
      storeNode(id, lat, lon);
      if (tags && inBox(lat, lon)) taggedNodes.push({ type: 'node', id, lat: +lat.toFixed(7), lon: +lon.toFixed(7), tags });
    },
    way(id, refs, tags) {
      let any = false;
      let box = false;
      for (const r of refs) {
        const i = findNode(r);
        if (i < 0) continue;
        any = true;
        if (inBox(nLat[i], nLon[i])) {
          box = true;
          break;
        }
      }
      if (any) ways.set(id, { refs, tags, inBox: box });
    },
    relation(id, members, tags) {
      if (!tags) return;
      const wanted = Object.values(OUTPUTS).some((o) => o.relation?.(tags));
      if (wanted) relations.push({ id, members, tags });
    },
  },
  (f) => {
    const pct = Math.floor(f * 20) * 5;
    if (pct !== lastPct) {
      lastPct = pct;
      process.stdout.write(`\r  reading ${pct}% (${((Date.now() - t0) / 1000).toFixed(0)}s, ${nCount} nodes kept)`);
    }
  },
);
console.log(`\nread in ${((Date.now() - t0) / 1000).toFixed(0)}s: ${nCount} nodes, ${ways.size} ways, ${relations.length} relations`);
if (!sorted) throw new Error('nodes are not sorted by id in this file (needs a sorted extract)');

const r7 = (v) => +v.toFixed(7);
const geometryOf = (refs) =>
  refs.map((r) => {
    const i = findNode(r);
    return i < 0 ? null : { lat: r7(nLat[i]), lon: r7(nLon[i]) };
  });
const wayEl = (id, w) => ({ type: 'way', id, nodes: w.refs, geometry: geometryOf(w.refs), tags: w.tags });

for (const [file, f] of Object.entries(OUTPUTS)) {
  const elements = [];
  if (f.node) for (const n of taggedNodes) if (f.node(n.tags)) elements.push(n);
  if (f.way) for (const [id, w] of ways) if (w.inBox && w.tags && f.way(w.tags)) elements.push(wayEl(id, w));
  if (f.relation) {
    for (const r of relations) {
      if (!f.relation(r.tags)) continue;
      // like Overpass's bbox filter: some member lies in the box
      const inside = r.members.some((m) => {
        if (m.type === 'way') return ways.get(m.ref)?.inBox;
        if (m.type === 'node') {
          const i = findNode(m.ref);
          return i >= 0 && inBox(nLat[i], nLon[i]);
        }
        return false;
      });
      if (!inside) continue;
      const members = r.members.map((m) => {
        if (m.type === 'way') {
          const w = ways.get(m.ref);
          return { type: 'way', ref: m.ref, role: m.role, ...(w ? { geometry: geometryOf(w.refs) } : {}) };
        }
        if (m.type === 'node') {
          const i = findNode(m.ref);
          return { type: 'node', ref: m.ref, role: m.role, ...(i >= 0 ? { lat: r7(nLat[i]), lon: r7(nLon[i]) } : {}) };
        }
        return { type: m.type, ref: m.ref, role: m.role };
      });
      elements.push({ type: 'relation', id: r.id, members, tags: r.tags });
    }
  }
  const out = {
    version: 0.6,
    generator: 'k-delivery-sim extract-pbf (Geofabrik extract)',
    osm3s: { timestamp_osm_base: timestamp, copyright: '© OpenStreetMap contributors, ODbL 1.0' },
    bbox: SUWON_BBOX,
    elements,
  };
  const text = JSON.stringify(out);
  writeFileSync(join(HERE, 'cache', file), text);
  console.log(`saved ${elements.length} elements (${(text.length / 1e6).toFixed(1)} MB) -> cache/${file}`);
}
console.log(`osm timestamp: ${timestamp}`);

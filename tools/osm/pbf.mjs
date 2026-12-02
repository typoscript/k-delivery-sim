// Minimal OpenStreetMap PBF reader (no dependencies: node:zlib + a small protobuf decoder).
// Format: https://wiki.openstreetmap.org/wiki/PBF_Format — a stream of (BlobHeader, Blob) pairs; OSMData blobs hold a
// PrimitiveBlock (string table + groups of dense nodes / ways / relations).

import { openSync, readSync, closeSync, fstatSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

/** Protobuf wire reader over a Uint8Array range; 64-bit varints come back as JS numbers (exact below 2^53) */
export class Pbf {
  constructor(buf, pos = 0, end = buf.length) {
    this.buf = buf;
    this.pos = pos;
    this.end = end;
  }
  varint() {
    const b = this.buf;
    let x = 0;
    let mul = 1;
    for (;;) {
      const c = b[this.pos++];
      x += (c & 0x7f) * mul;
      if (c < 0x80) return x;
      mul *= 128;
    }
  }
  svarint() {
    const n = this.varint();
    return n % 2 === 0 ? n / 2 : -(n + 1) / 2;
  }
  /** Next field: [fieldNumber, wireType], or null at the end */
  tag() {
    if (this.pos >= this.end) return null;
    const t = this.varint();
    return [Math.floor(t / 8), t & 7];
  }
  bytes() {
    const len = this.varint();
    const start = this.pos;
    this.pos += len;
    return this.buf.subarray(start, start + len);
  }
  /** Sub-reader over a length-delimited field */
  message() {
    const len = this.varint();
    const r = new Pbf(this.buf, this.pos, this.pos + len);
    this.pos += len;
    return r;
  }
  skip(wire) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) {
      // read the length first: `this.pos += this.varint()` would add it to the position before the length bytes
      const len = this.varint();
      this.pos += len;
    }
    else if (wire === 5) this.pos += 4;
    else throw new Error(`unsupported wire type ${wire}`);
  }
  /** Packed repeated varints (zigzag when `signed`) */
  packed(signed = false) {
    const r = this.message();
    const out = [];
    while (r.pos < r.end) out.push(signed ? r.svarint() : r.varint());
    return out;
  }
}

const utf8 = new TextDecoder();

function readBlob(buf) {
  const p = new Pbf(buf);
  let raw = null;
  let zlib = null;
  for (let t; (t = p.tag()); ) {
    if (t[0] === 1) raw = p.bytes();
    else if (t[0] === 3) zlib = p.bytes();
    else p.skip(t[1]);
  }
  if (raw) return raw;
  if (zlib) return inflateSync(zlib);
  throw new Error('unsupported blob compression (only raw / zlib)');
}

function tagsOf(keys, vals, strings) {
  if (keys.length === 0) return undefined;
  const t = {};
  for (let i = 0; i < keys.length; i++) t[strings[keys[i]]] = strings[vals[i]];
  return t;
}

/**
 * Reads a PrimitiveBlock and calls visit.node(id, lat, lon, tags?), visit.way(id, refs, tags?),
 * visit.relation(id, members[{type, ref, role}], tags?) — only the callbacks that are given.
 */
export function readPrimitiveBlock(buf, visit) {
  const p = new Pbf(buf);
  let strings = [];
  const groups = [];
  let gran = 100;
  let latOff = 0;
  let lonOff = 0;
  for (let t; (t = p.tag()); ) {
    if (t[0] === 1) {
      const s = p.message();
      strings = [];
      for (let u; (u = s.tag()); ) {
        if (u[0] === 1) strings.push(utf8.decode(s.bytes()));
        else s.skip(u[1]);
      }
    } else if (t[0] === 2) groups.push(p.message());
    else if (t[0] === 17) gran = p.varint();
    else if (t[0] === 19) latOff = p.varint();
    else if (t[0] === 20) lonOff = p.varint();
    else p.skip(t[1]);
  }
  const lat = (v) => 1e-9 * (latOff + gran * v);
  const lon = (v) => 1e-9 * (lonOff + gran * v);
  for (const g of groups) {
    for (let t; (t = g.tag()); ) {
      if (t[0] === 2 && visit.node) {
        // DenseNodes
        const d = g.message();
        let ids = [];
        let lats = [];
        let lons = [];
        let kv = [];
        for (let u; (u = d.tag()); ) {
          if (u[0] === 1) ids = d.packed(true);
          else if (u[0] === 8) lats = d.packed(true);
          else if (u[0] === 9) lons = d.packed(true);
          else if (u[0] === 10) kv = d.packed(false);
          else d.skip(u[1]);
        }
        let id = 0;
        let la = 0;
        let lo = 0;
        let k = 0;
        for (let i = 0; i < ids.length; i++) {
          id += ids[i];
          la += lats[i];
          lo += lons[i];
          let tags;
          if (kv.length > 0) {
            while (kv[k] !== 0) {
              tags ??= {};
              tags[strings[kv[k]]] = strings[kv[k + 1]];
              k += 2;
            }
            k++;
          }
          visit.node(id, lat(la), lon(lo), tags);
        }
      } else if (t[0] === 1 && visit.node) {
        const n = g.message();
        let id = 0;
        let keys = [];
        let vals = [];
        let la = 0;
        let lo = 0;
        for (let u; (u = n.tag()); ) {
          if (u[0] === 1) id = n.svarint();
          else if (u[0] === 2) keys = n.packed();
          else if (u[0] === 3) vals = n.packed();
          else if (u[0] === 8) la = n.svarint();
          else if (u[0] === 9) lo = n.svarint();
          else n.skip(u[1]);
        }
        visit.node(id, lat(la), lon(lo), tagsOf(keys, vals, strings));
      } else if (t[0] === 3 && visit.way) {
        const w = g.message();
        let id = 0;
        let keys = [];
        let vals = [];
        let refs = [];
        for (let u; (u = w.tag()); ) {
          if (u[0] === 1) id = w.varint();
          else if (u[0] === 2) keys = w.packed();
          else if (u[0] === 3) vals = w.packed();
          else if (u[0] === 8) refs = w.packed(true);
          else w.skip(u[1]);
        }
        for (let i = 1; i < refs.length; i++) refs[i] += refs[i - 1];
        visit.way(id, refs, tagsOf(keys, vals, strings));
      } else if (t[0] === 4 && visit.relation) {
        const r = g.message();
        let id = 0;
        let keys = [];
        let vals = [];
        let roles = [];
        let memids = [];
        let types = [];
        for (let u; (u = r.tag()); ) {
          if (u[0] === 1) id = r.varint();
          else if (u[0] === 2) keys = r.packed();
          else if (u[0] === 3) vals = r.packed();
          else if (u[0] === 8) roles = r.packed();
          else if (u[0] === 9) memids = r.packed(true);
          else if (u[0] === 10) types = r.packed();
          else r.skip(u[1]);
        }
        let ref = 0;
        const members = memids.map((m, i) => {
          ref += m;
          return { type: ['node', 'way', 'relation'][types[i]], ref, role: strings[roles[i]] };
        });
        visit.relation(id, members, tagsOf(keys, vals, strings));
      } else g.skip(t[1]);
    }
  }
}

/** Streams every OSMData block of a .osm.pbf file through `visit` (see readPrimitiveBlock) */
export function readPbfFile(path, visit, onProgress) {
  const fd = openSync(path, 'r');
  const size = fstatSync(fd).size;
  const lenBuf = Buffer.alloc(4);
  let pos = 0;
  try {
    while (pos < size) {
      readSync(fd, lenBuf, 0, 4, pos);
      const hLen = lenBuf.readUInt32BE(0);
      const header = Buffer.alloc(hLen);
      readSync(fd, header, 0, hLen, pos + 4);
      const hp = new Pbf(header);
      let type = '';
      let dataSize = 0;
      for (let t; (t = hp.tag()); ) {
        if (t[0] === 1) type = utf8.decode(hp.bytes());
        else if (t[0] === 3) dataSize = hp.varint();
        else hp.skip(t[1]);
      }
      const blob = Buffer.alloc(dataSize);
      readSync(fd, blob, 0, dataSize, pos + 4 + hLen);
      pos += 4 + hLen + dataSize;
      if (type === 'OSMData') readPrimitiveBlock(readBlob(blob), visit);
      else if (type === 'OSMHeader' && visit.header) {
        // HeaderBlock: osmosis_replication_timestamp = 32 (seconds since the epoch)
        const h = new Pbf(readBlob(blob));
        let ts = 0;
        for (let t; (t = h.tag()); ) {
          if (t[0] === 32) ts = h.varint();
          else h.skip(t[1]);
        }
        visit.header({ timestamp: ts ? new Date(ts * 1000).toISOString().replace('.000', '') : '' });
      }
      onProgress?.(pos / size);
    }
  } finally {
    closeSync(fd);
  }
}

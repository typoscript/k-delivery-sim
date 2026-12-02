import { describe, expect, it } from 'vitest';
import { Pbf, readPrimitiveBlock } from './pbf.mjs';

// tiny protobuf writer for the test
const varint = (n) => {
  const out = [];
  while (n >= 128) {
    out.push((n % 128) | 128);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return out;
};
const zig = (n) => (n >= 0 ? n * 2 : -n * 2 - 1);
const field = (num, wire, payload) => [...varint(num * 8 + wire), ...payload];
const lenField = (num, bytes) => field(num, 2, [...varint(bytes.length), ...bytes]);
const packed = (num, values, signed = false) => lenField(num, values.flatMap((v) => varint(signed ? zig(v) : v)));
const str = (s) => [...new TextEncoder().encode(s)];

describe('pbf', () => {
  it('reads 64-bit varints and zigzag values', () => {
    const big = 12_345_678_901; // node ids above 2^32
    const p = new Pbf(new Uint8Array([...varint(big), ...varint(zig(-5)), ...varint(zig(big))]));
    expect(p.varint()).toBe(big);
    expect(p.svarint()).toBe(-5);
    expect(p.svarint()).toBe(big);
  });

  it('skips unknown length-delimited fields', () => {
    const p = new Pbf(new Uint8Array([...lenField(5, [1, 2, 3]), ...field(1, 0, varint(42))]));
    const t = p.tag();
    p.skip(t[1]);
    expect(p.tag()).toEqual([1, 0]);
    expect(p.varint()).toBe(42);
  });

  it('decodes dense nodes, ways and relations of a primitive block', () => {
    const strings = lenField(1, [...lenField(1, []), ...lenField(1, str('highway')), ...lenField(1, str('crossing')), ...lenField(1, str('outer'))]);
    // two nodes: ids 10, 12 (delta 10, 2); lat/lon in 100 nano-degree units, deltas
    const dense = lenField(2, [
      ...packed(1, [10, 2], true),
      ...packed(8, [372_747_000, 1_000], true),
      ...packed(9, [1_270_288_500, -2_000], true),
      ...packed(10, [0, 1, 2, 0]), // node 10: no tags; node 12: highway=crossing
    ]);
    const way = lenField(3, [...field(1, 0, varint(7)), ...packed(2, [1]), ...packed(3, [2]), ...packed(8, [10, 2], true)]);
    const rel = lenField(4, [...field(1, 0, varint(9)), ...packed(8, [3]), ...packed(9, [7], true), ...packed(10, [1])]);
    const block = new Uint8Array([...strings, ...lenField(2, [...dense, ...way, ...rel])]);
    const nodes = [];
    const ways = [];
    const rels = [];
    readPrimitiveBlock(block, {
      node: (id, lat, lon, tags) => nodes.push({ id, lat, lon, tags }),
      way: (id, refs, tags) => ways.push({ id, refs, tags }),
      relation: (id, members, tags) => rels.push({ id, members, tags }),
    });
    expect(nodes.map((n) => n.id)).toEqual([10, 12]);
    expect(nodes[0].lat).toBeCloseTo(37.2747, 7);
    expect(nodes[1].lat).toBeCloseTo(37.2748, 7);
    expect(nodes[1].lon).toBeCloseTo(127.02865, 7);
    expect(nodes[0].tags).toBeUndefined();
    expect(nodes[1].tags).toEqual({ highway: 'crossing' });
    expect(ways).toEqual([{ id: 7, refs: [10, 12], tags: { highway: 'crossing' } }]);
    expect(rels).toEqual([{ id: 9, members: [{ type: 'way', ref: 7, role: 'outer' }], tags: undefined }]);
  });
});

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CellIndex } from './cellIndex';
import { HazardProtos } from './hazards/hazardProtos';

describe('CellIndex', () => {
  it('lists the items touching a cell in item order, nothing outside the grid', () => {
    const boxes = [
      [0, 10, 0, 10],
      [5, 150, 5, 15],
      [-120, -110, 300, 310],
    ];
    const idx = new CellIndex(boxes.length, (i, out) => out.splice(0, 4, ...boxes[i]), 100);
    const at = (cx: number, cz: number) => {
      const out: number[] = [];
      idx.forEachInCell(cx, cz, (i) => out.push(i));
      return out;
    };
    expect(at(0, 0)).toEqual([0, 1]);
    expect(at(1, 0)).toEqual([1]);
    expect(at(-2, 3)).toEqual([2]);
    expect(at(0, 3)).toEqual([]);
    expect(at(50, 50)).toEqual([]);
  });
});

describe('HazardProtos', () => {
  it('clones share the merged geometry and get their own per-prop materials', () => {
    const shared = new THREE.MeshStandardMaterial();
    const protos = new HazardProtos();
    const build = ([blink]: readonly THREE.Material[]) => {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), shared), new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), shared));
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.1), blink));
      return g;
    };
    const m1 = new THREE.MeshBasicMaterial();
    const m2 = new THREE.MeshBasicMaterial();
    const a = protos.make('x', [m1], build);
    const b = protos.make('x', [m2], build);
    const meshes = (g: THREE.Object3D) => g.children as THREE.Mesh[];
    expect(meshes(a).length).toBe(2); // the two shared-material boxes merged into one
    expect(meshes(b).map((m) => m.geometry)).toEqual(meshes(a).map((m) => m.geometry));
    expect(meshes(a).some((m) => m.material === m1)).toBe(true);
    expect(meshes(b).some((m) => m.material === m2)).toBe(true);
    expect(meshes(b).some((m) => m.material === m1)).toBe(false);
  });
});

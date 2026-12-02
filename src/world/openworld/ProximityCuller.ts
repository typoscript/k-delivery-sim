import * as THREE from 'three';
import { chunkCoordOf, chunkDistance, chunkKey } from './ChunkGrid';
import { ChunkGridSpec } from './OpenWorldTypes';

/**
 * Distance culling for static props spread over the whole open world (street lamps, bus stops, lobbies,
 * signal gantries, landmarks...). Props register with their world position; only props within
 * `radiusChunks` (Chebyshev chunk distance) of the player stay visible. Visibility is only re-evaluated
 * when the player crosses into another chunk, so per-frame cost is ~zero.
 *
 * Lazy props are created on first approach and disposed again once farther than `disposeRadiusChunks`
 * (for props that own big resources such as per-stop canvas sign textures).
 */

interface Entry {
  obj: THREE.Object3D;
  ix: number;
  iz: number;
  radius: number;
}

interface LazyEntry {
  ix: number;
  iz: number;
  radius: number;
  disposeRadius: number;
  parent: THREE.Object3D;
  /** null: not ready yet (e.g. waiting for chunk data) - retried on later updates while in range */
  build: () => { object: THREE.Object3D; dispose: () => void } | null;
  live: { object: THREE.Object3D; dispose: () => void } | null;
}

export class ProximityCuller {
  private readonly entries: Entry[] = [];
  private readonly lazy: LazyEntry[] = [];
  /** In-range lazy entries whose build said "not ready yet" */
  private readonly retry = new Set<LazyEntry>();
  private lastKey = '';
  public liveLazyCount = 0;
  /**
   * Milliseconds of lazy builds per update: entering a chunk queues the props that came into range (nearest first)
   * and each update builds them until this much time is spent (always at least one), so crossing a chunk border is
   * not one long frame. Infinity (default, tests): everything in range is built at once.
   */
  public buildBudgetMs = Infinity;
  /** In-range lazy entries waiting for their build (nearest chunk first) */
  private readonly pending: LazyEntry[] = [];

  constructor(
    private readonly spec: ChunkGridSpec,
    private readonly defaultRadius = 2
  ) {}

  public register(obj: THREE.Object3D, x: number, z: number, radiusChunks = this.defaultRadius): void {
    const c = chunkCoordOf(this.spec, x, z);
    this.entries.push({ obj, ix: c.ix, iz: c.iz, radius: radiusChunks });
    obj.visible = false;
    this.lastKey = '';
  }

  public registerLazy(
    parent: THREE.Object3D,
    x: number,
    z: number,
    build: () => { object: THREE.Object3D; dispose: () => void } | null,
    radiusChunks = this.defaultRadius,
    disposeRadiusChunks = radiusChunks + 2
  ): void {
    const c = chunkCoordOf(this.spec, x, z);
    this.lazy.push({ ix: c.ix, iz: c.iz, radius: radiusChunks, disposeRadius: disposeRadiusChunks, parent, build, live: null });
    this.lastKey = '';
  }

  /** Key of the chunk a world point falls in (props registered per chunk group by it) */
  public chunkKeyOf(x: number, z: number): string {
    const c = chunkCoordOf(this.spec, x, z);
    return chunkKey(c.ix, c.iz);
  }

  public get count(): number {
    return this.entries.length + this.lazy.length;
  }

  /** Re-evaluates visibility only when the player enters a new chunk (or after new registrations) */
  /**
   * `buildNow = false` (time-sliced mode): queue but build nothing this update (another heavy job ran this frame)
   */
  public update(px: number, pz: number, force = false, buildNow = true): void {
    const pc = chunkCoordOf(this.spec, px, pz);
    const key = chunkKey(pc.ix, pc.iz);
    if (!force && key === this.lastKey) {
      // only the few entries still waiting for data, and the queued builds
      if (this.retry.size > 0) for (const l of [...this.retry]) this.tryBuild(l);
      if (buildNow) this.drainPending();
      return;
    }
    this.lastKey = key;
    for (const e of this.entries) {
      e.obj.visible = chunkDistance(e, pc) <= e.radius;
    }
    this.pending.length = 0;
    for (const l of this.lazy) {
      const d = chunkDistance(l, pc);
      if (d <= l.radius && !l.live) {
        if (Number.isFinite(this.buildBudgetMs)) this.pending.push(l);
        else this.tryBuild(l);
      } else if (d > l.radius) {
        this.retry.delete(l);
      }
      if (d > l.disposeRadius && l.live) {
        l.live.object.removeFromParent();
        l.live.dispose();
        l.live = null;
        this.liveLazyCount--;
      }
    }
    this.pending.sort((a, b) => chunkDistance(a, pc) - chunkDistance(b, pc));
    if (buildNow) this.drainPending();
  }

  /**
   * Drops the live lazy props under `parent` so the next update builds them again (e.g. after a detail setting
   * change their build reads). Props out of range just stay unbuilt until approached.
   */
  public rebuildLazy(parent: THREE.Object3D): void {
    for (const l of this.lazy) {
      if (l.parent !== parent || !l.live) continue;
      l.live.object.removeFromParent();
      l.live.dispose();
      l.live = null;
      this.liveLazyCount--;
    }
    this.lastKey = '';
  }

  /** Builds queued props until the per-update budget is spent (nearest first, at least one) */
  private drainPending(): void {
    if (this.pending.length === 0) return;
    const start = performance.now();
    let built = 0;
    while (this.pending.length > 0 && (built === 0 || performance.now() - start < this.buildBudgetMs)) {
      const l = this.pending.shift()!;
      if (!l.live) this.tryBuild(l);
      built++;
    }
  }

  private tryBuild(l: LazyEntry): void {
    const built = l.build();
    if (!built) {
      this.retry.add(l);
      return;
    }
    this.retry.delete(l);
    l.live = built;
    l.parent.add(built.object);
    this.liveLazyCount++;
  }
}

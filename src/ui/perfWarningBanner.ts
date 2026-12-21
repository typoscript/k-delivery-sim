/**
 * Non-blocking startup / runtime performance warning banner (software WebGL / Chrome acceleration off,
 * or sustained low FPS). Offers Chrome fix instructions and a one-click switch to 'low' graphics quality.
 */
import type { GraphicsQuality } from '../types';
import type { WebGlDiagnostics } from '../game/graphicsGuard';

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface PerfWarningCallbacks {
  onApplyLowQuality: () => void;
  onDismissForever: () => void;
}

export class PerfWarningBanner {
  private readonly el: HTMLDivElement;

  constructor(
    private readonly callbacks: PerfWarningCallbacks,
    parent: HTMLElement = document.body,
  ) {
    this.el = document.createElement('div');
    this.el.id = 'perf-warning-banner';
    this.el.className = 'perf-warning-banner hidden';
    this.el.setAttribute('role', 'alert');
    parent.appendChild(this.el);

    this.el.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === 'apply-low') {
        this.callbacks.onApplyLowQuality();
        this.hide();
      } else if (action === 'dismiss-forever') {
        this.callbacks.onDismissForever();
        this.hide();
      } else if (action === 'close') {
        this.hide();
      }
    });
  }

  /** Shown right at startup when software WebGL (e.g. Chrome acceleration off / SwiftShader) is detected */
  public showSoftwareWebGl(diag: WebGlDiagnostics, currentQuality: GraphicsQuality): void {
    const rendererLine = diag.renderer
      ? `<div class="pwb-meta">감지된 3D 렌더러: <code>${esc(diag.renderer.slice(0, 72))}</code></div>`
      : '';
    const lowBtn =
      currentQuality !== 'low'
        ? `<button type="button" class="pwb-btn primary" data-action="apply-low">⚡ 저사양 모드로 바로 플레이</button>`
        : `<span class="pwb-low-tag">✓ 현재 그래픽 '낮음' 적용 중</span>`;
    this.el.innerHTML = `
      <div class="pwb-head">
        <span class="pwb-kicker">⚠️ 3D 그래픽 가속 꺼짐 감지</span>
        <button type="button" class="pwb-close" data-action="close" title="닫기">✕</button>
      </div>
      <div class="pwb-title">브라우저가 소프트웨어 렌더링으로 실행 중이라 렉이 걸릴 수 있어요</div>
      <div class="pwb-desc">
        PC방·공용 PC 크롬에서는 그래픽 가속이 꺼져 있는 경우가 많습니다.<br>
        크롬 주소창에 <code>chrome://settings/system</code> 입력 → <strong>「가능한 경우 그래픽 가속 사용」</strong>을 켠 뒤 크롬을 재시작하면 훨씬 부드럽게 실행됩니다.
      </div>
      ${rendererLine}
      <div class="pwb-actions">
        ${lowBtn}
        <button type="button" class="pwb-btn" data-action="close">그대로 계속하기</button>
        <button type="button" class="pwb-link" data-action="dismiss-forever">다시 보지 않기</button>
      </div>`;
    this.el.classList.remove('hidden');
  }

  /** Shown at most once when sustained low FPS is measured during active gameplay */
  public showLowFps(avgFps: number, currentQuality: GraphicsQuality): void {
    if (currentQuality === 'low') return;
    this.el.innerHTML = `
      <div class="pwb-head">
        <span class="pwb-kicker">⚠️ 낮은 프레임 감지 · 평균 ${Math.max(1, Math.round(avgFps))} FPS</span>
        <button type="button" class="pwb-close" data-action="close" title="닫기">✕</button>
      </div>
      <div class="pwb-title">화면이 느리게 실행되고 있어요</div>
      <div class="pwb-desc">
        그래픽 품질을 <strong>낮음</strong>으로 바꾸면 그림자·거리 소품·배경 블러가 꺼져 프레임이 크게 올라갑니다.
        크롬 설정(<code>chrome://settings/system</code>)의 그래픽 가속도 함께 확인해 보세요.
      </div>
      <div class="pwb-actions">
        <button type="button" class="pwb-btn primary" data-action="apply-low">⚡ 그래픽 '낮음' 바로 적용</button>
        <button type="button" class="pwb-btn" data-action="close">닫기</button>
      </div>`;
    this.el.classList.remove('hidden');
  }

  public hide(): void {
    this.el.classList.add('hidden');
  }

  public get visible(): boolean {
    return !this.el.classList.contains('hidden');
  }
}

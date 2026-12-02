/** The first-visit card of a district (game/districtIntro): top of the screen, closes itself or with ✕ */
import type { DistrictIntro } from '../game/districtIntro';

const SHOW_MS = 14000;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export class DistrictIntroCard {
  private readonly el: HTMLDivElement;
  private timer = 0;

  constructor(parent: HTMLElement = document.body) {
    this.el = document.createElement('div');
    this.el.id = 'district-intro-card';
    this.el.className = 'district-intro-card hidden';
    this.el.setAttribute('role', 'status');
    parent.appendChild(this.el);
    this.el.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('.dic-close')) this.hide();
    });
  }

  show(intro: DistrictIntro): void {
    this.el.innerHTML = `
      <div class="dic-head">
        <span class="dic-kicker">📍 처음 온 동네 · ${esc(intro.area)}</span>
        <button class="dic-close" title="닫기">✕</button>
      </div>
      <div class="dic-title">${esc(intro.title)}</div>
      <div class="dic-desc">${esc(intro.description)}</div>
      ${intro.rush ? `<div class="dic-rush">🔥 지역 피크 · ${esc(intro.rush)}</div>` : ''}
      <ul class="dic-near">${intro.nearby.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
      <div class="dic-chips">${intro.highlights.map((h) => `<span>${esc(h)}</span>`).join('')}</div>`;
    this.el.classList.remove('hidden');
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.hide(), SHOW_MS);
  }

  hide(): void {
    this.el.classList.add('hidden');
  }

  get visible(): boolean {
    return !this.el.classList.contains('hidden');
  }
}

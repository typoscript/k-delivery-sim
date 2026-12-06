import { localizeKeyHints } from '../game/keyBindings';
import type { DeliveryManager } from '../delivery/DeliveryManager';
import type { PlayerState } from '../player/PlayerController';

const TUTORIAL_STORAGE_KEY = 'k_delivery_tutorial_done_v1';
/** Second guide stage (working day: peak time, daily goals, clock-out), saved separately so riders who
 *  finished the first-shift guide before it existed still see it once */
const SHIFT_GUIDE_STORAGE_KEY = 'k_delivery_shift_guide_done_v1';
/** Third stage (the phone's apps: weather, messenger, bank), saved on its own so every rider sees it once */
const APPS_GUIDE_STORAGE_KEY = 'k_delivery_phone_apps_guide_done_v1';

/** Extra live state the guide watches (from the game loop) */
export interface OnboardingWatch {
  /** The phone shows the 💳 뱅크 app (정산 · 목표) */
  financeTabOpen: boolean;
  /** The game clock is in a lunch / dinner rush */
  isPeakTime: boolean;
  /** The app open on the phone, and whether the phone is out of the pocket */
  phoneApp?: 'delivery' | 'weather' | 'messenger' | 'bank';
  phoneOut?: boolean;
}

/**
 * 3-stage interactive onboarding checklist card:
 *  1. First-shift delivery guide (accept -> mount -> load -> deliver)
 *  2. Working-day guide (peak time -> daily goals -> goal bonus -> clock-out)
 *  3. Phone apps guide (switch apps -> weather -> messenger -> bank)
 */
export class OnboardingGuide {
  private readonly guideCard = document.getElementById('onboarding-card')!;
  private readonly guideStepList = document.getElementById('onboarding-steps')!;
  private readonly guideFill = document.getElementById('onboarding-fill')!;
  private readonly guideSkipBtn = document.getElementById('onboarding-skip-btn')!;
  private readonly guideTitle = document.getElementById('onboarding-title')!;

  private tutorialDismissed = false;
  private stepAcceptDone = false;
  private stepMountDone = false;
  private stepLoadDone = false;
  private stepDeliverDone = false;
  private lastGuideFp = '';

  /** Second stage: working day guide (shown after the first-shift guide) */
  private shiftGuideDone = false;
  private shiftStepPeakDone = false;
  private shiftStepGoalsDone = false;
  private shiftStepBonusDone = false;
  private shiftStepClockOutDone = false;
  private shiftGuideStartDay = -1;
  private shiftGuideClosing = false;

  /** Third stage: the phone's apps */
  private appsGuideDone = false;
  private appsSeen = new Set<string>();
  private appsGuideClosing = false;

  constructor(private readonly onTutorialCompleted: () => void) {
    this.tutorialDismissed = this.loadFlag(TUTORIAL_STORAGE_KEY);
    this.shiftGuideDone = this.loadFlag(SHIFT_GUIDE_STORAGE_KEY);
    this.appsGuideDone = this.loadFlag(APPS_GUIDE_STORAGE_KEY);

    this.guideSkipBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.dismiss();
    });

    if (this.tutorialDismissed && this.shiftGuideDone && this.appsGuideDone) {
      this.guideCard.classList.add('hidden');
    } else {
      this.guideCard.classList.remove('hidden');
      this.render();
    }
  }

  private loadFlag(key: string): boolean {
    try {
      return window.localStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  }

  private saveFlag(key: string, done: boolean): void {
    try {
      window.localStorage.setItem(key, done ? '1' : '0');
    } catch {
      // ignore
    }
  }

  /** The guide card currently shows the working-day stage */
  private get inShiftStage(): boolean {
    return this.tutorialDismissed && !this.shiftGuideDone;
  }

  /** The guide card currently shows the phone-apps stage (after the working-day stage) */
  private get inAppsStage(): boolean {
    return this.tutorialDismissed && this.shiftGuideDone && !this.appsGuideDone;
  }

  /** Skip / finish: the first-shift stage hands over to the working-day stage, which then closes the card */
  public dismiss(): void {
    if (this.inAppsStage) {
      this.appsGuideDone = true;
      this.saveFlag(APPS_GUIDE_STORAGE_KEY, true);
      this.guideCard.classList.add('hidden');
      return;
    }
    if (this.inShiftStage) {
      this.shiftGuideDone = true;
      this.saveFlag(SHIFT_GUIDE_STORAGE_KEY, true);
      this.lastGuideFp = '';
      if (this.appsGuideDone) this.guideCard.classList.add('hidden');
      else this.render();
      return;
    }
    this.tutorialDismissed = true;
    this.saveFlag(TUTORIAL_STORAGE_KEY, true);
    this.lastGuideFp = '';
    if (this.shiftGuideDone && this.appsGuideDone) {
      this.guideCard.classList.add('hidden');
    } else {
      this.render();
    }
  }

  public restart(): void {
    this.tutorialDismissed = false;
    this.stepAcceptDone = false;
    this.stepMountDone = false;
    this.stepLoadDone = false;
    this.stepDeliverDone = false;
    this.shiftGuideDone = false;
    this.shiftStepPeakDone = false;
    this.shiftStepGoalsDone = false;
    this.shiftStepBonusDone = false;
    this.shiftStepClockOutDone = false;
    this.shiftGuideStartDay = -1;
    this.appsGuideDone = false;
    this.appsSeen.clear();
    this.lastGuideFp = '';
    this.saveFlag(TUTORIAL_STORAGE_KEY, false);
    this.saveFlag(SHIFT_GUIDE_STORAGE_KEY, false);
    this.saveFlag(APPS_GUIDE_STORAGE_KEY, false);
    this.guideCard.classList.remove('hidden');
    this.render();
  }

  /** Tracks live player progress through the 3 onboarding stages */
  public update(player: PlayerState, delivery: DeliveryManager, watch: OnboardingWatch): void {
    if (this.inAppsStage) {
      this.updateAppsGuide(watch);
      return;
    }
    if (this.inShiftStage) {
      this.updateShiftGuide(delivery, watch);
      return;
    }
    if (this.tutorialDismissed) return;

    if (!this.stepAcceptDone && (delivery.activeMissions.length > 0 || delivery.completedCount > 0)) {
      this.stepAcceptDone = true;
    }
    if (!this.stepMountDone && this.stepAcceptDone && player.mode === 'riding') {
      this.stepMountDone = true;
    }
    if (!this.stepLoadDone && (delivery.isCargoLoaded() || delivery.completedCount > 0)) {
      this.stepLoadDone = true;
    }
    if (!this.stepDeliverDone && delivery.completedCount > 0) {
      this.stepDeliverDone = true;
      this.render();
      this.onTutorialCompleted();
      window.setTimeout(() => {
        if (this.stepDeliverDone) {
          this.dismiss();
        }
      }, 3600);
      return;
    }

    this.render();
  }

  /** Working-day guide: peak time, today's goals in the 💳 뱅크 app, goal bonuses, clocking out */
  private updateShiftGuide(delivery: DeliveryManager, watch: OnboardingWatch): void {
    if (this.shiftGuideStartDay < 0) this.shiftGuideStartDay = delivery.shiftDay;
    if (watch.isPeakTime || delivery.peakDeliveries > 0) this.shiftStepPeakDone = true;
    if (watch.financeTabOpen) this.shiftStepGoalsDone = true;
    if (delivery.missionBonusTotal > 0 || delivery.getShiftGoals().some((g) => g.claimed)) this.shiftStepBonusDone = true;
    if (delivery.shiftDay > this.shiftGuideStartDay) {
      // Clocking out implies the rider found the goals and the finance tab too
      this.shiftStepClockOutDone = this.shiftStepGoalsDone = this.shiftStepBonusDone = true;
    }
    const allDone = this.shiftStepPeakDone && this.shiftStepGoalsDone && this.shiftStepBonusDone && this.shiftStepClockOutDone;
    this.render();
    if (allDone && !this.shiftGuideClosing) {
      this.shiftGuideClosing = true;
      window.setTimeout(() => {
        this.shiftGuideClosing = false;
        if (this.inShiftStage) this.dismiss();
      }, 3600);
    }
  }

  /** Phone apps guide: each app opened once (switching with [Y] or the dock) */
  private updateAppsGuide(watch: OnboardingWatch): void {
    if (watch.phoneOut && watch.phoneApp) this.appsSeen.add(watch.phoneApp);
    this.render();
    const allDone = ['weather', 'messenger', 'bank'].every((a) => this.appsSeen.has(a));
    if (allDone && !this.appsGuideClosing) {
      this.appsGuideClosing = true;
      window.setTimeout(() => {
        this.appsGuideClosing = false;
        if (this.inAppsStage) this.dismiss();
      }, 3600);
    }
  }

  private render(): void {
    if (this.inAppsStage) {
      this.renderAppsGuide();
      return;
    }
    const shift = this.inShiftStage;
    const fp = shift
      ? `shift:${this.shiftStepPeakDone}:${this.shiftStepGoalsDone}:${this.shiftStepBonusDone}:${this.shiftStepClockOutDone}`
      : `${this.stepAcceptDone}:${this.stepMountDone}:${this.stepLoadDone}:${this.stepDeliverDone}`;
    if (fp === this.lastGuideFp) return;
    this.lastGuideFp = fp;
    this.guideTitle.textContent = shift ? '📅 근무 하루 가이드' : '🎓 첫 출근 1분 가이드';

    const steps = shift
      ? [
          {
            done: this.shiftStepPeakDone,
            label: '① 상단 시계: 점심 11:00·저녁 17:00 피크엔 콜 2배 + 건당 +₩1,000 (밤 19시~ 심야 할증)',
          },
          {
            done: this.shiftStepGoalsDone,
            label: '② 휴대폰 💳 뱅크 앱([Y] 또는 앱 독)에서 오늘의 목표 확인',
          },
          {
            done: this.shiftStepBonusDone,
            label: '③ 목표 달성 시 보너스 즉시 지급 (배달 3건 + 매일 바뀌는 목표 2개)',
          },
          {
            done: this.shiftStepClockOutDone,
            label: '④ 하루를 마치면 💳 뱅크 앱 🏁 퇴근하기 → 무사고 보너스 · 다음 날 출근',
          },
        ]
      : [
          {
            done: this.stepAcceptDone,
            label: '① [Tab] → [V] (또는 3D 폰 클릭) 첫 콜 수락',
          },
          {
            done: this.stepMountDone,
            label: '② [F] 오토바이 탑승 후 내비 따라 매장 이동',
          },
          {
            done: this.stepLoadDone,
            label: '③ 하차 → 매장 [E] 픽업 → 배달통 [E] 적재',
          },
          {
            done: this.stepDeliverDone,
            label: '④ 목적지 PIN 해제 후 문 앞 배달 완료!',
          },
        ];

    this.renderSteps(steps);
  }

  private renderAppsGuide(): void {
    const seen = (a: string) => this.appsSeen.has(a);
    const fp = `apps:${[...this.appsSeen].sort().join(',')}`;
    if (fp === this.lastGuideFp) return;
    this.lastGuideFp = fp;
    this.guideTitle.textContent = '📱 휴대폰 앱 가이드';
    this.renderSteps([
      { done: seen('weather') || seen('messenger') || seen('bank'), label: '① [Tab]으로 휴대폰을 꺼내고 [Y] (또는 화면 아래 앱 독)로 앱 바꾸기' },
      { done: seen('weather'), label: '② 🌤️ 날씨 앱: 오늘의 특보·시간별 예보 확인 (비 예보면 정비소 🧥 우비)' },
      { done: seen('messenger'), label: '③ 💬 메신저: 고객·가게 메시지 확인 — 고객 요청에 빠른 답장하면 +₩300' },
      { done: seen('bank'), label: '④ 💳 뱅크 앱: 정산·오늘의 목표 확인, 하루를 마치면 🏁 퇴근하기' },
    ]);
  }

  private renderSteps(steps: ReadonlyArray<{ done: boolean; label: string }>): void {
    const doneCount = steps.filter((s) => s.done).length;
    this.guideFill.style.width = `${(doneCount / steps.length) * 100}%`;

    const firstPending = steps.findIndex((s) => !s.done);
    this.guideStepList.innerHTML = localizeKeyHints(
      steps
        .map((s, idx) => {
          const cls = s.done ? 'ob-step done' : idx === firstPending ? 'ob-step active' : 'ob-step';
          return `<div class="${cls}"><span>${s.done ? '✓' : '○'}</span><span>${s.label}</span></div>`;
        })
        .join(''),
    );
  }
}

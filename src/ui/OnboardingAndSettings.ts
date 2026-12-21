import {
  BINDABLE_ACTIONS,
  BindableAction,
  bindKey,
  codeFor,
  keyLabel,
  parseKeyBindings,
} from '../game/keyBindings';
import { AccessibilityPrefs, DEFAULT_ACCESSIBILITY, parseAccessibility } from '../game/accessibility';
import { parseUiScaleMode } from '../game/uiScale';
import { DEFAULT_NOTIFICATION_PREFS, NotificationPrefs, parseNotificationPrefs } from './phone/notificationPrefs';
import { GameSettings, GraphicsQuality } from '../types';
import type { DeliveryManager } from '../delivery/DeliveryManager';
import type { PlayerState } from '../player/PlayerController';
import { SaveBackup, applyBackup, backupFileName, buildBackup, parseBackup } from '../game/saveBackup';
import { OnboardingGuide, type OnboardingWatch } from './OnboardingGuide';

export type { OnboardingWatch };

/** Settings toggles #set-a11y-<key> and #set-notif-<key> */
const A11Y_KEYS: ReadonlyArray<keyof AccessibilityPrefs> = ['reduceMotion', 'largeText', 'colorSafe', 'subtitles'];
const NOTIF_KEYS: ReadonlyArray<keyof NotificationPrefs> = ['weather', 'messenger', 'goals', 'quietRiding'];

const SETTINGS_STORAGE_KEY = 'k_delivery_settings_v1';

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  masterVolume: 0.8,
  ambienceVolume: 1,
  voiceNaviEnabled: true,
  mouseSensitivity: 1.0,
  graphicsQuality: 'high',
  autoResolution: true,
  uiScale: 'auto',
  powerSaving: true,
  avoidIceRoutes: true,
  keyBindings: {},
  accessibility: { ...DEFAULT_ACCESSIBILITY },
  notifications: { ...DEFAULT_NOTIFICATION_PREFS },
};

export interface SettingsCallbacks {
  onApplySettings: (settings: GameSettings) => void;
  onTutorialCompleted: () => void;
  onOpenDistrictSelector?: () => void;
  /** A backup was loaded into storage (the game reloads to use it) */
  onSaveImported?: () => void;
}

/**
 * Manages:
 * 1. Persistent Game Settings Modal (Master Volume, Korean Voice Navi ON/OFF, Mouse Sensitivity, Graphics Quality)
 * 2. Compact 1-Minute First-Shift Interactive Onboarding Checklist (auto-advances as rider completes first delivery!)
 */
export class OnboardingAndSettings {
  public settings: GameSettings;
  public isSettingsOpen = false;

  private readonly callbacks: SettingsCallbacks;

  // Settings Modal elements
  private readonly openBtn = document.getElementById('open-settings-btn')!;
  private readonly modalBackdrop = document.getElementById('settings-modal')!;
  private readonly volInput = document.getElementById('set-volume') as HTMLInputElement;
  private readonly volValEl = document.getElementById('set-volume-val')!;
  private readonly voiceToggle = document.getElementById('set-voice-navi') as HTMLInputElement;
  private readonly sensInput = document.getElementById('set-sensitivity') as HTMLInputElement;
  private readonly sensValEl = document.getElementById('set-sensitivity-val')!;
  private readonly gfxSelect = document.getElementById('set-graphics') as HTMLSelectElement;
  private readonly uiScaleSelect = document.getElementById('set-ui-scale') as HTMLSelectElement | null;
  private readonly autoResToggle = document.getElementById('set-auto-res') as HTMLInputElement | null;
  private readonly powerSaveToggle = document.getElementById('set-power-save') as HTMLInputElement | null;
  private readonly importFileEl = document.getElementById('set-import-file') as HTMLInputElement;
  private readonly saveStatusEl = document.getElementById('set-save-status')!;
  private readonly guide: OnboardingGuide;

  constructor(callbacks: SettingsCallbacks) {
    this.callbacks = callbacks;
    this.settings = this.loadSettings();
    this.guide = new OnboardingGuide(() => this.callbacks.onTutorialCompleted());

    this.syncControlsFromState();

    this.openBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleSettingsModal();
    });

    this.modalBackdrop.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target === this.modalBackdrop) {
        this.closeSettingsModal();
        return;
      }
      const btn = target.closest('button') as HTMLButtonElement | null;
      if (!btn) return;
      if (btn.dataset.action === 'close') {
        this.closeSettingsModal();
      } else if (btn.dataset.action === 'open_districts') {
        this.closeSettingsModal();
        this.callbacks.onOpenDistrictSelector?.();
      } else if (btn.dataset.action === 'restart_tutorial') {
        this.restartTutorial();
        this.closeSettingsModal();
      } else if (btn.dataset.action === 'export_save') {
        this.exportSave();
      } else if (btn.dataset.action === 'import_save') {
        this.importFileEl.click();
      }
    });

    this.importFileEl.addEventListener('change', () => {
      const file = this.importFileEl.files?.[0];
      this.importFileEl.value = '';
      if (file) void file.text().then((text) => this.importSave(text));
    });

    this.volInput.addEventListener('input', () => {
      this.settings.masterVolume = Number(this.volInput.value) / 100;
      this.volValEl.textContent = `${Math.round(this.settings.masterVolume * 100)}%`;
      this.persistAndApply();
    });

    const ambIn = document.getElementById('set-ambience') as HTMLInputElement | null;
    ambIn?.addEventListener('input', () => {
      this.settings.ambienceVolume = Number(ambIn.value) / 100;
      const v = document.getElementById('set-ambience-val');
      if (v) v.textContent = `${Math.round(this.settings.ambienceVolume * 100)}%`;
      this.persistAndApply();
    });

    this.voiceToggle.addEventListener('change', () => {
      this.settings.voiceNaviEnabled = this.voiceToggle.checked;
      this.persistAndApply();
    });

    this.sensInput.addEventListener('input', () => {
      this.settings.mouseSensitivity = Number(this.sensInput.value);
      this.sensValEl.textContent = `${this.settings.mouseSensitivity.toFixed(1)}x`;
      this.persistAndApply();
    });

    this.gfxSelect.addEventListener('change', () => {
      this.settings.graphicsQuality = this.gfxSelect.value as GraphicsQuality;
      this.persistAndApply();
    });

    this.uiScaleSelect?.addEventListener('change', () => {
      this.settings.uiScale = parseUiScaleMode(this.uiScaleSelect!.value);
      this.persistAndApply();
    });

    this.autoResToggle?.addEventListener('change', () => {
      this.settings.autoResolution = this.autoResToggle!.checked;
      this.persistAndApply();
    });

    this.wireKeyBindings();
    for (const key of A11Y_KEYS) {
      document.getElementById(`set-a11y-${key}`)?.addEventListener('change', (e) => {
        this.settings.accessibility = { ...this.settings.accessibility, [key]: (e.target as HTMLInputElement).checked };
        this.persistAndApply();
      });
    }
    for (const key of NOTIF_KEYS) {
      document.getElementById(`set-notif-${key}`)?.addEventListener('change', (e) => {
        this.settings.notifications = { ...this.settings.notifications, [key]: (e.target as HTMLInputElement).checked };
        this.persistAndApply();
      });
    }

    const iceToggle = document.getElementById('set-avoid-ice') as HTMLInputElement | null;
    iceToggle?.addEventListener('change', () => {
      this.settings.avoidIceRoutes = iceToggle.checked;
      this.persistAndApply();
    });

    this.powerSaveToggle?.addEventListener('change', () => {
      this.settings.powerSaving = this.powerSaveToggle!.checked;
      this.persistAndApply();
    });
  }

  private loadSettings(): GameSettings {
    try {
      const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw)
        return {
          ...DEFAULT_GAME_SETTINGS,
          notifications: { ...DEFAULT_NOTIFICATION_PREFS },
          accessibility: { ...DEFAULT_ACCESSIBILITY },
          keyBindings: {},
        };
      const parsed = JSON.parse(raw) as Partial<GameSettings>;
      return {
        masterVolume:
          typeof parsed.masterVolume === 'number'
            ? Math.max(0, Math.min(1, parsed.masterVolume))
            : DEFAULT_GAME_SETTINGS.masterVolume,
        ambienceVolume:
          typeof parsed.ambienceVolume === 'number' && Number.isFinite(parsed.ambienceVolume)
            ? Math.max(0, Math.min(1, parsed.ambienceVolume))
            : DEFAULT_GAME_SETTINGS.ambienceVolume,
        voiceNaviEnabled:
          typeof parsed.voiceNaviEnabled === 'boolean'
            ? parsed.voiceNaviEnabled
            : DEFAULT_GAME_SETTINGS.voiceNaviEnabled,
        mouseSensitivity:
          typeof parsed.mouseSensitivity === 'number'
            ? Math.max(0.5, Math.min(2.0, parsed.mouseSensitivity))
            : DEFAULT_GAME_SETTINGS.mouseSensitivity,
        graphicsQuality:
          parsed.graphicsQuality === 'high' ||
          parsed.graphicsQuality === 'medium' ||
          parsed.graphicsQuality === 'low'
            ? parsed.graphicsQuality
            : DEFAULT_GAME_SETTINGS.graphicsQuality,
        autoResolution:
          typeof parsed.autoResolution === 'boolean' ? parsed.autoResolution : DEFAULT_GAME_SETTINGS.autoResolution,
        uiScale: parseUiScaleMode(parsed.uiScale),
        powerSaving: typeof parsed.powerSaving === 'boolean' ? parsed.powerSaving : DEFAULT_GAME_SETTINGS.powerSaving,
        avoidIceRoutes:
          typeof parsed.avoidIceRoutes === 'boolean' ? parsed.avoidIceRoutes : DEFAULT_GAME_SETTINGS.avoidIceRoutes,
        notifications: parseNotificationPrefs(parsed.notifications),
        accessibility: parseAccessibility(parsed.accessibility),
        keyBindings: parseKeyBindings(parsed.keyBindings),
      };
    } catch {
      return { ...DEFAULT_GAME_SETTINGS };
    }
  }

  /** The action waiting for its new key (설정 ⌨️ 키 설정), or null */
  private bindingAction: BindableAction | null = null;

  /** ⌨️ 키 설정 list: click an action, press the new key (Esc cancels); a key used elsewhere swaps */
  private wireKeyBindings(): void {
    const list = document.getElementById('set-keys');
    if (!list) return;
    list.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
      if (!btn) return;
      if (btn.dataset.keysReset) {
        this.settings.keyBindings = {};
        this.bindingAction = null;
        this.persistAndApply();
        this.renderKeyBindings();
        return;
      }
      if (btn.dataset.bind) {
        this.bindingAction = btn.dataset.bind as BindableAction;
        this.renderKeyBindings();
      }
    });
    // capture phase: the key goes to the binding, not to the game
    window.addEventListener(
      'keydown',
      (e) => {
        if (!this.bindingAction) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const action = this.bindingAction;
        this.bindingAction = null;
        const status = document.getElementById('set-keys-status');
        if (e.code !== 'Escape') {
          const next = bindKey(this.settings.keyBindings, action, e.code);
          if (next) {
            this.settings.keyBindings = next;
            this.persistAndApply();
            if (status) status.textContent = '';
          } else if (status) {
            status.textContent = `${keyLabel(e.code)} 키는 쓸 수 없어요 (메뉴·방향키·Space·Enter·숫자 1~4는 고정)`;
          }
        }
        this.renderKeyBindings();
      },
      true,
    );
    this.renderKeyBindings();
  }

  private renderKeyBindings(): void {
    const rows = document.getElementById('set-keys-rows');
    if (!rows) return;
    rows.innerHTML = BINDABLE_ACTIONS.map((a) => {
      const waiting = this.bindingAction === a.id;
      const code = codeFor(this.settings.keyBindings, a.id);
      return `<div class="set-key-row"><span>${a.label}</span><button class="set-key-btn ${waiting ? 'waiting' : ''} ${code !== a.code ? 'changed' : ''}" data-bind="${a.id}">${waiting ? '키를 누르세요… (Esc 취소)' : keyLabel(code)}</button></div>`;
    }).join('');
  }

  private syncControlsFromState(): void {
    this.volInput.value = String(Math.round(this.settings.masterVolume * 100));
    this.volValEl.textContent = `${Math.round(this.settings.masterVolume * 100)}%`;
    const ambIn = document.getElementById('set-ambience') as HTMLInputElement | null;
    if (ambIn) ambIn.value = String(Math.round(this.settings.ambienceVolume * 100));
    const ambVal = document.getElementById('set-ambience-val');
    if (ambVal) ambVal.textContent = `${Math.round(this.settings.ambienceVolume * 100)}%`;
    this.voiceToggle.checked = this.settings.voiceNaviEnabled;
    this.sensInput.value = String(this.settings.mouseSensitivity);
    this.sensValEl.textContent = `${this.settings.mouseSensitivity.toFixed(1)}x`;
    this.gfxSelect.value = this.settings.graphicsQuality;
    if (this.uiScaleSelect) this.uiScaleSelect.value = this.settings.uiScale;
    if (this.autoResToggle) this.autoResToggle.checked = this.settings.autoResolution;
    if (this.powerSaveToggle) this.powerSaveToggle.checked = this.settings.powerSaving;
    const iceToggle = document.getElementById('set-avoid-ice') as HTMLInputElement | null;
    if (iceToggle) iceToggle.checked = this.settings.avoidIceRoutes;
    for (const key of A11Y_KEYS) {
      const el = document.getElementById(`set-a11y-${key}`) as HTMLInputElement | null;
      if (el) el.checked = this.settings.accessibility[key];
    }
    this.renderKeyBindings();
    for (const key of NOTIF_KEYS) {
      const el = document.getElementById(`set-notif-${key}`) as HTMLInputElement | null;
      if (el) el.checked = this.settings.notifications[key];
    }
  }

  private persistAndApply(): void {
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // ignore
    }
    this.callbacks.onApplySettings(this.settings);
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    if (this.settings.graphicsQuality === quality) return;
    this.settings.graphicsQuality = quality;
    this.syncControlsFromState();
    this.persistAndApply();
  }

  public openSettingsModal(): void {
    this.isSettingsOpen = true;
    this.syncControlsFromState();
    this.modalBackdrop.classList.remove('hidden');
  }

  public closeSettingsModal(): void {
    this.isSettingsOpen = false;
    this.modalBackdrop.classList.add('hidden');
  }

  /** Downloads every saved key as one backup file */
  public exportSave(): SaveBackup {
    const backup = buildBackup(window.localStorage, new Date().toISOString());
    const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = backupFileName(backup.savedAt);
    a.click();
    URL.revokeObjectURL(a.href);
    this.saveStatusEl.textContent = `💾 ${a.download} 저장됨`;
    return backup;
  }

  /**
   * Loads a backup file's text: checked first, then the rider confirms (it replaces the current save) and the game
   * reloads with it. Returns whether it was applied.
   */
  public importSave(text: string, confirmFn: (msg: string) => boolean = (m) => window.confirm(m)): boolean {
    const parsed = parseBackup(text);
    if (!parsed.ok) {
      this.saveStatusEl.textContent = `⚠️ 불러올 수 없어요: ${parsed.reason}`;
      return false;
    }
    const when = parsed.backup.savedAt ? parsed.backup.savedAt.slice(0, 16).replace('T', ' ') : '날짜 모름';
    if (!confirmFn(`${when} 백업으로 지금 세이브를 덮어쓸까요? (지금 진행은 사라져요)`)) return false;
    applyBackup(window.localStorage, parsed.backup);
    this.saveStatusEl.textContent = '📂 불러왔어요 · 다시 시작합니다';
    this.callbacks.onSaveImported?.();
    return true;
  }

  public toggleSettingsModal(): void {
    if (this.isSettingsOpen) this.closeSettingsModal();
    else this.openSettingsModal();
  }

  /** Skip / finish the current onboarding guide stage */
  public dismissTutorial(): void {
    this.guide.dismiss();
  }

  public restartTutorial(): void {
    this.guide.restart();
  }

  /** Tracks live player progress through the 3-stage onboarding checklist */
  public updateOnboarding(player: PlayerState, delivery: DeliveryManager, watch: OnboardingWatch): void {
    this.guide.update(player, delivery, watch);
  }
}

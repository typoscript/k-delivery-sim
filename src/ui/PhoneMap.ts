import { localizeCanvasText } from '../game/keyBindings';
import * as THREE from 'three';
import { PlayerState } from '../player/PlayerController';
import { ScooterState } from '../vehicle/ScooterPhysics';
import { CityMapInfo } from '../world/CityWorld';
import { DeliveryManager, NavigationPlan } from '../delivery/DeliveryManager';
import { DispatchOffer } from '../delivery/OrderDispatchManager';
import { SignalStateSnapshot } from '../world/TrafficSystem';
import type { PhoneCallbacks, PhonePlacement, PhoneTab, PhoneTopNav } from './phone/types';
import { MapViewState, createMapViewState } from './phone/mapView';
import { TouchHandState } from './phone/touchHand';
import { DispatchPopupEls, DispatchPopupState } from './phone/topbarBanners';
import { Ripple3DState } from './phone/screen3D';
import type { PhoneApp } from './phone/weatherApp';
import type { WeatherReport } from '../game/weatherReport';
import type { Messenger } from '../delivery/messenger';
import { NotificationCenter } from './phone/notifications';
import { DEFAULT_NOTIFICATION_PREFS, NotificationPrefs, notificationDelivery } from './phone/notificationPrefs';

export type { PhoneCallbacks, PhonePlacement, PhoneTab, PhoneTopNav } from './phone/types';

import {
  setExternal3DHandHover as setExternal3DHandHoverFn,
  setExternal3DHandDragging as setExternal3DHandDraggingFn,
  triggerExternal3DHandTap as triggerExternal3DHandTapFn,
  handle3DScreenTouch as handle3DScreenTouchFn,
} from './phone/phoneTouch3D';
import {
  stepBattery as stepBatteryFn,
  rechargeBatteryFull as rechargeBatteryFullFn,
} from './phone/phoneBattery';
import {
  setPlacement as setPlacementFn,
  setZoomed as setZoomedFn,
  toggleZoom as toggleZoomFn,
  toggleWithTab as toggleWithTabFn,
  syncOverlayVisibility as syncOverlayVisibilityFn,
  syncZoomCanvasSize as syncZoomCanvasSizeFn,
} from './phone/phonePlacement';
import {
  update as updateFn,
  syncDeliverySheet as syncDeliverySheetFn,
} from './phone/phoneFrame';
import { wirePhoneDomEvents } from './phone/phoneBindings';
import {
  cycleApp as cycleAppFn,
  openNotification as openNotificationFn,
  restoreSavedApp as restoreSavedAppFn,
  setApp as setAppFn,
  syncDockBadge as syncDockBadgeFn,
  syncMessengerApp as syncMessengerAppFn,
  syncNotifications as syncNotificationsFn,
  syncTopNavHighlight as syncTopNavHighlightFn,
  syncWeatherApp as syncWeatherAppFn,
  toggleNotifications as toggleNotificationsFn,
} from './phone/phoneAppsHost';

/** Last open phone app (localStorage) */
export const PHONE_APP_STORAGE_KEY = 'k_delivery_phone_app_v1';

export class PhoneMap {
  // Offscreen high-res canvas & live Three.js texture rendered onto 3D Handheld / Handlebar-Mounted Phone!
  /** @internal phone/* */
  readonly texCanvas: HTMLCanvasElement;
  /** @internal phone/* */
  readonly texCtx: CanvasRenderingContext2D;
  public readonly screenTexture: THREE.CanvasTexture;

  // Interactive Zoomed-In Focus Overlay elements
  /** @internal phone/* */
  readonly zoomBackdropEl = document.getElementById('phone-zoom-backdrop')!;
  /** @internal phone/* */
  readonly phoneEl = document.getElementById('rider-phone')!;
  /** @internal phone/* */
  readonly phoneScreenEl = document.querySelector('#rider-phone .phone-screen') as HTMLElement;
  /** @internal phone/* */
  readonly touchHandEl = document.getElementById('phone-touch-hand')!;
  /** @internal phone/* */
  readonly touchRippleLayerEl = document.getElementById('phone-touch-ripple-layer')!;
  /** @internal phone/* */
  readonly pocketPillEl = document.getElementById('phone-pocket-pill')!;
  /** @internal phone/* */
  readonly pocketKeyEl = document.getElementById('pocket-pill-key')!;
  /** @internal phone/* */
  readonly pocketPillTextEl = document.getElementById('pocket-pill-text')!;
  /** @internal phone/* */
  readonly pocketBadgeEl = document.getElementById('pocket-mission-dot')!;
  /** @internal phone/* */
  readonly placementTagEl = document.getElementById('phone-placement-tag')!;

  /** @internal phone/* */
  readonly zoomCanvas = document.getElementById('phone-map-canvas') as HTMLCanvasElement;
  /** @internal phone/* */
  readonly zoomCtx = this.zoomCanvas.getContext('2d')!;
  /** @internal phone/* */
  readonly clockEl = document.getElementById('phone-clock')!;
  /** Game clock "HH:MM" shown in the phone status bar */
  public clockLabel: string | null = null;
  /** @internal phone/* */
  readonly battPctEl = document.getElementById('sb-battery-pct')!;
  /** @internal phone/* */
  readonly battWrapEl = document.getElementById('sb-battery-wrap')!;
  /** @internal phone/* */
  readonly battFillEl = document.getElementById('sb-battery-fill')!;
  /** @internal phone/* */
  readonly deadOverlayEl = document.getElementById('phone-dead-overlay')!;
  /** @internal phone/* */
  readonly areaEl = document.getElementById('phone-area-name')!;
  /** @internal phone/* */
  readonly earningsEl = document.getElementById('phone-earnings')!;
  /** @internal phone/* */
  readonly statusPillEl = document.getElementById('phone-status-pill')!;
  /** @internal phone/* */
  readonly pinTooltipEl = document.getElementById('phone-pin-tooltip')!;
  /** @internal phone/* */
  readonly camAlertEl = document.getElementById('phone-cam-alert')!;
  /** @internal phone/* */
  readonly cookingBannerEl = document.getElementById('phone-cooking-banner')!;
  /** @internal phone/* */
  readonly topNavEl = document.getElementById('phone-top-nav')!;
  /** @internal phone/* */
  readonly bottomSheetEl = document.querySelector('.app-bottom-sheet') as HTMLElement;
  /** @internal phone/* */
  readonly sheetBodyEl = document.getElementById('phone-sheet-body')!;

  /** @internal phone/* */
  readonly zoomInBtn = document.getElementById('map-zoom-in')!;
  /** @internal phone/* */
  readonly zoomOutBtn = document.getElementById('map-zoom-out')!;
  /** @internal phone/* */
  readonly followBtn = document.getElementById('map-follow-btn')!;
  /** @internal phone/* */
  readonly unzoomBtn = document.getElementById('phone-unzoom-btn')!;
  /** @internal phone/* */
  readonly stowBtn = document.getElementById('phone-stow-btn')!;

  // 20-Second Incoming Call Popup DOM elements inside Zoomed Smartphone
  /** @internal phone/* */
  readonly dispatchEls: DispatchPopupEls = {
    dispatchPopupEl: document.getElementById('phone-dispatch-popup')!,
    dispatchCardEl: document.getElementById('dispatch-popup-card')!,
    dpTypeBadgeEl: document.getElementById('dp-type-badge')!,
    dpRingFgEl: document.getElementById('dp-ring-fg')!,
    dpTimerTextEl: document.getElementById('dp-timer-text')!,
    dpFeeEl: document.getElementById('dp-fee')!,
    dpSubMetaEl: document.getElementById('dp-sub-meta')!,
    dpStopsEl: document.getElementById('dp-stops')!,
    bannerEl: document.getElementById('phone-dispatch-banner')!,
    bannerTitleEl: document.getElementById('db-title')!,
    bannerMetaEl: document.getElementById('db-meta')!,
    bannerFillEl: document.getElementById('db-progress-fill')!,
  };
  /** @internal phone/* */
  readonly dispatchState: DispatchPopupState = {
    lastOfferPopupId: '',
    lastOfferPulseTick: 0,
    expandedOfferId: '',
    currentOfferId: '',
  };

  /** Open app: the delivery app (map + calls), weather app, messenger or rider bank */
  public app: PhoneApp = 'delivery';
  /** Latest weather app report (set by the game clock every game minute) */
  public weatherReport: WeatherReport | null = null;
  /** @internal phone/* */
  readonly appDockEl = document.getElementById('phone-app-dock')!;
  /** @internal phone/* */
  readonly weatherAppEl = document.getElementById('phone-weather-app')!;
  /** @internal phone/* */
  weatherHtmlKey = '';
  /** The rider's messenger (set once by the game: DeliveryManager.messenger) */
  public messenger: Messenger | null = null;
  /** @internal phone/* */
  readonly messengerAppEl = document.getElementById('phone-messenger-app')!;
  /** @internal phone/* */
  readonly dockMsgBadgeEl = document.getElementById('dock-msg-badge')!;
  /** Open chat in the messenger (null = the chat list) */
  /** @internal phone/* */
  openThreadId: string | null = null;
  /** @internal phone/* */
  messengerHtmlKey = '';
  /** @internal phone/* */
  dockBadgeCount = -1;
  /** Notification center (status bar tap pulls the list down on the zoomed phone) */
  public readonly notifications = new NotificationCenter();
  /** @internal phone/* */
  readonly notifDrawerEl = document.getElementById('phone-notif-drawer')!;
  /** @internal phone/* */
  readonly notifBadgeEl = document.getElementById('sb-notif-badge')!;
  /** @internal phone/* */
  notifOpen = false;
  /** @internal phone/* */
  notifKey = '';

  /** @internal phone/* */
  readonly callbacks: PhoneCallbacks;
  public placement: PhonePlacement = 'pocket';
  public isZoomed = false;
  /** True while the 1st-person touching/dragging finger is active over the 3D in-world phone */
  public get is3DHandActive(): boolean {
    return this.touchHandEl.classList.contains('active');
  }
  public battery = 88; // 0..100% live smartphone battery
  /** Power saving (battery at 15% or less, not charging): dimmer screen, slower refresh, slower drain */
  public powerSave = false;
  public isWirelessCharging = false;
  /** @internal phone/* */
  lowBatteryWarned = false;
  /** @internal phone/* */
  deadBatteryWarned = false;
  public topNav: PhoneTopNav = 'calls';
  public activeTab: PhoneTab = 'calls';

  // GPS map camera / pan-drag state (see phone/mapView.ts)
  /** GPS map camera / zoom state (the in-world phone touch zooms it too) */
  public readonly view: MapViewState = createMapViewState();
  /** @internal phone/* */
  readonly touchState: TouchHandState = { tapTimer: null };
  /** @internal phone/* */
  lastSheetFingerprint = '';
  /** @internal phone/* */
  last3DRenderTime = -1;
  /** @internal phone/* */
  last3DZoomLevel = -1;
  /** @internal phone/* */
  lastZoomMapRenderTime = -1;
  /** @internal phone/* */
  lastZoomMapLevel = -1;
  /** @internal phone/* */
  lastZoomCanvasW = -1;
  /** @internal phone/* */
  lastZoomCanvasH = -1;
  /** @internal phone/* */
  readonly ripple3D: Ripple3DState = { current: null };
  /** @internal phone/* */
  lastElapsed = 0;

  /** Notification settings (read when a notification arrives; the game points this at the saved settings) */
  public notifPrefs: () => NotificationPrefs = () => DEFAULT_NOTIFICATION_PREFS;
  /** The rider is on the scooter (set every frame): 방해 금지 keeps pop-ups away while riding */
  public ridingNow = false;

  constructor(callbacks: PhoneCallbacks) {
    this.callbacks = callbacks;

    // 360x680 crisp canvas texture for the 3D phone in hand & on scooter mount
    this.texCanvas = document.createElement('canvas');
    this.texCanvas.width = 360;
    this.texCanvas.height = 680;
    this.texCtx = this.texCanvas.getContext('2d')!;
    // the 3D screen and the zoomed map write key hints ([V], [Tab] ...): show the player's keys
    localizeCanvasText(this.texCtx);
    localizeCanvasText(this.zoomCtx);
    this.screenTexture = new THREE.CanvasTexture(this.texCanvas);
    this.screenTexture.colorSpace = THREE.SRGBColorSpace;
    this.screenTexture.minFilter = THREE.LinearFilter;
    this.screenTexture.magFilter = THREE.LinearFilter;

    wirePhoneDomEvents(this);
    this.setPlacement('pocket');
    restoreSavedAppFn(this);
  }

  /** Drives the 1st-person touching hand when hovering over the in-world 3D phone without zooming */
  public setExternal3DHandHover(active: boolean, clientX: number, clientY: number): void {
    setExternal3DHandHoverFn(this, active, clientX, clientY);
  }

  /** Keeps the 1st-person touching finger pressed onto the 3D glass while dragging the map */
  public setExternal3DHandDragging(dragging: boolean, clientX: number, clientY: number): void {
    setExternal3DHandDraggingFn(this, dragging, clientX, clientY);
  }

  /** Triggers a brief tap-down press on the 1st-person touching hand over the 3D phone */
  public triggerExternal3DHandTap(clientX: number, clientY: number): void {
    triggerExternal3DHandTapFn(this, clientX, clientY);
  }

  /** True when the in-world 3D screen is currently showing the interactive GPS map (can be panned by dragging) */
  public canDrag3DMap(activeOfferId: string | null): boolean {
    if (this.app !== 'delivery' || this.isNotificationsOpen || this.battery <= 0.05) return false;
    if (activeOfferId !== null && this.dispatchState.expandedOfferId === activeOfferId) return false;
    return true;
  }

  /** Syncs GPS player-follow lock across both the 3D screen and the zoomed follow button */
  public setMapFollowPlayer(follow: boolean): void {
    this.view.followPlayer = follow;
    if (follow) {
      this.view.panVelX = 0;
      this.view.panVelZ = 0;
    }
    this.followBtn.classList.toggle('active', follow);
    this.last3DRenderTime = -1;
    this.lastZoomMapRenderTime = -1;
  }

  /** Forces the 3D screen texture to redraw on the next frame (used while dragging / wheel-zooming) */
  public request3DRedraw(): void {
    this.last3DRenderTime = -1;
  }

  /** Direct in-world UV touch hit-testing on the 360x680 3D phone screen canvas */
  public handle3DScreenTouch(
    u: number,
    v: number,
    activeOfferId: string | null,
  ): 'accept_offer' | 'reject_offer' | 'expand_offer' | 'switch_app' | 'recenter' | 'zoom' {
    return handle3DScreenTouchFn(this, u, v, activeOfferId);
  }

  /** @internal phone/* */
  syncTopNavHighlight(): void {
    syncTopNavHighlightFn(this);
  }

  /** Steps smartphone battery drain (on-foot/zoomed) and handlebar-mount wireless charging */
  public stepBattery(
    dt: number,
    scooterEngineOn: boolean,
    onWirelessChargeStart?: () => void,
    onLowBattery?: () => void,
    onBatteryDead?: () => void,
    chargeSpeedMul = 1.0,
  ): void {
    stepBatteryFn(this, dt, scooterEngineOn, onWirelessChargeStart, onLowBattery, onBatteryDead, chargeSpeedMul);
  }

  public rechargeBatteryFull(): void {
    rechargeBatteryFullFn(this);
  }

  public setPlacement(next: PhonePlacement): void {
    setPlacementFn(this, next);
  }

  public setZoomed(zoomed: boolean): boolean {
    return setZoomedFn(this, zoomed);
  }

  public toggleZoom(isRiding: boolean): { zoomed: boolean; message: string } {
    return toggleZoomFn(this, isRiding);
  }

  public toggleWithTab(
    isRiding: boolean,
    nearScooter: boolean,
  ): {
    placement: PhonePlacement;
    anim?: 'mount' | 'unmount';
    blocked?: boolean;
    message: string;
  } {
    return toggleWithTabFn(this, isRiding, nearScooter);
  }

  /** @internal phone/* */
  syncOverlayVisibility(): void {
    syncOverlayVisibilityFn(this);
  }

  /** @internal phone/* */
  syncZoomCanvasSize(): void {
    syncZoomCanvasSizeFn(this);
  }

  public update(
    player: PlayerState,
    scooter: ScooterState,
    delivery: DeliveryManager,
    activeOffer: DispatchOffer | null,
    navPlan: NavigationPlan,
    signalState: SignalStateSnapshot,
    isNight: boolean,
    elapsedTime: number,
    mapInfo: CityMapInfo,
  ): void {
    updateFn(this, player, scooter, delivery, activeOffer, navPlan, signalState, isNight, elapsedTime, mapInfo);
  }

  /** @internal phone/* */
  syncDeliverySheet(player: PlayerState, delivery: DeliveryManager, navPlan: NavigationPlan): void {
    syncDeliverySheetFn(this, player, delivery, navPlan);
  }

  /** Is the notification list pulled down (zoomed drawer and 3D screen) */
  public get isNotificationsOpen(): boolean {
    return this.notifOpen;
  }

  /** A tapped notification: its app opens (weather / messenger / bank) and the list closes */
  public openNotification(id: number): void {
    openNotificationFn(this, id);
  }

  /** Pulls the notification list down (or up); opening it reads everything */
  public toggleNotifications(open?: boolean): void {
    toggleNotificationsFn(this, open);
  }

  /** Adds a notification (also stored in the center). Returns 'show', 'quiet', or 'off'. */
  public notify(icon: string, app: string, text: string): 'show' | 'quiet' | 'off' {
    const how = notificationDelivery(this.notifPrefs(), app, this.ridingNow);
    if (how === 'off') return how;
    this.notifications.push(icon, app, text, this.clockLabel ?? '');
    if (this.notifOpen) this.notifications.markAllRead();
    return how;
  }

  /** 방해 금지 is on and the rider is riding: pop-ups wait in the notification center */
  public get quietNow(): boolean {
    return this.notifPrefs().quietRiding && this.ridingNow;
  }

  /** @internal phone/* */
  syncNotifications(): void {
    syncNotificationsFn(this);
  }

  /** [Y]: the next app on the dock */
  public cycleApp(): PhoneApp {
    return cycleAppFn(this);
  }

  /** Switches the open app (remembered across reloads) */
  public setApp(app: PhoneApp): void {
    setAppFn(this, app);
  }

  /** @internal phone/* */
  syncMessengerApp(): void {
    syncMessengerAppFn(this);
  }

  /** @internal phone/* */
  syncDockBadge(): void {
    syncDockBadgeFn(this);
  }

  /** @internal phone/* */
  syncWeatherApp(): void {
    syncWeatherAppFn(this);
  }
}

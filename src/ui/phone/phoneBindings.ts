/** Wires DOM event listeners & gestures for the zoomed smartphone overlay */
import type { PhoneMap } from '../PhoneMap';
import type { PhoneTab, PhoneTopNav } from './types';
import type { PhoneApp } from './weatherApp';
import { setupMapPanAndZoom, setupMapZoomButtons } from './mapView';
import { setupTouchHandInteraction } from './touchHand';
import { loadNotificationSave, storeNotificationSave } from './notifications';
import { setTopNav } from './phoneAppsHost';

export function wirePhoneDomEvents(host: PhoneMap): void {
  setupMapZoomButtons(host.zoomInBtn, host.zoomOutBtn, host.followBtn, host.view);

  host.unzoomBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    host.callbacks.onToggleZoom();
  });

  host.stowBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    host.callbacks.onTogglePhone();
  });

  host.zoomBackdropEl.addEventListener('click', (e) => {
    if (e.target === host.zoomBackdropEl) {
      host.callbacks.onToggleZoom();
    }
  });

  host.pocketPillEl.addEventListener('click', (e) => {
    e.stopPropagation();
    if (host.placement === 'pocket' || host.pocketPillEl.classList.contains('away')) {
      host.callbacks.onTogglePhone();
    } else {
      host.callbacks.onToggleZoom();
    }
  });

  host.messengerAppEl.addEventListener('click', (e) => {
    e.stopPropagation();
    const btn = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    if (!btn || !host.messenger) return;
    if (btn.dataset.back) {
      host.openThreadId = null;
    } else if (btn.dataset.reply && btn.dataset.thread) {
      host.callbacks.onChatReply?.(btn.dataset.thread, btn.dataset.reply);
    } else if (btn.dataset.thread) {
      host.openThreadId = btn.dataset.thread;
      host.messenger.markRead(btn.dataset.thread);
    }
    host.messengerHtmlKey = '';
    host.syncMessengerApp();
  });

  document.getElementById('phone-statusbar')!.addEventListener('click', (e) => {
    e.stopPropagation();
    host.toggleNotifications();
  });
  host.notifDrawerEl.addEventListener('click', (e) => {
    e.stopPropagation();
    const btn = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    if (btn?.dataset.notif === 'clear') host.notifications.clear();
    if (btn?.dataset.notif === 'close') host.toggleNotifications(false);
    if (btn?.dataset.notifId) host.openNotification(Number(btn.dataset.notifId));
    host.syncNotifications();
  });
  // the notification list survives a reload
  host.notifications.restore(loadNotificationSave());
  host.notifications.onChange = (c) => storeNotificationSave(c.toSave());

  host.appDockEl.addEventListener('click', (e) => {
    e.stopPropagation();
    const btn = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    const app = btn?.dataset.app as PhoneApp | undefined;
    if (app) host.setApp(app);
  });

  host.topNavEl.addEventListener('click', (e) => {
    e.stopPropagation();
    const target = e.target as HTMLElement;
    const btn = target.closest('button') as HTMLButtonElement | null;
    const nextTop = btn?.dataset.topnav as PhoneTopNav | undefined;
    if (!nextTop) return;
    setTopNav(host, nextTop);
  });

  host.sheetBodyEl.addEventListener('click', (e) => {
    e.stopPropagation();
    const target = e.target as HTMLElement;
    const btn = target.closest('button') as HTMLButtonElement | null;
    if (!btn) return;

    const action = btn.dataset.action;
    if (action === 'tab' && btn.dataset.tab) {
      host.activeTab = btn.dataset.tab as PhoneTab;
      if (host.activeTab === 'calls' || host.activeTab === 'accepted') host.topNav = 'calls';
      else if (host.activeTab === 'route' || host.activeTab === 'checklist') host.topNav = 'nav';
      else host.topNav = 'earnings';
      host.syncTopNavHighlight();
      host.lastSheetFingerprint = '';
    } else if (action === 'accept' && btn.dataset.id) {
      host.callbacks.onAcceptOrder(btn.dataset.id);
      host.lastSheetFingerprint = '';
    } else if (action === 'refresh') {
      host.callbacks.onRefreshOrders();
      host.lastSheetFingerprint = '';
    } else if (action === 'cancel' && btn.dataset.id) {
      host.callbacks.onCancelMission(btn.dataset.id);
      host.lastSheetFingerprint = '';
    } else if (action === 'focus' && btn.dataset.id) {
      host.callbacks.onSelectMission(btn.dataset.id);
      host.lastSheetFingerprint = '';
    } else if (action === 'auto_route') {
      host.callbacks.onSelectMission(null);
      host.lastSheetFingerprint = '';
    } else if (action === 'open_report') {
      host.callbacks.onOpenDailyReport();
    } else if (action === 'clock_out') {
      host.callbacks.onClockOut();
      host.lastSheetFingerprint = '';
    } else if (action === 'interact') {
      host.callbacks.onInteractMission();
    }
  });

  const onOfferClick = (e: MouseEvent) => {
    e.stopPropagation();
    const target = e.target as HTMLElement;
    const btn = target.closest('button') as HTMLButtonElement | null;
    if (!btn) return;
    if (btn.dataset.action === 'accept_offer') {
      host.callbacks.onAcceptDispatchOffer();
    } else if (btn.dataset.action === 'reject_offer') {
      host.callbacks.onRejectDispatchOffer();
    } else if (btn.dataset.action === 'expand_offer') {
      host.dispatchState.expandedOfferId = host.dispatchState.currentOfferId;
    }
  };
  host.dispatchEls.dispatchPopupEl.addEventListener('click', onOfferClick);
  host.dispatchEls.bannerEl.addEventListener('click', onOfferClick);

  host.followBtn.classList.add('active');
  setupTouchHandInteraction(
    {
      phoneScreenEl: host.phoneScreenEl,
      touchHandEl: host.touchHandEl,
      touchRippleLayerEl: host.touchRippleLayerEl,
    },
    host.touchState,
    host.view,
    () => host.isZoomed,
    host.callbacks,
  );
  setupMapPanAndZoom(host.zoomCanvas, host.followBtn, host.touchHandEl, host.view, () => host.isZoomed);
}

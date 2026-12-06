/** Touching the in-world 3D phone: the hover hand, tap ripple and what a tap at a screen UV does */
import type { PhoneMap } from '../PhoneMap';
import { clamp } from '../../types';
import { hitCallBanner } from './callBanner3D';
import { hitDock3D } from './weatherApp';
import { hitMessengerReply3D } from './messengerApp';
import { hitNotification3D } from './notifications';
import { hitRecenter3D } from './screen3D';

/**
 * Drives the 1st-person touching hand when hovering over the in-world 3D phone
 * (mounted on scooter handlebar or held in 3D hand) without zooming!
 */
export function setExternal3DHandHover(host: PhoneMap, active: boolean, clientX: number, clientY: number): void {
  if (host.isZoomed) return;
  if (active) {
    host.touchHandEl.style.transform = `translate3d(${clientX}px, ${clientY}px, 0)`;
    host.touchHandEl.classList.add('active');
    document.body.classList.add('phone-3d-hover');
  } else {
    host.touchHandEl.classList.remove('active', 'tapping');
    document.body.classList.remove('phone-3d-hover');
  }
}

/** Triggers a brief tap-down press on the 1st-person touching hand over the 3D phone */
export function triggerExternal3DHandTap(host: PhoneMap, clientX: number, clientY: number): void {
  host.touchHandEl.style.transform = `translate3d(${clientX}px, ${clientY}px, 0)`;
  host.touchHandEl.classList.add('active', 'tapping');
  if (host.touchState.tapTimer !== null) {
    window.clearTimeout(host.touchState.tapTimer);
  }
  host.touchState.tapTimer = window.setTimeout(() => {
    host.touchHandEl.classList.remove('tapping');
    host.touchState.tapTimer = null;
  }, 170);
}

/** Keeps the 1st-person touching finger pressed onto the 3D glass while dragging the map */
export function setExternal3DHandDragging(host: PhoneMap, dragging: boolean, clientX: number, clientY: number): void {
  if (host.isZoomed) return;
  if (dragging) {
    if (host.touchState.tapTimer !== null) {
      window.clearTimeout(host.touchState.tapTimer);
      host.touchState.tapTimer = null;
    }
    host.touchHandEl.style.transform = `translate3d(${clientX}px, ${clientY}px, 0)`;
    host.touchHandEl.classList.add('active', 'tapping');
    document.body.classList.add('phone-3d-hover');
  } else {
    host.touchHandEl.classList.remove('tapping');
  }
}

/**
 * Direct in-world UV touch hit-testing on the 360x680 3D phone screen canvas!
 * Allows riders to tap [👆 콜 수락] / [거절] / [🎯 내 위치] right on the 3D handlebar or handheld phone
 * without opening the full-screen zoom modal.
 */
export function handle3DScreenTouch(
  host: PhoneMap,
  u: number,
  v: number,
  activeOfferId: string | null,
): 'accept_offer' | 'reject_offer' | 'expand_offer' | 'switch_app' | 'recenter' | 'zoom' {
  const hasActiveOffer = activeOfferId !== null;
  const cx = clamp(u, 0, 1) * host.texCanvas.width;
  const cy = clamp(1 - v, 0, 1) * host.texCanvas.height;

  // Show expanding touch ripple directly on the 3D phone canvas texture!
  host.ripple3D.current = { x: cx, y: cy, bornAt: host.lastElapsed };
  host.last3DRenderTime = -1;
  host.lastZoomMapRenderTime = -1;
  host.callbacks.onScreenTap?.();

  // The status bar pulls the notification list down (tap again to close); while it is open a tap closes it
  if (host.isNotificationsOpen) {
    // a row opens its app; anywhere else (or the status bar) closes the list
    const n = cy > 36 ? hitNotification3D(host.notifications, cx, cy, host.texCanvas.width) : null;
    if (n) host.openNotification(n.id);
    else host.toggleNotifications(false);
    return 'switch_app';
  }
  if (cy <= 36) {
    host.toggleNotifications();
    return 'switch_app';
  }

  // The dock at the bottom of the screen switches apps right on the 3D phone
  const app = hitDock3D(cx, cy, host.texCanvas.width, host.texCanvas.height);
  if (app) {
    host.setApp(app);
    return 'switch_app';
  }

  // Messenger: quick-reply buttons for the chat waiting for an answer (an incoming call banner still goes first)
  if (host.app === 'messenger' && host.messenger && !hasActiveOffer) {
    const reply = hitMessengerReply3D(host.messenger, cx, cy, host.texCanvas.width, host.texCanvas.height);
    if (reply) {
      host.callbacks.onChatReply?.(reply.threadId, reply.replyId);
      host.last3DRenderTime = -1;
      return 'switch_app';
    }
  }

  // Recenter button ("🎯 내 위치") when the rider panned the 3D map away from themselves
  const expandedOffer = hasActiveOffer && host.dispatchState.expandedOfferId === activeOfferId;
  if (!expandedOffer && host.app === 'delivery' && !host.view.followPlayer) {
    if (hitRecenter3D(cx, cy, host.texCanvas.width, host.texCanvas.height)) {
      host.setMapFollowPlayer(true);
      return 'recenter';
    }
  }

  if (hasActiveOffer && host.dispatchState.expandedOfferId !== activeOfferId) {
    // Compact banner: 수락 / ✕, or the banner body opens the full card (in this view and the zoomed one)
    const hit = hitCallBanner(cx, cy, host.texCanvas.width);
    if (hit === 'expand_offer') {
      host.dispatchState.expandedOfferId = activeOfferId;
      host.last3DRenderTime = -1;
    }
    if (hit) return hit;
  } else if (hasActiveOffer) {
    // Match split CTA button row drawn in render3DDispatchCallCard (y = 452..502, padded slightly for touch)
    if (cy >= 438 && cy <= 518) {
      if (cx >= 134 && cx <= 336) {
        return 'accept_offer';
      }
      if (cx >= 24 && cx < 134) {
        return 'reject_offer';
      }
    }
  }
  return 'zoom';
}

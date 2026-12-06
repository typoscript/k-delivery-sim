import * as THREE from 'three';
import { GameContext } from './GameContext';
import { DeliveryFlow } from './deliveryFlow';
import { DOUBLE_TAP_MS, DoubleTapZoomGesture, MAX_MAP_ZOOM, MIN_MAP_ZOOM } from '../ui/phone/doubleTapZoom';
import { panMapByScreenDelta } from '../ui/phone/mapView';
import { clamp } from '../types';

/**
 * In-world 3D smartphone (in hand or on the handlebar mount): hover hand cursor, direct screen
 * UV touches (accept / reject a call, recenter GPS, switch apps, tap to zoom), direct press-and-drag
 * map panning on the 3D screen, mouse-wheel zoom, and double-tap-and-drag zoom.
 * A plain tap opens the zoomed phone view once the double-tap window has passed.
 */
export function installPhoneTouchInput(ctx: GameContext, flow: DeliveryFlow): void {
  const { renderer, camera, dispatch, scooterMesh, playerCtrl, audio, hud, modalUi, handheldPhone3D, camController } = ctx;
  const { tryAcceptIncomingOffer, handleRejectIncomingOffer, handleTogglePhoneZoom } = flow;
  // In-world 3D Smartphone Hover Hand & Direct UV Touch Raycaster (no zoom needed for 3D call accept/reject or map pan!)
  const raycaster = new THREE.Raycaster();
  const clickNdc = new THREE.Vector2();
  let downX = 0;
  let downY = 0;
  let lastClientX = 0;
  let lastClientY = 0;
  let lastUvX = 0;
  let lastUvY = 0;
  let hasLastUv = false;
  /** Approximate canvas px per viewport CSS px on the angled 3D screen (fallback if finger slides past bezel) */
  let pxPerClientPx = 1.8;
  const zoomGesture = new DoubleTapZoomGesture();
  /** Press that started on the phone screen (the gesture follows it) */
  let phonePress = false;
  /** True once a press-and-drag on the 3D map screen crossed the drag threshold */
  let panning3D = false;
  let pendingZoomOpen: number | null = null;
  const cancelPendingZoomOpen = () => {
    if (pendingZoomOpen !== null) window.clearTimeout(pendingZoomOpen);
    pendingZoomOpen = null;
  };
  /** The handlebar navigation map has its own zoom (heading-up), the handheld map the regular one */
  const isNavMap = () => hud.phoneMap.placement === 'mounted' && playerCtrl.state.mode === 'riding';
  const getZoom = () => (isNavMap() ? hud.phoneMap.view.navZoomLevel : hud.phoneMap.view.zoomLevel);
  const setZoom = (z: number) => {
    if (isNavMap()) hud.phoneMap.view.navZoomLevel = z;
    else hud.phoneMap.view.zoomLevel = z;
    hud.phoneMap.request3DRedraw();
  };

  const getVisible3DPhoneTargets = (): THREE.Object3D[] => {
    const targets: THREE.Object3D[] = [];
    if (
      modalUi.activeModal !== 'none' ||
      hud.phoneMap.placement === 'pocket' ||
      hud.phoneMap.isZoomed
    ) {
      return targets;
    }
    if (hud.phoneMap.placement === 'in_hand') targets.push(handheldPhone3D.hitMesh);
    if (hud.phoneMap.placement === 'mounted' && playerCtrl.state.mode === 'riding') {
      targets.push(scooterMesh.mountedPhoneHitMesh);
    }
    return targets;
  };

  const raycastPhone = (clientX: number, clientY: number, targets: THREE.Object3D[]) => {
    clickNdc.x = (clientX / window.innerWidth) * 2 - 1;
    clickNdc.y = -(clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(clickNdc, camera);
    return raycaster.intersectObjects(targets, false);
  };

  renderer.domElement.addEventListener('pointermove', (e) => {
    if (phonePress) {
      const z = zoomGesture.move(e.clientX, e.clientY);
      if (z !== null) {
        setZoom(z);
        hud.phoneMap.setExternal3DHandDragging(true, e.clientX, e.clientY);
        camController.yieldPointerToPhone();
        return;
      }

      // Direct press-and-drag map panning on the 3D handlebar / handheld phone!
      if (!zoomGesture.zooming && hud.phoneMap.canDrag3DMap(dispatch.activeOffer?.id ?? null)) {
        const movedFromDown = Math.hypot(e.clientX - downX, e.clientY - downY);
        if (panning3D || movedFromDown > 5) {
          if (!panning3D) {
            panning3D = true;
            cancelPendingZoomOpen();
            hud.phoneMap.view.isMapDragging = true;
            if (hud.phoneMap.view.followPlayer) {
              // Anchor camera to live player coordinates on the first frame we disengage followPlayer
              hud.phoneMap.view.camX = playerCtrl.state.x;
              hud.phoneMap.view.camZ = playerCtrl.state.z;
              hud.phoneMap.setMapFollowPlayer(false);
            }
          }

          const texW = hud.phoneMap.texCanvas.width;
          const texH = hud.phoneMap.texCanvas.height;
          const targets = getVisible3DPhoneTargets();
          const hits = targets.length > 0 ? raycastPhone(e.clientX, e.clientY, targets) : [];
          let dxPx = 0;
          let dyPx = 0;
          const clientDx = e.clientX - lastClientX;
          const clientDy = e.clientY - lastClientY;
          const uv = hits[0]?.uv;
          if (uv && hasLastUv) {
            dxPx = (uv.x - lastUvX) * texW;
            dyPx = -(uv.y - lastUvY) * texH;
            const cDist = Math.hypot(clientDx, clientDy);
            const uvDist = Math.hypot(dxPx, dyPx);
            if (cDist > 2 && uvDist > 0.5) {
              pxPerClientPx = clamp(uvDist / cDist, 0.8, 4.5);
            }
          } else {
            dxPx = clientDx * pxPerClientPx;
            dyPx = clientDy * pxPerClientPx;
          }
          if (uv) {
            lastUvX = uv.x;
            lastUvY = uv.y;
            hasLastUv = true;
          } else {
            hasLastUv = false;
          }
          lastClientX = e.clientX;
          lastClientY = e.clientY;

          if (Math.abs(dxPx) >= 0.2 || Math.abs(dyPx) >= 0.2) {
            panMapByScreenDelta(
              hud.phoneMap.view,
              dxPx,
              dyPx,
              texW,
              texH,
              isNavMap(),
              playerCtrl.state.heading,
            );
            hud.phoneMap.request3DRedraw();
          }
          hud.phoneMap.setExternal3DHandDragging(true, e.clientX, e.clientY);
          camController.yieldPointerToPhone();
          return;
        }
      }
    }

    const targets = getVisible3DPhoneTargets();
    if (targets.length === 0) {
      hud.phoneMap.setExternal3DHandHover(false, e.clientX, e.clientY);
      return;
    }
    const hits = raycastPhone(e.clientX, e.clientY, targets);
    hud.phoneMap.setExternal3DHandHover(hits.length > 0, e.clientX, e.clientY);
  });

  renderer.domElement.addEventListener('pointerleave', () => {
    if (!phonePress) {
      hud.phoneMap.setExternal3DHandHover(false, 0, 0);
    }
  });

  renderer.domElement.addEventListener('pointerdown', (e) => {
    downX = e.clientX;
    downY = e.clientY;
    lastClientX = e.clientX;
    lastClientY = e.clientY;
    panning3D = false;
    hasLastUv = false;
    if (e.button !== 0) return;
    const targets = getVisible3DPhoneTargets();
    if (targets.length === 0) return;
    const hits = raycastPhone(e.clientX, e.clientY, targets);
    if (hits.length > 0) {
      hud.phoneMap.triggerExternal3DHandTap(e.clientX, e.clientY);
      phonePress = true;
      if (hits[0].uv) {
        lastUvX = hits[0].uv.x;
        lastUvY = hits[0].uv.y;
        hasLastUv = true;
      }
      // This press belongs to the 3D phone (tap, drag-pan, or double-tap-zoom): never spin the 1st-person camera!
      camController.yieldPointerToPhone();
      if (zoomGesture.down(performance.now(), e.clientX, e.clientY, getZoom())) {
        // Second press of a double tap: it zooms; the first tap must not open the zoomed view
        cancelPendingZoomOpen();
      }
    }
  });

  const finish3DPhoneGesture = (e: PointerEvent) => {
    if (e.button !== 0 && e.type === 'pointerup') return;
    if (phonePress) {
      phonePress = false;
      hasLastUv = false;
      if (panning3D) {
        panning3D = false;
        hud.phoneMap.view.isMapDragging = false;
        hud.phoneMap.setExternal3DHandDragging(false, e.clientX, e.clientY);
        camController.yieldPointerToPhone();
        return;
      }
      const wasZooming = zoomGesture.zooming;
      const tapZoom = zoomGesture.up(performance.now(), e.clientX, e.clientY);
      if (wasZooming) {
        if (tapZoom !== null) setZoom(tapZoom);
        hud.phoneMap.setExternal3DHandDragging(false, e.clientX, e.clientY);
        camController.yieldPointerToPhone();
        return;
      }
    }
    if (e.type !== 'pointerup') return;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;

    const targets = getVisible3DPhoneTargets();
    if (targets.length === 0) return;

    const hits = raycastPhone(e.clientX, e.clientY, targets);
    if (hits.length > 0) {
      audio.ensureStarted();
      const uv = hits[0].uv;
      if (uv) {
        const action = hud.phoneMap.handle3DScreenTouch(uv.x, uv.y, dispatch.activeOffer?.id ?? null);
        if (action === 'accept_offer') {
          tryAcceptIncomingOffer(true);
          return;
        }
        if (action === 'reject_offer') {
          handleRejectIncomingOffer();
          return;
        }
        if (action === 'expand_offer') return; // banner opened the full call card
        if (action === 'switch_app') return; // dock tap switched apps
        if (action === 'recenter') return; // 🎯 내 위치 recentered the 3D map
      }
      hud.phoneMap.setExternal3DHandHover(false, e.clientX, e.clientY);
      // Open the zoomed view unless this tap turns out to be the first half of a double tap
      cancelPendingZoomOpen();
      pendingZoomOpen = window.setTimeout(() => {
        pendingZoomOpen = null;
        handleTogglePhoneZoom();
      }, DOUBLE_TAP_MS);
    }
  };

  renderer.domElement.addEventListener('pointerup', finish3DPhoneGesture);
  renderer.domElement.addEventListener('pointercancel', finish3DPhoneGesture);

  // Smooth mouse-wheel zoom right on the 3D handlebar / handheld phone screen!
  renderer.domElement.addEventListener(
    'wheel',
    (e) => {
      const targets = getVisible3DPhoneTargets();
      if (targets.length === 0 || !hud.phoneMap.canDrag3DMap(dispatch.activeOffer?.id ?? null)) return;
      if (raycastPhone(e.clientX, e.clientY, targets).length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
      setZoom(clamp(getZoom() * factor, MIN_MAP_ZOOM, MAX_MAP_ZOOM));
    },
    { passive: false },
  );
}

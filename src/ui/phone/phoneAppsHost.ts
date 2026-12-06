/** Phone app switching (delivery / weather / messenger / bank), top nav highlight & notification drawer DOM sync */
import type { PhoneMap } from '../PhoneMap';
import { PHONE_APP_STORAGE_KEY } from '../PhoneMap';
import type { PhoneTopNav } from './types';
import { PHONE_APPS, PhoneApp, weatherAppHtml } from './weatherApp';
import { messengerHtml } from './messengerApp';
import { appOfNotification, notificationsHtml } from './notifications';

export function setTopNav(host: PhoneMap, next: PhoneTopNav): void {
  host.topNav = next;
  if (next === 'calls') {
    if (host.activeTab !== 'calls' && host.activeTab !== 'accepted') host.activeTab = 'calls';
  } else if (next === 'nav') {
    if (host.activeTab !== 'route' && host.activeTab !== 'checklist') host.activeTab = 'route';
  } else {
    if (host.activeTab !== 'finance' && host.activeTab !== 'reviews' && host.activeTab !== 'career') host.activeTab = 'finance';
  }
  syncTopNavHighlight(host);
  host.lastSheetFingerprint = '';
}

export function syncTopNavHighlight(host: PhoneMap): void {
  const btns = host.topNavEl.querySelectorAll('button[data-topnav]');
  btns.forEach((b) => {
    const el = b as HTMLButtonElement;
    el.classList.toggle('active', el.dataset.topnav === host.topNav);
  });
  host.bottomSheetEl.classList.toggle('earnings-expanded', host.topNav === 'earnings');
}

/** A tapped notification: its app opens (weather / messenger / bank) and the list closes */
export function openNotification(host: PhoneMap, id: number): void {
  const n = host.notifications.get(id);
  if (!n) return;
  const app = appOfNotification(n.app);
  toggleNotifications(host, false);
  if (app) setApp(host, app);
}

/** Pulls the notification list down (or up); opening it reads everything */
export function toggleNotifications(host: PhoneMap, open = !host.notifOpen): void {
  host.notifOpen = open;
  host.notifDrawerEl.classList.toggle('hidden', !open);
  if (open) host.notifications.markAllRead();
  host.notifKey = '';
  host.last3DRenderTime = -1;
  syncNotifications(host);
}

/** Drawer contents and the status bar bell */
export function syncNotifications(host: PhoneMap): void {
  const c = host.notifications;
  const key = `${c.version}|${host.notifOpen}`;
  if (key === host.notifKey) return;
  host.notifKey = key;
  host.notifBadgeEl.textContent = c.unread > 0 ? `🔔${Math.min(99, c.unread)}` : '';
  host.notifBadgeEl.classList.toggle('hidden', c.unread === 0);
  if (host.notifOpen) host.notifDrawerEl.innerHTML = notificationsHtml(c);
}

/** [Y]: the next app on the dock */
export function cycleApp(host: PhoneMap): PhoneApp {
  const i = PHONE_APPS.findIndex((a) => a.id === host.app);
  setApp(host, PHONE_APPS[(i + 1) % PHONE_APPS.length].id);
  return host.app;
}

/** Switches the open app (zoomed phone dock; the 3D phone shows the same app); remembered across reloads */
export function setApp(host: PhoneMap, app: PhoneApp): void {
  if (app === host.app) return;
  host.app = app;
  try {
    window.localStorage.setItem(PHONE_APP_STORAGE_KEY, app);
  } catch {
    // not remembered
  }
  host.phoneScreenEl.classList.toggle('app-weather', app === 'weather');
  host.phoneScreenEl.classList.toggle('app-messenger', app === 'messenger');
  host.phoneScreenEl.classList.toggle('app-bank', app === 'bank');
  // the bank shows the earnings sheet (정산 · 리뷰 · 커리어); the delivery app keeps calls and navigation
  if (app === 'bank') setTopNav(host, 'earnings');
  else if (host.topNav === 'earnings') setTopNav(host, 'calls');
  host.weatherAppEl.classList.toggle('hidden', app !== 'weather');
  host.messengerAppEl.classList.toggle('hidden', app !== 'messenger');
  host.messengerHtmlKey = '';
  for (const b of host.appDockEl.querySelectorAll<HTMLButtonElement>('.dock-app')) {
    b.classList.toggle('active', b.dataset.app === app);
  }
  host.weatherHtmlKey = '';
  host.last3DRenderTime = -1;
  host.lastSheetFingerprint = '';
  host.callbacks.onAppSwitched?.(app);
}

/** Reopens the app the rider had open last time (if stored) */
export function restoreSavedApp(host: PhoneMap): void {
  try {
    const saved = window.localStorage.getItem(PHONE_APP_STORAGE_KEY);
    if (saved && PHONE_APPS.some((a) => a.id === saved)) setApp(host, saved as PhoneApp);
  } catch {
    // storage unavailable
  }
}

/** Redraws the messenger when its chats changed (the open chat is read while shown) */
export function syncMessengerApp(host: PhoneMap): void {
  const m = host.messenger;
  if (!m) return;
  if (host.openThreadId) m.markRead(host.openThreadId);
  const key = `${m.version}|${host.openThreadId}`;
  if (key === host.messengerHtmlKey) return;
  host.messengerHtmlKey = key;
  host.messengerAppEl.innerHTML = messengerHtml(m, host.openThreadId);
  const log = host.messengerAppEl.querySelector('.msg-log');
  if (log) host.messengerAppEl.scrollTop = host.messengerAppEl.scrollHeight;
}

/** Unread count badge on the dock's messenger button */
export function syncDockBadge(host: PhoneMap): void {
  const n = host.messenger?.unread ?? 0;
  if (n === host.dockBadgeCount) return;
  host.dockBadgeCount = n;
  host.dockMsgBadgeEl.textContent = String(Math.min(99, n));
  host.dockMsgBadgeEl.classList.toggle('hidden', n === 0);
}

/** Redraws the weather app screen when its report changed */
export function syncWeatherApp(host: PhoneMap): void {
  const r = host.weatherReport;
  if (!r) return;
  const key = JSON.stringify(r);
  if (key === host.weatherHtmlKey) return;
  host.weatherHtmlKey = key;
  host.weatherAppEl.className = `phone-weather-app wx-${r.mode}`;
  host.weatherAppEl.innerHTML = weatherAppHtml(r);
}

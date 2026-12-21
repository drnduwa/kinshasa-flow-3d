/**
 * True when the app runs inside the KinshasaFlow iPhone/iPad app (the App Store wrapper that shows this site),
 * rather than in a browser. Apple's rules apply there: sign-in stays inside the app (no Google pop-up, which opens
 * Safari) and tokens are not sold in the app (digital items sold in an iOS app must go through Apple's in-app purchase).
 * `?ios-app=1` (kept for the visit) shows the iOS version in a browser, for testing.
 */
export function inIosApp(): boolean {
  try {
    if (new URLSearchParams(location.search).get('ios-app') === '1') sessionStorage.setItem('kf-ios-app', '1');
    if (sessionStorage.getItem('kf-ios-app') === '1') return true;
  } catch { /* storage blocked */ }
  const w = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string } };
  if (w.Capacitor?.isNativePlatform?.() || w.Capacitor?.getPlatform?.() === 'ios') return true;
  const ua = navigator.userAgent;
  const apple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  // An app's built-in web view (WKWebView) leaves "Safari/" out of its user agent; Safari and Chrome on iOS keep it.
  return apple && /AppleWebKit/.test(ua) && !/Safari\//.test(ua);
}

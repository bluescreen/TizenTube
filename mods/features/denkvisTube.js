// Denkvis Tube: a home screen built from your own channel list instead of YouTube's recommendations.
// The screen itself lives on the Denkvis TV bridge in the LAN and is loaded through this module's
// service on localhost, because the https YouTube page may fetch http from 127.0.0.1 but not from a
// LAN address. Without a reachable bridge nothing is shown and YouTube behaves as before.
const BRIDGE_KEY = 'denkvisBridge';
const DEFAULT_BRIDGE = '192.168.0.49:4950';
const SERVICE = 'http://127.0.0.1:8085/denkvis/';

function bridge() {
  try {
    return localStorage.getItem(BRIDGE_KEY) || DEFAULT_BRIDGE;
  } catch (e) {
    return DEFAULT_BRIDGE;
  }
}

function inject() {
  window.DENKVIS_TUBE_BASE = SERVICE + bridge() + '/';
  const script = document.createElement('script');
  script.src = window.DENKVIS_TUBE_BASE + 'tube.js';
  script.onerror = () => console.warn('Denkvis Tube: bridge not reachable at ' + bridge());
  document.head.appendChild(script);
}

if (document.head) inject();
else document.addEventListener('DOMContentLoaded', inject);

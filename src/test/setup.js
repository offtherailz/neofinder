/**
 * Browser pieces jsdom does not have, so the whole app can be mounted in tests.
 */
import '@testing-library/jest-dom/vitest';
import { vi, afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

// Fixed size for every observed element: the data grid renders its rows.
class FakeResizeObserver {
  constructor(cb) { this.cb = cb; }
  observe(target) {
    const size = { inlineSize: 1200, blockSize: 700 };
    this.cb([{ target, contentRect: { width: 1200, height: 700 }, contentBoxSize: [size], borderBoxSize: [size] }], this);
  }
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = FakeResizeObserver;

window.matchMedia = window.matchMedia || ((query) => ({
  matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
}));
Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || function scrollIntoView() {};
Element.prototype.setPointerCapture = function setPointerCapture() {};
Element.prototype.releasePointerCapture = function releasePointerCapture() {};
Element.prototype.hasPointerCapture = function hasPointerCapture() { return false; };
// Behave like a browser where the person blocked dialogs: the app must not rely on them.
window.confirm = vi.fn(() => false);

// Aladin Lite is loaded from a CDN in the real page: a do-nothing stand-in.
const layer = () => ({ addSources() {}, add() {}, remove() {}, hide() {}, show() {} });
window.A = {
  init: Promise.resolve(),
  aladin: () => ({
    addCatalog() {}, addOverlay() {}, removeLayers() {}, setFov() {}, gotoRaDec() {},
    on() {}, off() {}, getRaDec: () => [0, 0], getFov: () => [60, 30], world2pix: () => [0, 0],
    setImageSurvey() {}, setBaseImageLayer() {},
  }),
  catalog: layer,
  graphicOverlay: layer,
  source: (ra, dec, data) => ({ ra, dec, data }),
  polyline: () => ({}),
  circle: () => ({}),
};

(function () {
  'use strict';

  // Das sichtbare Rechteck ist bei überlagernder Tastatur kleiner als der Layout-Viewport.
  // Bei adjustResize ist es bereits verkleinert und wird hier nur einmal übernommen.
  const wurzel = document.documentElement;
  function messen() {
    const viewport = window.visualViewport;
    const hoehe = viewport ? viewport.height : window.innerHeight;
    const breite = viewport ? viewport.width : window.innerWidth;
    const oben = viewport ? viewport.offsetTop : 0;
    const links = viewport ? viewport.offsetLeft : 0;
    wurzel.style.setProperty('--dialog-hoehe', `${hoehe}px`);
    wurzel.style.setProperty('--dialog-breite', `${breite}px`);
    wurzel.style.setProperty('--dialog-oben', `${oben}px`);
    wurzel.style.setProperty('--dialog-unten', `${Math.max(0, window.innerHeight - hoehe - oben)}px`);
    wurzel.style.setProperty('--dialog-links', `${links}px`);
    wurzel.style.setProperty('--dialog-rechts', `${Math.max(0, window.innerWidth - breite - links)}px`);
  }

  messen();
  window.addEventListener('resize', messen);
  window.visualViewport?.addEventListener('resize', messen);
  window.visualViewport?.addEventListener('scroll', messen);
})();

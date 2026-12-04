(function () {
  'use strict';
  var capacitor = window.Capacitor;
  if (!capacitor || typeof capacitor.isNativePlatform !== 'function' || !capacitor.isNativePlatform()) return;

  if (typeof Map.groupBy !== 'function') {
    Map.groupBy = function (items, keyOf) {
      var map = new Map();
      for (var item of items) {
        var key = keyOf(item);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(item);
      }
      return map;
    };
  }

  var android = { isActive: true };
  android.ready = import('/android/bridge.js').then(function (modul) {
    android.media = modul.media;
    android.health = modul.health;
    android.ollama = modul.ollama;
  }).catch(function (error) {
    console.error('Kostbar Android-Plugins:', error);
  });
  window.__kostbarAndroid = android;
})();

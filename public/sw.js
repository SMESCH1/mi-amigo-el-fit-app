// Service worker de los avisos (plan 6, ADR-0007). Maneja solo push y notificationclick: sin fetch ni cache, así la
// app se comporta igual que sin service worker. Lo prueba src/ui/sw.test.ts.
"use strict";

var DEFAULT_TITLE = "Fit";

// La ruta de la app de una URL, o "/" si es de otro origen o no se puede leer: un aviso nunca abre otro sitio.
function appPath(url) {
  try {
    var parsed = new URL(typeof url === "string" ? url : "/", self.location.origin);
    return parsed.origin === self.location.origin ? parsed.pathname + parsed.search : "/";
  } catch {
    return "/";
  }
}

self.addEventListener("push", function (event) {
  var data = {};
  try {
    data = (event.data && event.data.json()) || {};
  } catch {
    data = {};
  }
  var title = typeof data.title === "string" && data.title ? data.title.slice(0, 80) : DEFAULT_TITLE;
  var options = { body: typeof data.body === "string" ? data.body.slice(0, 200) : "", data: { url: appPath(data.url) } };
  if (typeof data.tag === "string" && data.tag) options.tag = data.tag.slice(0, 40);
  // iOS pide mostrar un aviso por cada push: si no, puede dar de baja la suscripción.
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var target = new URL(appPath(event.notification.data && event.notification.data.url), self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (windows) {
      var open = windows.filter(function (client) {
        return "focus" in client;
      });
      if (open.length > 0) {
        // Con la app abierta se usa esa ventana: la que ya está en la ruta del aviso o, si no, la primera, que va a esa
        // ruta. Una sin service worker (la que lo registró) no puede navegar: queda enfocada donde estaba.
        var client =
          open.find(function (candidate) {
            return candidate.url === target;
          }) || open[0];
        return client.focus().then(function (focused) {
          var current = focused || client;
          if (current.url === target || !("navigate" in current)) return current;
          return current.navigate(target).catch(function () {
            return current;
          });
        });
      }
      // A verificar en el iPhone: que abra la ruta dentro de la app instalada y no en Safari (plan 6, decisión 12).
      return self.clients.openWindow(target);
    }),
  );
});

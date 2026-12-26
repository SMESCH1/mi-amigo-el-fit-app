// Aplica el tema elegido en Ajustes antes del primer pintado. El root layout lo carga sincrónico en el
// <head>; es un archivo y no un script inline para no depender de 'unsafe-inline' ni de
// dangerouslySetInnerHTML. Tiene que coincidir con src/ui/tema.ts (lo controla tema.test.ts).
(function () {
  var COLORES = { claro: "#F2EFE8", oscuro: "#0F1013" };
  var root = document.documentElement;

  try {
    var guardado = localStorage.getItem("fit-tema");
    if (guardado === "claro" || guardado === "oscuro") root.setAttribute("data-tema", guardado);
  } catch {
    // Sin localStorage, Automático.
  }

  // Los meta theme-color de viewport.themeColor van por media (Automático). Con el tema forzado vale el
  // del fondo del tema ("all") y el otro se apaga ("not all"); el media original queda en data-media.
  // Se cambia el media y nunca el content: React reconoce los <meta> del <head> por su content.
  // Los meta todavía no existen cuando corre este script, y Next los vuelve a crear en cada navegación
  // del cliente: por eso se corrigen al terminar de parsear y cada vez que cambia el <head>.
  function corregirMetas() {
    var tema = root.getAttribute("data-tema");
    if (tema !== "claro" && tema !== "oscuro") return;
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) {
      var meta = metas[i];
      if (meta.getAttribute("data-media") === null) meta.setAttribute("data-media", meta.getAttribute("media") || "");
      var media = (meta.getAttribute("content") || "").toUpperCase() === COLORES[tema] ? "all" : "not all";
      if (meta.getAttribute("media") !== media) meta.setAttribute("media", media);
    }
  }

  function vigilar() {
    corregirMetas();
    // Solo childList: el cambio de media no vuelve a disparar el observer.
    new MutationObserver(corregirMetas).observe(document.head, { childList: true, subtree: true });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", vigilar);
  else vigilar();
})();

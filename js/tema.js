/* Aplica tema/densidad/menú antes del primer render (evita parpadeo) */
(function () {
  try {
    var p = JSON.parse(localStorage.getItem('viaticos.prefs.v3') || '{}');
    var t = p.theme || localStorage.getItem('tema') || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    var d = document.documentElement;
    d.dataset.theme = t;
    d.dataset.density = p.density || 'comfortable';
    d.dataset.sidebar = p.sidebarCollapsed ? 'collapsed' : 'expanded';
  } catch (e) { /* sin acceso a localStorage */ }
})();

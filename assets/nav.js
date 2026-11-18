/* GPU Explorer — shared top navigation (injected into every page) */
(function () {
  var PAGES = [
    ["index.html", "Overview"],
    ["hardware.html", "Hardware"],
    ["software.html", "Software"],
    ["execution.html", "Execution"],
    ["memory.html", "Memory"],
    ["matmul.html", "MatMul"],
    ["glossary.html", "Glossary"]
  ];
  var here = (location.pathname.split("/").pop() || "index.html");
  var nav = document.createElement("nav");
  nav.className = "topnav";
  nav.innerHTML =
    '<div class="topnav-inner">' +
    '<a class="brand" href="index.html">' +
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
    '<rect x="2" y="2" width="20" height="20" rx="3" stroke="#76b900" stroke-width="1.6"/>' +
    '<rect x="6" y="6" width="5" height="5" rx="1" fill="#35d0ff"/>' +
    '<rect x="13" y="6" width="5" height="5" rx="1" fill="#76b900"/>' +
    '<rect x="6" y="13" width="5" height="5" rx="1" fill="#76b900"/>' +
    '<rect x="13" y="13" width="5" height="5" rx="1" fill="#ff4d9e"/>' +
    '</svg>' +
    'GPU<em>Explorer</em></a>' +
    '<div class="navlinks">' +
    PAGES.map(function (p) {
      return '<a class="navlink' + (p[0] === here ? ' active' : '') + '" href="' + p[0] + '">' + p[1] + '</a>';
    }).join("") +
    '</div></div>';
  document.body.prepend(nav);
})();

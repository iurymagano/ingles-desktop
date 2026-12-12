// Janela parada no canto: mostra a vista da seção que está no meio da tela.
(function () {
  'use strict';
  var vistas = document.querySelectorAll('.janela img');
  var passos = document.querySelectorAll('[data-passo]');
  if (!vistas.length || !passos.length || !('IntersectionObserver' in window)) return;

  function mostrar(n) {
    vistas.forEach(function (img) {
      img.classList.toggle('ativa', img.getAttribute('data-vista') === String(n));
    });
  }
  var obs = new IntersectionObserver(function (itens) {
    itens.forEach(function (item) {
      if (item.isIntersecting) mostrar(item.target.getAttribute('data-passo'));
    });
  }, { rootMargin: '-45% 0px -45% 0px' });
  passos.forEach(function (p) { obs.observe(p); });
})();

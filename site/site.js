// Dois comportamentos pequenos: trocar a imagem da janela conforme a seção na tela
// e a lista de espera (envio DESLIGADO: só mostra uma mensagem local).
(function () {
  'use strict';

  // Janela parada no canto: mostra a vista da seção que está no meio da tela.
  var vistas = document.querySelectorAll('.janela img');
  var passos = document.querySelectorAll('[data-passo]');
  if (vistas.length && passos.length && 'IntersectionObserver' in window) {
    var mostrar = function (n) {
      vistas.forEach(function (img) {
        img.classList.toggle('ativa', img.getAttribute('data-vista') === String(n));
      });
    };
    var obs = new IntersectionObserver(function (itens) {
      itens.forEach(function (item) {
        if (item.isIntersecting) mostrar(item.target.getAttribute('data-passo'));
      });
    }, { rootMargin: '-45% 0px -45% 0px' });
    passos.forEach(function (p) { obs.observe(p); });
  }

  // Lista de espera. TODO: ligar ao serviço da lista de espera (hoje nada é enviado nem guardado).
  document.querySelectorAll('form.espera').forEach(function (form) {
    var campo = form.querySelector('input[type="email"]');
    var msg = form.querySelector('.espera__msg');

    function aviso(texto, tipo) {
      msg.textContent = texto;
      if (tipo) msg.setAttribute('data-tipo', tipo); else msg.removeAttribute('data-tipo');
    }

    campo.addEventListener('input', function () {
      campo.removeAttribute('aria-invalid');
      campo.removeAttribute('aria-describedby');
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!msg.id) msg.id = campo.id + '-msg';
      if (!campo.value.trim() || !campo.checkValidity()) {
        campo.setAttribute('aria-invalid', 'true');
        campo.setAttribute('aria-describedby', msg.id);
        aviso('Digite um e-mail completo, como voce@exemplo.com.br.', 'erro');
        campo.focus();
        return;
      }
      campo.removeAttribute('aria-invalid');
      aviso('Em breve: a lista de espera ainda não abriu e seu e-mail não foi enviado nem guardado. Volte nos próximos dias.');
    });
  });
})();

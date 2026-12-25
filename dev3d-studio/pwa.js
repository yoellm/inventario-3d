(function () {
  const supported = location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let deferredPrompt = null;
  let installButton = null;
  let acceptedUpdate = false;

  function notify(message, actionLabel = '', action = null) {
    document.querySelector('.pwa-notice')?.remove();
    const notice = document.createElement('div');
    notice.className = 'pwa-notice';
    notice.textContent = message;
    if (actionLabel && action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = actionLabel;
      button.addEventListener('click', action, { once: true });
      notice.appendChild(button);
    }
    document.body.appendChild(notice);
    if (!actionLabel) setTimeout(() => notice.remove(), 4000);
  }

  function iosInstructions() {
    alert('Para instalar DEV3D Studio en iPhone: abre el menú Compartir de Safari y pulsa “Añadir a pantalla de inicio”.');
  }

  function showInstallButton() {
    if (standalone || installButton || (!deferredPrompt && !ios)) return;
    installButton = document.createElement('button');
    installButton.type = 'button';
    installButton.className = 'install-button';
    installButton.textContent = 'Instalar DEV3D Studio';
    installButton.addEventListener('click', async () => {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
        deferredPrompt = null;
        installButton.remove();
        installButton = null;
      } else {
        iosInstructions();
      }
    });
    document.body.appendChild(installButton);
  }

  const style = document.createElement('style');
  style.textContent = '.install-button{position:fixed;z-index:80;right:16px;bottom:max(16px,env(safe-area-inset-bottom));min-height:45px;padding:0 17px;color:#fff;border:0;border-radius:999px;background:#0f766e;box-shadow:0 10px 30px #1018283d;font:700 12px system-ui,sans-serif}.pwa-notice{position:fixed;z-index:90;left:16px;bottom:max(16px,env(safe-area-inset-bottom));display:flex;max-width:calc(100% - 32px);padding:12px 14px;align-items:center;gap:12px;color:#fff;border-radius:12px;background:#101828;box-shadow:0 10px 30px #1018283d;font:600 12px system-ui,sans-serif}.pwa-notice button{min-height:34px;padding:0 11px;color:#101828;border:0;border-radius:999px;background:#fff;font-weight:700}@media(max-width:600px){.pwa-notice{bottom:max(70px,calc(env(safe-area-inset-bottom) + 70px))}}';
  document.head.appendChild(style);

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredPrompt = event;
    showInstallButton();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installButton?.remove();
    installButton = null;
    notify('DEV3D Studio se ha instalado.');
  });
  if (ios && !standalone) showInstallButton();

  if (!supported || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
      const offerUpdate = () => {
        if (!registration.waiting) return;
        notify('Hay una nueva versión de DEV3D Studio.', 'Actualizar', () => {
          acceptedUpdate = true;
          registration.waiting.postMessage({ type: 'SKIP_WAITING' });
        });
      };
      offerUpdate();
      registration.addEventListener('updatefound', () => {
        registration.installing?.addEventListener('statechange', event => {
          if (event.target.state === 'installed' && navigator.serviceWorker.controller) offerUpdate();
        });
      });
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (acceptedUpdate) location.reload();
      });
      registration.update().catch(() => {});
    } catch (error) {
      console.error('No se pudo registrar la PWA de DEV3D Studio:', error);
    }
  });
})();

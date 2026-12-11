const install = document.getElementById('install-app');
let prompt;

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  prompt = event;
  install.hidden = false;
});

install.addEventListener('click', async () => {
  const current = prompt;
  if (!current) return;
  prompt = null;
  install.hidden = true;
  await current.prompt().catch(() => {});
});

window.addEventListener('appinstalled', () => {
  prompt = null;
  install.hidden = true;
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch((error) => {
    console.warn('アプリの起動情報を登録できませんでした', error);
  });
}

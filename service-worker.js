self.addEventListener("push", (event) => {
  let dados = {};
  try { dados = event.data ? event.data.json() : {}; } catch { dados = { body: event.data?.text() || "Há um novo agendamento." }; }
  event.waitUntil(self.registration.showNotification(dados.title || "Novo agendamento", {
    body: dados.body || "Um cliente marcou um horário.",
    icon: "./img/favicon.svg",
    badge: "./img/favicon.svg",
    data: { url: dados.url || "./admin.html" }
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const destino = new URL(event.notification.data?.url || "./admin.html", self.registration.scope).href;
  event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (janelas) => {
    for (const janela of janelas) {
      if ("navigate" in janela) await janela.navigate(destino);
      if ("focus" in janela) return janela.focus();
    }
    return clients.openWindow(destino);
  }));
});

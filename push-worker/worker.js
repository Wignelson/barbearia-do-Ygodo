import { buildPushPayload } from "@block65/webcrypto-web-push";

const PUBLIC_KEY_NAME = "vapid-keys";
const SUBSCRIPTION_NAME = "barber-subscription";
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function getVapidKeys(kv) {
  const saved = await kv.get(PUBLIC_KEY_NAME, { type: "json" });
  if (saved?.publicKey && saved?.privateKey) return saved;

  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  );
  const [publicBytes, privateJwk] = await Promise.all([
    crypto.subtle.exportKey("raw", pair.publicKey),
    crypto.subtle.exportKey("jwk", pair.privateKey)
  ]);
  const keys = { publicKey: base64Url(new Uint8Array(publicBytes)), privateKey: privateJwk.d };
  await kv.put(PUBLIC_KEY_NAME, JSON.stringify(keys));
  return keys;
}

function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Vary": "Origin"
    }
  });
}

function getFirebaseToken(request) {
  return request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") || "";
}

async function getFirebaseUser(request, env) {
  const token = getFirebaseToken(request);
  if (!token) return null;
  const response = await fetch(
    "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(env.FIREBASE_API_KEY),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: token })
    }
  );
  if (!response.ok) return null;
  const result = await response.json();
  return result.users?.[0] || null;
}

async function sendToBarber(env, message) {
  const subscription = await env.PUSH_KV.get(SUBSCRIPTION_NAME, { type: "json" });
  if (!subscription?.endpoint) return { ok: false, status: 409 };
  const keys = await getVapidKeys(env.PUSH_KV);
  const payload = await buildPushPayload(
    { data: JSON.stringify(message), options: { ttl: 3600 } },
    subscription,
    {
      subject: "mailto:" + env.BARBER_EMAIL,
      publicKey: keys.publicKey,
      privateKey: keys.privateKey
    }
  );
  const response = await fetch(subscription.endpoint, payload);
  if (response.status === 404 || response.status === 410) {
    await env.PUSH_KV.delete(SUBSCRIPTION_NAME);
    return { ok: false, status: 410 };
  }
  return { ok: response.ok, status: response.status };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (origin !== env.ALLOWED_ORIGIN) return new Response("Origin not allowed", { status: 403 });
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Authorization, Content-Type",
          "Access-Control-Max-Age": "86400",
          "Vary": "Origin"
        }
      });
    }

    const path = new URL(request.url).pathname;
    try {
      if (request.method === "GET" && path === "/api/vapid-public-key") {
        const keys = await getVapidKeys(env.PUSH_KV);
        return json({ publicKey: keys.publicKey }, 200, origin);
      }

      if (request.method === "POST" && path === "/api/subscribe") {
        const user = await getFirebaseUser(request, env);
        if (user?.email?.toLowerCase() !== env.BARBER_EMAIL.toLowerCase()) {
          return json({ error: "barber-login-required" }, 401, origin);
        }
        const body = await request.json();
        const subscription = body.subscription;
        if (!subscription?.endpoint?.startsWith("https://") || !subscription.keys?.p256dh || !subscription.keys?.auth) {
          return json({ error: "invalid-subscription" }, 400, origin);
        }
        await env.PUSH_KV.put(SUBSCRIPTION_NAME, JSON.stringify(subscription));
        const test = await sendToBarber(env, {
          title: "Avisos da Barbearia",
          body: "Este celular já pode receber novos pedidos.",
          url: "https://barbeariadoygodo.com.br/admin.html"
        });
        return json({ subscribed: true, testSent: test.ok }, 200, origin);
      }

      if (request.method === "POST" && path === "/api/notify") {
        const user = await getFirebaseUser(request, env);
        if (!user?.localId) return json({ error: "invalid-login" }, 401, origin);
        const body = await request.json();
        const date = body.date || "";
        const time = body.time || "";
        if (!DATE_PATTERN.test(date) || !TIME_PATTERN.test(time)) {
          return json({ error: "invalid-booking-time" }, 400, origin);
        }
        const idToken = getFirebaseToken(request);
        const proofResponse = await fetch(
          env.FIREBASE_DATABASE_URL + "/pushProofs/" + date + "/" + time + ".json?auth=" + encodeURIComponent(idToken)
        );
        if (!proofResponse.ok) return json({ error: "booking-check-failed" }, 502, origin);
        const proof = await proofResponse.json();
        if (!proof || proof.uid !== user.localId || !Number.isFinite(proof.criadoEm)) {
          return json({ error: "booking-not-verified" }, 403, origin);
        }

        const sentKey = "sent:" + date + ":" + time + ":" + proof.criadoEm;
        if (await env.PUSH_KV.get(sentKey)) return json({ sent: true, duplicate: true }, 200, origin);
        const [year, month, day] = date.split("-");
        const delivery = await sendToBarber(env, {
          title: "Horário agendado",
          body: "Um cliente agendou para " + day + "/" + month + " às " + time + ". Toque para abrir o painel.",
          url: "https://barbeariadoygodo.com.br/admin.html"
        });
        if (!delivery.ok) return json({ error: "push-delivery-failed" }, delivery.status, origin);
        await env.PUSH_KV.put(sentKey, "1", { expirationTtl: 60 * 60 * 24 * 90 });
        return json({ sent: true }, 200, origin);
      }

      return json({ error: "not-found" }, 404, origin);
    } catch (error) {
      console.error("Push Worker error:", error);
      return json({ error: "push-service-error" }, 500, origin);
    }
  }
};

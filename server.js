// npm install   then   npm start
const http = require("http");
const fs = require("fs");
const path = require("path");
const WebSocket = require("ws");

const PORT = process.env.PORT || 3000;
const PAGE = path.join(__dirname, "index.html");

// Serves the chat page over HTTP, and the chat itself over WebSocket on the same port
const server = http.createServer((req, res) => {
  const route = req.url.split("?")[0];
  if (route === "/" || route === "/index.html") {
    fs.readFile(PAGE, (err, html) => {
      if (err) { res.writeHead(500); return res.end("Could not load the chat page."); }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
    });
  } else if (route === "/health") {
    res.writeHead(200); res.end("ok");
  } else {
    res.writeHead(404); res.end("Not found");
  }
});

// 16 MB covers an 8 MB file after it is encoded as text
const wss = new WebSocket.Server({ server, maxPayload: 16 * 1024 * 1024 });

const rooms = new Map(); // room code -> array of up to 2 sockets

wss.on("connection", (ws, req) => {
  const params = new URL(req.url, "http://localhost").searchParams;
  const room = (params.get("room") || "lobby").replace(/[^\w-]/g, "").slice(0, 40) || "lobby";

  const clients = rooms.get(room) || [];
  if (clients.length >= 2) {
    ws.send("❌ Chat is full (only 2 users allowed).");
    ws.close();
    return;
  }

  clients.push(ws);
  rooms.set(room, clients);
  ws.isAlive = true;
  ws.on("pong", () => { ws.isAlive = true; });
  console.log(`✅ [${room}] connected. In room: ${clients.length}`);

  ws.send("👋 Welcome! Waiting for another user...");

  if (clients.length === 2) {
    clients.forEach((c) => c.send("✅ You are now connected to another user."));
  }

  ws.on("message", (message) => {
    // Relay to the other user in the same room (chat text, files, and call signals)
    const text = message.toString();
    (rooms.get(room) || []).forEach((client) => {
      if (client !== ws && client.readyState === WebSocket.OPEN) client.send(text);
    });
  });

  ws.on("close", () => {
    const left = (rooms.get(room) || []).filter((c) => c !== ws);
    if (left.length) {
      rooms.set(room, left);
      left.forEach((c) => c.send("⚠️ The other user disconnected."));
    } else {
      rooms.delete(room);
    }
    console.log(`❌ [${room}] disconnected. In room: ${left.length}`);
  });
});

// Hosting platforms drop idle connections, so ping every 30 seconds and clear out dead ones
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);

server.listen(PORT, () => console.log(`🔵 Chat running on port ${PORT}`));

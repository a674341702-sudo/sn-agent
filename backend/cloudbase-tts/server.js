const http = require("node:http");
const { main } = require("./index");

const server = http.createServer(async (request, response) => {
  const chunks = [];
  let size = 0;
  let tooLarge = false;
  request.on("data", chunk => {
    size += chunk.length;
    if (size > 1024 * 1024) { tooLarge = true; chunks.length = 0; return; }
    if (!tooLarge) chunks.push(chunk);
  });
  request.on("end", async () => {
    if (response.writableEnded) return;
    if (tooLarge) {
      response.writeHead(413, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: "request_too_large" }));
      return;
    }
    try {
      const event = {
        httpMethod: request.method,
        headers: request.headers,
        body: Buffer.concat(chunks).toString("utf8")
      };
      const result = await main(event);
      response.writeHead(result.statusCode || 200, result.headers || {});
      response.end(result.body || "");
    } catch (_) {
      if (!response.headersSent) response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: "internal_server_error" }));
    }
  });
});
server.listen(9000, "0.0.0.0");

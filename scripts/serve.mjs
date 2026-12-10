import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

const output = new URL("../dist/", import.meta.url);
const port = Number(process.env.PORT ?? 4173);
const hostname = "127.0.0.1";

const server = createServer(async (request, response) => {
  const path = (request.url ?? "").split("?", 1)[0];
  const supported = path === "/" || path === "/index.html" || path === "/styles.css" ||
    path === "/editor.html" || path === "/editor.css" ||
    path === "/assets/lab-floor.png" || /^\/js\/(?:rooms\/)?[a-zA-Z0-9-]+\.js$/.test(path);
  if (!supported) {
    response.writeHead(404).end();
    return;
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  const name = path === "/" ? "index.html" : path.slice(1);
  const contentType = name.endsWith(".png") ? "image/png" :
    name.endsWith(".js") ? "text/javascript; charset=utf-8" :
      name.endsWith(".css") ? "text/css; charset=utf-8" : "text/html; charset=utf-8";
  try {
    const content = await readFile(new URL(name, output));
    response.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-store",
    }).end(request.method === "HEAD" ? undefined : content);
  } catch (error) {
    if (error.code !== "ENOENT") console.error(error);
    response.writeHead(error.code === "ENOENT" ? 404 : 500).end();
  }
});

server.listen(port, hostname, () => {
  console.log(`Snapback is ready at http://${hostname}:${server.address().port}/`);
});

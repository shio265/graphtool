import { createServer, request as httpRequest, type IncomingMessage, type OutgoingHttpHeaders } from "node:http";
import { request as httpsRequest } from "node:https";
import type { Socket } from "node:net";
import { Transform, pipeline } from "node:stream";
import { createBrotliDecompress, createUnzip } from "node:zlib";

export const workspaceHealthPath = "/__editor_workspace__/ping";
export const workspaceBoot = '<script>window.__ANIMEJS_EDITOR_WORKSPACE__=true;</script><script src="/__tweaks__/iframe.js"></script>';

/** Inject before Next's scripts without buffering the streamed app response. */
export function createWorkspaceBootTransform() {
  let pending = Buffer.alloc(0);
  let searching = true;
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      if (!searching) { callback(null, chunk); return; }
      pending = Buffer.concat([pending, chunk]);
      const head = pending.indexOf("<head>");
      if (head !== -1) {
        const end = head + "<head>".length;
        this.push(pending.subarray(0, end));
        this.push(workspaceBoot);
        this.push(pending.subarray(end));
        pending = Buffer.alloc(0);
        searching = false;
      } else if (pending.length > 65536) {
        // Nonstandard/error documents should still be served unchanged.
        this.push(pending);
        pending = Buffer.alloc(0);
        searching = false;
      }
      callback();
    },
    flush(callback) {
      this.push(pending);
      callback();
    },
  });
}

function upstreamHeaders(request: IncomingMessage, target: URL): OutgoingHttpHeaders {
  return {
    ...request.headers,
    host: target.host,
    "x-forwarded-host": request.headers.host,
    "x-forwarded-proto": "http",
    // Leave streaming/RSC responses intact and avoid compressing injected HTML.
    "accept-encoding": "identity",
  };
}

export function createEditorWorkspace({ appOrigin, saveOrigin }: { appOrigin: string; saveOrigin: string }) {
  const app = new URL(appOrigin);
  const save = new URL(saveOrigin);
  for (const origin of [app, save]) {
    if (!["http:", "https:"].includes(origin.protocol) || origin.pathname !== "/" || origin.search || origin.hash || origin.username || origin.password) {
      throw new Error("Editor upstreams must be HTTP(S) origins without paths or credentials.");
    }
  }
  const sockets = new Set<Socket>();
  const route = (url: string) => {
    const incoming = new URL(url, "http://workspace.local");
    const health = incoming.pathname === workspaceHealthPath;
    const target = new URL(health || incoming.pathname.startsWith("/__tweaks__/") ? save : app);
    target.pathname = health ? "/__tweaks__/ping" : incoming.pathname;
    target.search = incoming.search;
    return target;
  };
  const server = createServer((request, response) => {
    const target = route(request.url ?? "/");
    const transport = target.protocol === "https:" ? httpsRequest : httpRequest;
    const upstream = transport(target, {
      method: request.method,
      headers: upstreamHeaders(request, target),
    }, (incoming) => {
      const html = request.method !== "HEAD" && incoming.headers["content-type"]?.includes("text/html");
      const headers = { ...incoming.headers };
      if (request.url === workspaceHealthPath) headers["x-animejs-workspace"] = "1";
      if (headers.location) {
        const location = new URL(headers.location, target);
        if (location.origin === app.origin || location.origin === save.origin) {
          headers.location = `${location.pathname}${location.search}${location.hash}`;
        }
      }
      if (html) {
        delete headers["content-length"];
        delete headers["content-encoding"];
        delete headers.etag;
        headers["cache-control"] = "no-store";
      }
      response.writeHead(incoming.statusCode ?? 502, headers);
      if (html) {
        const encoding = incoming.headers["content-encoding"];
        const decode = encoding === "br" ? createBrotliDecompress() : encoding === "gzip" || encoding === "deflate" ? createUnzip() : null;
        const failed = (error: NodeJS.ErrnoException | null) => { if (error) response.destroy(error); };
        if (decode) pipeline(incoming, decode, createWorkspaceBootTransform(), response, failed);
        else pipeline(incoming, createWorkspaceBootTransform(), response, failed);
      } else {
        pipeline(incoming, response, (error) => { if (error) response.destroy(error); });
      }
    });
    upstream.on("error", () => {
      if (response.headersSent) { response.destroy(); return; }
      response.writeHead(502, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      response.end(target.origin === app.origin
        ? `The app dev server is unavailable at ${app.origin}. Start bun run dev and reload.`
        : "The Anime.js save server is unavailable. Restart bun run editor and reload.");
    });
    response.on("close", () => upstream.destroy());
    request.on("error", () => upstream.destroy());
    request.pipe(upstream);
  });

  // Tunnel upgrades as well as HTTP so Next's Fast Refresh keeps working.
  server.on("upgrade", (request, socket, head) => {
    const target = route(request.url ?? "/");
    const transport = target.protocol === "https:" ? httpsRequest : httpRequest;
    const upstream = transport(target, { method: request.method, headers: upstreamHeaders(request, target) });
    upstream.on("upgrade", (incoming, peer, peerHead) => {
      const headers = incoming.rawHeaders;
      let handshake = `HTTP/1.1 ${incoming.statusCode ?? 101} ${incoming.statusMessage ?? "Switching Protocols"}\r\n`;
      for (let index = 0; index < headers.length; index += 2) handshake += `${headers[index]}: ${headers[index + 1]}\r\n`;
      socket.write(`${handshake}\r\n`);
      if (peerHead.length) socket.write(peerHead);
      if (head.length) peer.write(head);
      peer.on("error", () => socket.destroy());
      socket.on("error", () => peer.destroy());
      socket.on("close", () => peer.destroy());
      peer.on("close", () => socket.destroy());
      peer.pipe(socket);
      socket.pipe(peer);
    });
    upstream.on("response", (incoming) => {
      incoming.resume();
      socket.end(`HTTP/1.1 ${incoming.statusCode ?? 502} Upgrade rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    });
    upstream.on("error", () => socket.destroy());
    socket.on("close", () => upstream.destroy());
    socket.on("error", () => upstream.destroy());
    upstream.end();
  });
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });

  let closing: Promise<void> | undefined;
  return {
    server,
    close() {
      closing ??= new Promise<void>((resolve, reject) => {
        for (const socket of sockets) socket.destroy();
        server.close((error) => {
          if (error && (error as NodeJS.ErrnoException).code !== "ERR_SERVER_NOT_RUNNING") reject(error);
          else resolve();
        });
      });
      return closing;
    },
  };
}

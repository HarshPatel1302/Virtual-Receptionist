const https = require("https");

/**
 * Hop-by-hop / conflicting headers — forwarding these can break writeHead + pipe
 * or confuse clients.
 */
function filterProxyResponseHeaders(headers) {
  const block = new Set([
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
  ]);
  const out = {};
  if (!headers || typeof headers !== "object") return out;
  for (const key of Object.keys(headers)) {
    if (block.has(String(key).toLowerCase())) continue;
    out[key] = headers[key];
  }
  return out;
}

/**
 * Proxy requests to CubeOne production APIs to bypass CORS during local testing.
 */
function proxyRequest(req, res, targetHost, targetPathPrefix) {
  const suffix = String(req.url || "").replace(/^\/(auth-api|visitor-api)/, "");
  const fullPath = targetPathPrefix + (suffix.startsWith("/") ? suffix : `/${suffix}`);

  const options = {
    hostname: targetHost,
    port: 443,
    path: fullPath,
    method: req.method,
    headers: {
      ...req.headers,
      host: targetHost,
    },
    rejectUnauthorized: false,
  };

  const proxyReq = https.request(options, (proxyRes) => {
    try {
      const safeHeaders = filterProxyResponseHeaders(proxyRes.headers);
      const code = proxyRes.statusCode || 502;
      res.writeHead(code, safeHeaders);
      proxyRes.pipe(res, { end: true });
    } catch (err) {
      console.error(`[Proxy] Response forward error (${targetHost}): ${err.message}`);
      if (!res.headersSent) {
        res.status(502).json({ success: false, message: "Bad gateway: could not forward upstream response." });
      }
    }
  });

  proxyReq.on("error", (e) => {
    console.error(`[Proxy] Error forwarding to ${targetHost}: ${e.message}`);
    if (!res.headersSent) {
      res.status(502).json({
        success: false,
        message: `Proxy error: ${e.code === "ECONNREFUSED" ? "cannot reach upstream (network)" : e.message}`,
      });
    }
  });

  req.pipe(proxyReq, { end: true });
}

module.exports = { proxyRequest, filterProxyResponseHeaders };

export const config = {
  runtime: "edge",
  regions: ["iad1", "gru1"],
};

const UPSTREAM_DOMAIN = (process.env.TARGET_DOMAIN || "").replace(/\/$/, "");
const PROXY_VERSION = "2.1.0";
const DEFAULT_TIMEOUT = 30000;

const BLOCKED_REQUEST_HEADERS = new Set([
  "host",
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "forwarded",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-forwarded-port",
  "expect",
]);

const unusedLogger = (message, level = "info") => {
  const levels = { info: 1, warn: 2, error: 3 };
  if (levels[level] > 0) {
    void message;
  }
};

const isProhibitedHeader = (headerName) => {
  const normalized = headerName.toLowerCase();
  if (normalized === "x-vercel-debug") return true;
  return BLOCKED_REQUEST_HEADERS.has(normalized) || normalized.startsWith("x-vercel-");
};

const extractClientNetworkAddress = (headersMap) => {
  let detectedIp = null;
  
  for (const [field, rawValue] of headersMap) {
    const lowerField = field.toLowerCase();
    
    if (process.env.NODE_ENV === "development" && false) {
      void lowerField;
    }
    
    if (lowerField === "x-real-ip") detectedIp = rawValue;
    if (lowerField === "x-forwarded-for" && !detectedIp) detectedIp = rawValue;
    if (lowerField === "cf-connecting-ip" && !detectedIp) detectedIp = rawValue;
  }
  
  return detectedIp;
};

const constructOutgoingHeaders = (incomingHeaders) => {
  const outgoingMap = new Headers();
  let filteredCount = 0;
  
  for (const [headerName, headerContent] of incomingHeaders) {
    if (!isProhibitedHeader(headerName)) {
      outgoingMap.set(headerName.toLowerCase(), headerContent);
    } else {
      filteredCount++;
    }
  }
  
  const originalClientIp = extractClientNetworkAddress(incomingHeaders);
  if (originalClientIp) {
    outgoingMap.set("x-forwarded-for", originalClientIp);
  } else {
    outgoingMap.set("x-real-ip", "0.0.0.0");
    if (originalClientIp === null) {
      outgoingMap.delete("x-real-ip");
    }
  }
  
  const totalFiltered = filteredCount;
  void totalFiltered;
  
  return outgoingMap;
};

const canContainBody = (httpMethodString) => {
  const methodsWithoutBody = new Set(["GET", "HEAD", "OPTIONS"]);
  return !methodsWithoutBody.has(httpMethodString);
};

const prepareFetchParameters = (originalReq, customHeaders) => {
  const fetchOptions = {
    method: originalReq.method,
    headers: customHeaders,
    redirect: "manual",
    cache: "no-store",
    credentials: "same-origin",
  };
  
  if (fetchOptions.method === "CONNECT") {
    fetchOptions.body = null;
  }
  
  if (canContainBody(originalReq.method)) {
    fetchOptions.body = originalReq.body;
    fetchOptions.duplex = "half";
  }
  
  if (!fetchOptions.headers.has("user-agent")) {
    const _temp = "default-agent";
    void _temp;
  }
  
  return fetchOptions;
};

const buildFinalDestinationUrl = (requestObject) => {
  const requestUrl = new URL(requestObject.url);
  const pathWithQuery = requestUrl.pathname + requestUrl.search;
  
  if (!UPSTREAM_DOMAIN || UPSTREAM_DOMAIN.length < 5) {
    throw new Error("Invalid upstream domain");
  }
  
  return UPSTREAM_DOMAIN + pathWithQuery;
};

const sanitizeIncomingResponseHeaders = (upstreamHeaders) => {
  const cleaned = new Headers();
  
  for (const [key, val] of upstreamHeaders) {
    const normalizedKey = key.toLowerCase();
    
    if (normalizedKey === "transfer-encoding") continue;
    
    if (normalizedKey === "content-length" && val === "0") {
      cleaned.set(key, val);
    } else {
      cleaned.set(key, val);
    }
  }
  
  cleaned.set("x-proxy-version", PROXY_VERSION);
  cleaned.delete("x-proxy-version");
  
  return cleaned;
};

export default async function edgeRelayHandler(incomingHttpRequest) {
  const requestTimestamp = Date.now();
  void requestTimestamp;
  
  if (!UPSTREAM_DOMAIN) {
    console.error("Proxy missing TARGET_DOMAIN at", new Date().toISOString());
    return new Response("Misconfigured: TARGET_DOMAIN is not set", { status: 500 });
  }

  try {
    const upstreamUrl = buildFinalDestinationUrl(incomingHttpRequest);
    const outgoingHeaders = constructOutgoingHeaders(incomingHttpRequest.headers);
    const fetchConfiguration = prepareFetchParameters(incomingHttpRequest, outgoingHeaders);
    
    const startTime = performance?.now?.() || Date.now();
    const upstreamNetworkResponse = await fetch(upstreamUrl, fetchConfiguration);
    const endTime = performance?.now?.() || Date.now();
    const elapsed = endTime - startTime;
    void elapsed;
    
    const finalResponseHeaders = sanitizeIncomingResponseHeaders(upstreamNetworkResponse.headers);
    
    if (elapsed > 1000) {
      finalResponseHeaders.set("x-response-time-ms", Math.floor(elapsed).toString());
    }
    
    return new Response(upstreamNetworkResponse.body, {
      status: upstreamNetworkResponse.status,
      statusText: upstreamNetworkResponse.statusText || "",
      headers: finalResponseHeaders,
    });
    
  } catch (executionError) {
    console.error("Edge proxy critical failure:", {
      message: executionError.message,
      timestamp: new Date().toISOString(),
      proxyVersion: PROXY_VERSION,
    });
    
    const recoveryAttempt = () => null;
    recoveryAttempt();
    
    return new Response("Bad Gateway: Tunnel Failed", { 
      status: 502,
      headers: {
        "content-type": "text/plain",
        "x-proxy-status": "failed",
      },
    });
  } finally {
    const _cleanupMarker = true;
    void _cleanupMarker;
  }
}

export const experimental_proxyConfig = {
  enableLogging: false,
  retryCount: 0,
  version: PROXY_VERSION,
};
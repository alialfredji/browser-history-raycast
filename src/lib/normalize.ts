import type { PageKind } from "./types.ts";

export interface Normalized {
  /** Dedupe key: same page in any browser, without #part or tracking tags. */
  key: string;
  /** Clean link to open and show. */
  url: string;
  host: string;
  kind: PageKind;
  query: string | null;
  engine: string | null;
  noise: boolean;
}

/** Query parameters that only track where a click came from. */
const TRACKING = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "igsh",
  "si",
  "ref_src",
  "ref_url",
  "via",
  "_hsenc",
  "_hsmi",
  "trk",
  "trackingid",
  "lipi",
  "spm",
  "s_cid",
  "share",
  "gad_source",
  "gbraid",
  "wbraid",
  "gclsrc",
  "_gl",
  "_ga",
  "ref",
  "rcm",
]);

interface Engine {
  name: string;
  host: RegExp;
  path: RegExp;
  param: string;
}

const ENGINES: Engine[] = [
  { name: "Google", host: /(^|\.)google\.[a-z.]+$/, path: /^\/search/, param: "q" },
  { name: "DuckDuckGo", host: /(^|\.)duckduckgo\.com$/, path: /^\/$/, param: "q" },
  { name: "Bing", host: /(^|\.)bing\.com$/, path: /^\/search/, param: "q" },
  { name: "YouTube", host: /(^|\.)youtube\.com$/, path: /^\/results/, param: "search_query" },
  { name: "Perplexity", host: /(^|\.)perplexity\.ai$/, path: /^\/search/, param: "q" },
  { name: "Kagi", host: /(^|\.)kagi\.com$/, path: /^\/search/, param: "q" },
];

/** Pages nobody wants to find again: logins, redirects, embedded frames. */
const NOISE_HOSTS = [
  /^accounts\.google\./,
  /^login\.microsoftonline\.com$/,
  /^login\.live\.com$/,
  /^login\.microsoft\.com$/,
  /^appleid\.apple\.com$/,
  /^idmsa\.apple\.com$/,
  /\.frame\.claudeusercontent\.com$/,
  /^auth\./,
  /-auth\./,
  /^sso\./,
  /^oauth\./,
  /^t\.co$/,
  /^lnkd\.in$/,
  /^l\.facebook\.com$/,
  /^l\.instagram\.com$/,
  /^out\.reddit\.com$/,
  /^click\./,
  /^email\./,
];

const NOISE_PATHS =
  /(^|\/)(oauth2?|callback|signin|sign-in|sign_in|login|logout|sso|saml|authorize|redirect|interstitial)(\/|$|\?|\.)/i;

/** Google's own redirect pages, e.g. google.com/url?q=… */
const REDIRECT_PATHS = [/^\/url$/, /^\/imgres$/, /^\/linkedin\/redir/, /^\/redirect/, /^\/safety\/go/];

/** Returns null for links that are never history worth showing (chrome://, about:, extensions…). */
export function normalizeUrl(raw: string): Normalized | null {
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol === "file:") {
    return { key: raw, url: raw, host: "file", kind: "page", query: null, engine: null, noise: false };
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;

  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  // Searches become their own row, one per search text.
  for (const e of ENGINES) {
    if (e.host.test(host) && e.path.test(u.pathname)) {
      const q = u.searchParams.get(e.param)?.trim();
      if (q) {
        const query = q.replace(/\s+/g, " ");
        const clean = new URL(u.origin + u.pathname);
        clean.searchParams.set(e.param, query);
        return {
          key: `search:${e.name.toLowerCase()}:${query.toLowerCase()}`,
          url: clean.toString(),
          host,
          kind: "search",
          query,
          engine: e.name,
          noise: false,
        };
      }
    }
  }

  for (const k of [...u.searchParams.keys()]) {
    const lk = k.toLowerCase();
    if (lk.startsWith("utm_") || TRACKING.has(lk)) u.searchParams.delete(k);
  }
  // Keep hash routes (#/lesson/1, #!/x): they are different pages in single-page apps.
  const keepHash = /^#!?\//.test(u.hash);
  if (!keepHash) u.hash = "";

  let path = u.pathname;
  if (path.length > 1 && path.endsWith("/")) path = path.replace(/\/+$/, "");
  const qs = u.searchParams.toString();
  const url = `${u.protocol}//${u.host}${path === "/" ? "/" : path}${qs ? "?" + qs : ""}${keepHash ? u.hash : ""}`;
  const key =
    `${u.protocol === "https:" ? "" : "http:"}${host}${u.port ? ":" + u.port : ""}${path === "/" ? "" : path}${
      qs ? "?" + qs : ""
    }${keepHash ? u.hash : ""}`.toLowerCase();

  const noise =
    NOISE_HOSTS.some((re) => re.test(host)) ||
    NOISE_PATHS.test(u.pathname) ||
    (/(^|\.)google\.[a-z.]+$/.test(host) && REDIRECT_PATHS.some((re) => re.test(u.pathname))) ||
    REDIRECT_PATHS.slice(2).some((re) => re.test(u.pathname));

  return { key, url, host, kind: "page", query: null, engine: null, noise };
}

/** Best title to show when the browser saved none. */
// "(371) Raycast for Developers - YouTube" → drop the unread count some sites put in front.
export function cleanTitle(title: string): string {
  return title.replace(/^\(\d+\+?\)\s+/, "").trim();
}

export function fallbackTitle(url: string, host: string): string {
  try {
    const u = new URL(url);
    const last = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() ?? "");
    return last ? `${host} · ${last}` : host;
  } catch {
    return host || url;
  }
}

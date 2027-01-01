// Every InnerTube call the extension makes is signed the way the YouTube app signs its own. Two
// headers decide whether the answer is the viewer's or a stranger's: the SAPISIDHASH authorization
// derived from the APISID cookie, and the page id naming the brand account. Drop either and the
// response silently degrades to the default account - a feed with no videos, a guide with no
// channels - rather than failing outright. The marker header keeps the fetch interceptor from
// mirroring these calls back to the monitor as if YouTube had made them.

import { toHex } from "@/shared/hex";
import { OWN_REQUEST_MARKER_HEADER } from "@/shared/innertube-requests";
import type { Prettify } from "@/subscription-feed/types/prettify";

import { sendOwnRequest } from "./own-request";

export enum InnerTubeEndpoint {
  Browse = "/youtubei/v1/browse?prettyPrint=false",
  Guide = "/youtubei/v1/guide?prettyPrint=false",
  Next = "/youtubei/v1/next?prettyPrint=false"
}

const WEB_CLIENT_NAME_ID = 1;
const APISID_COOKIE_NAMES = ["SAPISID", "__Secure-3PAPISID", "__Secure-1PAPISID"] as const;

function readCookie(name: string) {
  return new RegExp(`(?:^|;)\\s*${name}=([^;]+)`).exec(document.cookie)?.[1];
}

function readApisidCookie() {
  return APISID_COOKIE_NAMES.map(readCookie).find(Boolean);
}

// The signature is SHA-1 over "<seconds> <APISID> <origin>", sent under both the first- and
// third-party scheme names because the cookie may be present under either.
async function buildAuthorization() {
  const apisid = readApisidCookie();
  if (!apisid) {
    return null;
  }

  const seconds = Math.floor(Date.now() / 1000);
  const digest = await crypto.subtle
    .digest("SHA-1", new TextEncoder().encode(`${seconds} ${apisid} ${location.origin}`))
    .catch(() => null);
  if (!digest) {
    return null;
  }

  const signature = `${seconds}_${toHex(digest)}`;
  return `SAPISIDHASH ${signature} SAPISID3PHASH ${signature}`;
}

async function buildHeaders(clientVersion: string) {
  const authorization = await buildAuthorization();
  if (!authorization) {
    return null;
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    [OWN_REQUEST_MARKER_HEADER]: "1",
    Authorization: authorization,
    "X-Origin": location.origin,
    "X-Goog-AuthUser": ytcfg?.get("SESSION_INDEX") ?? "0",
    "X-Youtube-Client-Name": String(ytcfg?.get("INNERTUBE_CONTEXT_CLIENT_NAME") ?? WEB_CLIENT_NAME_ID),
    "X-Youtube-Client-Version": clientVersion
  };

  const pageId = ytcfg?.get("DELEGATED_SESSION_ID");
  if (pageId) {
    headers["X-Goog-PageId"] = pageId;
  }

  return headers;
}

type PostInnerTubeParams = Prettify<{
  endpoint: InnerTubeEndpoint;
  payload?: Record<string, string>;
  signal: AbortSignal;
}>;

export async function postInnerTube({ endpoint, payload, signal }: PostInnerTubeParams) {
  const context = ytcfg?.get("INNERTUBE_CONTEXT");
  if (!context) {
    return null;
  }

  const headers = await buildHeaders(context.client.clientVersion);
  if (!headers) {
    return null;
  }

  return sendOwnRequest<unknown>({
    url: endpoint,
    init: {
      method: "POST",
      credentials: "include",
      headers,
      body: JSON.stringify({
        context,
        ...payload
      })
    },
    read: async response => (response.ok ? response.json() : null),
    signal
  });
}

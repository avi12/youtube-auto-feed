import { isRequest } from "./dom-guards";

const GZIP_ENCODING = "gzip";

/**
 * The text a fetch call is about to send. YouTube hands fetch a ready-made Request whose body it has gzipped, so the
 * body is read off a copy and unpacked. Call it before the fetch, which consumes the original
 */
export async function readRequestText(...[input, init]: Parameters<typeof fetch>) {
  const request = isRequest(input) ? input.clone() : new Request(input, init);
  const body = await request.blob();
  const isGzipped = request.headers.get("Content-Encoding") === GZIP_ENCODING;
  const stream = isGzipped ? body.stream().pipeThrough(new DecompressionStream(GZIP_ENCODING)) : body.stream();
  return new Response(stream).text();
}

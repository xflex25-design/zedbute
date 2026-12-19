import { handleEdgeApiRequest } from "../../server/edgeApiHandler";
import type { RuntimeEnv } from "../../server/runtimeEnv";

interface PagesFunctionContext {
  request: Request;
  env: RuntimeEnv;
  params: { route?: string | string[] };
}

export async function onRequest(context: PagesFunctionContext): Promise<Response> {
  return handleEdgeApiRequest(context.request, context.env, {
    runtimeName: "cloudflare-pages-functions",
    clientIpHeader: "cf-connecting-ip",
  });
}

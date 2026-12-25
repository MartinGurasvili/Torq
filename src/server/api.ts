import { jsonError, jsonOk, requestIdFrom } from "@/server/http";
import { resolveRequestSubject } from "@/server/services/subject";

export function withSubject(
  request: Request,
  handler: (args: {
    requestId: string;
    subjectId: string;
    headers: Headers;
  }) => Promise<Response> | Response,
): Promise<Response> {
  const requestId = requestIdFrom(request);
  try {
    const { subject, setCookie } = resolveRequestSubject(request);
    const headers = new Headers();
    if (setCookie) {
      headers.append("Set-Cookie", setCookie);
    }
    return Promise.resolve(handler({ requestId, subjectId: subject.id, headers })).then((response) => {
      if (setCookie) {
        response.headers.append("Set-Cookie", setCookie);
      }
      return response;
    });
  } catch {
    return Promise.resolve(jsonError(requestId, 503, "UNAVAILABLE", "The local store is unavailable."));
  }
}

export function okWithCookie<T>(data: T, requestId: string, headers: Headers, status = 200): Response {
  return jsonOk(data, requestId, { status, headers });
}

export { jsonError, jsonOk };

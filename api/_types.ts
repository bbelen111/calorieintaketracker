// The parts of Vercel's Node request and response that the endpoints use.
// Leading underscore keeps Vercel from exposing this module as a route.

export interface ApiRequest {
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  query?: Record<string, string | string[] | undefined>;
  /** Parsed by Vercel from the content type; whatever the caller sent. */
  body?: unknown;
  socket?: { remoteAddress?: string };
}

export interface ApiResponse {
  setHeader(name: string, value: string): unknown;
  status(code: number): ApiResponse;
  json(body: unknown): unknown;
  end(): unknown;
}

/** Result of a per-IP rate-limit check. */
export interface RateLimitResult {
  limited: boolean;
  retryAfterSeconds: number | null;
  message?: string;
}

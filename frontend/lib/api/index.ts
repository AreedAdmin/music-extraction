import type { ApiClient } from "@/lib/api/client";
import { MockApiClient } from "@/lib/api/mock";
import { RealApiClient } from "@/lib/api/real";

export type { ApiClient } from "@/lib/api/client";

let singleton: ApiClient | null = null;

/**
 * Returns the singleton API client for the app. Selected by env:
 *   NEXT_PUBLIC_API_MODE=mock (default) -> MockApiClient (no backend)
 *   NEXT_PUBLIC_API_MODE=real           -> RealApiClient (FastAPI, not built yet)
 *
 * The singleton matters for the mock: it holds in-session state (uploaded
 * songs, running jobs) that must persist across client-side navigation.
 */
export function getApiClient(): ApiClient {
  if (singleton) return singleton;
  const mode = process.env.NEXT_PUBLIC_API_MODE ?? "mock";
  if (mode === "real") {
    const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";
    singleton = new RealApiClient(baseUrl);
  } else {
    singleton = new MockApiClient();
  }
  return singleton;
}

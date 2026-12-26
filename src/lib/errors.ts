import { IcaError } from "@immich-community-apps/sdk";

export function describeError(e: unknown): string {
  if (e instanceof IcaError) {
    if (e.code === "permission_denied") return `Immich said no: ${e.message}`;
    if (e.code === "immich_unreachable") return "Immich isn't answering right now. Try again in a moment.";
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

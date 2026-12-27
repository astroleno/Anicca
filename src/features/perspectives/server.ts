import { parseStrictJsonObject } from "@/lib/openai/parseStrictJsonObject";
import { annotatePerspective, normalizeAxisSuggestions, type ThinkingSpace } from "./model";

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Only the two optional sidecars are removed; unknown content keys stay strict. */
export function perspectiveEnvelope(output: string, space?: ThinkingSpace) {
  const parsed = space ? parseStrictJsonObject(output) : null;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { content: output, spatial: {} as Record<string, unknown>, suggestions: [] };
  const { spatial, suggestedAxes, ...content } = parsed as Record<string, unknown>;
  // A model can close synthesis one level too late. Move only the exact
  // coordinate sidecar; all content keys still undergo strict validation.
  const key = "reading" in content ? "reading" : "synthesis";
  const payload = content[key];
  if (space && !("spatial" in parsed) && isObject(payload)) {
    const { spatial: nested, ...body } = payload;
    if (isObject(nested) && Object.keys(nested).length === 1 && isObject(nested.synthesis)) {
      const entries = Object.entries(nested.synthesis);
      if (entries.length && entries.every(([id, value]) =>
        space.axes.some(axis => axis.id === id) && typeof value === "number" && Math.abs(value) <= 1)) {
        // A misplaced empty suggestion list can accompany valid coordinates.
        // Never move non-empty suggestions, overwrite a sibling or drop unknown keys.
        if (Array.isArray(body.suggestedAxes) && !body.suggestedAxes.length && !("suggestedAxes" in parsed)) {
          delete body.suggestedAxes;
        }
        return { content: JSON.stringify({ ...content, [key]: body }), spatial: nested,
          suggestions: normalizeAxisSuggestions(suggestedAxes, space.axes) };
      }
    }
  }
  return { content: JSON.stringify(content), spatial: spatial && typeof spatial === "object" && !Array.isArray(spatial) ? spatial as Record<string, unknown> : {},
    suggestions: normalizeAxisSuggestions(suggestedAxes, space?.axes) };
}

export function responsePerspective(space: ThinkingSpace | undefined, coordinates?: unknown) {
  return space?.axes.length ? { perspective: annotatePerspective(space, coordinates) } : {};
}

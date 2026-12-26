export function parseStrictJsonObject(input: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(input.trim());
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

// JSON.parse accepts whitespace but silently drops earlier duplicate keys.
// Only scan syntactically valid JSON. Track fields per object, ignoring braces
// in quoted data and comparing decoded keys so escaped spellings cannot collide.
export function parseUniqueJsonObject(text: string): { data: Record<string, unknown> } | { code: "empty_json" | "invalid_json_root" | "invalid_json" | "duplicate_json_key" } {
  if (!text.trim()) return { code: "empty_json" };
  try {
    const data: unknown = JSON.parse(text.trim());
    if (!data || typeof data !== "object" || Array.isArray(data)) return { code: "invalid_json_root" };
    const stack: Set<string>[] = [];
    for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/gu)) {
      if (token === "{") stack.push(new Set());
      else if (token === "}") stack.pop();
      else if (token.endsWith(":")) {
        const key = JSON.parse(token.slice(0, -1)) as string;
        const fields = stack[stack.length - 1];
        if (fields.has(key)) return { code: "duplicate_json_key" };
        fields.add(key);
      }
    }
    return { data: data as Record<string, unknown> };
  } catch {
    // Parser messages can contain user text. Never log them, even on retry.
    return { code: "invalid_json" };
  }
}

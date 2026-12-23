/** Minimal ClickHouse client over its HTTP interface (no driver). Values go in as {name:Type} parameters. */
export function createClickHouse({ url, user = "default", password = "", database = "optionhub", fetchImpl = globalThis.fetch }) {
  return async function query(sql, { params = {}, body, timeoutMs = 10_000 } = {}) {
    const u = new URL(url);
    u.searchParams.set("database", database);
    u.searchParams.set("output_format_json_quote_64bit_integers", "0");
    for (const [k, v] of Object.entries(params)) u.searchParams.set(`param_${k}`, String(v));
    if (body !== undefined) u.searchParams.set("query", sql);
    let res;
    try {
      res = await fetchImpl(u, { method: "POST", headers: { "X-ClickHouse-User": user, "X-ClickHouse-Key": password }, body: body ?? sql, signal: AbortSignal.timeout(timeoutMs) });
    } catch {
      throw new Error("The database is not answering. Start its Docker container.");
    }
    const text = await res.text();
    if (!res.ok) throw new Error(`The database refused the request: ${text.slice(0, 160)}`);
    return text;
  };
}

export const jsonLines = (text) => text.split("\n").filter(Boolean).map((l) => JSON.parse(l));

/** An Array(String) parameter. Only for values already checked to hold no quote or backslash. */
export const stringArray = (values) => `[${values.map((v) => `'${v}'`).join(",")}]`;

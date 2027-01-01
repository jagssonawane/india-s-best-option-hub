# Option Hub

## UI changes

Before any change to what the user sees (components, pages, styles, UI text):

1. Load the `shadcn` skill and follow its rules. Reuse `src/components/ui` and the shared components first. This project uses shadcn `default` style on Radix, Tailwind v3 and lucide.
2. Read the `interface` and `copy` topics of the unslop canon over its MCP server: the index `unslop://canon-index/latest` first, then the topics with the version it names.

After the change, before calling it done:

3. Run the unslop detector on the changed files and fix what the change introduced:
   `node "$(ls -d ~/.claude/plugins/cache/unslop/unslop/*/skills/audit | sort -V | tail -1)/scripts/detect.mjs" <file> --json`
4. Look at the page in a browser, in light and dark.

When they disagree: the user's request, then `docs/DESIGN.md` and the existing theme tokens, then shadcn, then unslop.

Limits:

- Apply the rules to the lines being changed. Do not restyle other code (older code uses `space-y-*`, for example) unless asked.
- Never overwrite a component in `src/components/ui`, apply a preset or add a registry other than `@shadcn` without asking: these components are customised.
- The full `unslop:audit` skill only writes plans. Use it when a review of a page or the whole app is asked for.

<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Workflow: Brief & Confirm First

- **Keep chat replies short**: Keep chat messages concise—use brief bullet points and avoid long explanations (applies to chat replies, not code or UI copy).
- **Plain simple English first**: Prioritize pure, simple, everyday English in chat replies—the user does not read code files or functions, so explain behavior and changes without code jargon.
- **Include file & symbol references lightly**: Still list the touched file links and key function/symbol names as short references in the response without letting them clutter the plain-English explanation.
- **Reply from current context first**: Summarize what you understood and share quick suggestions or questions without reading files first.
- **Ask before inspecting**: Do not read files, search code, or run commands automatically; ask first if you need to check something.
- **Ask before editing**: Do not edit, create, or delete files (or run mutating commands) until the user explicitly says to proceed.
- **Direct execution**: Only inspect or edit right away when the user explicitly tells you to.

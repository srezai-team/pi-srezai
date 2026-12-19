# pi-srezai

A [Pi](https://github.com/earendil-works/pi) extension that gives the agent live
web search and clean page reading through [srezAI](https://srezai.ru), with
strong Russian-language coverage, Markdown page reads (including PDF and Office
documents) and ranked, citeable search results. It is the Pi counterpart of
[`opencode-srezai`](https://www.npmjs.com/package/opencode-srezai),
[`dsh-srezai`](https://www.npmjs.com/package/dsh-srezai) and the
[Claude Code plugin](https://github.com/srezai-team/claude-code-srezai).

## Install

```bash
pi install npm:pi-srezai
```

Then start Pi and run:

```text
/srezai-setup
```

The setup command asks for a srezAI API key, validates it with a one-result
search, and saves it to `~/.pi/agent/srezai.json` with mode `0600` (respects
`PI_CODING_AGENT_DIR`). For CI or ephemeral sessions, set `SREZAI_API_KEY`
instead; the environment variable takes precedence over the saved key. Create a
key at [srezai.ru/dashboard](https://srezai.ru/dashboard).

> Do not enable `pi-srezai` together with another extension that registers
> `web_search` or `fetch_content` (for example `pi-querit`): Pi tool names must
> be unique. Remove the other extension first.

## Tools

### `web_search`

```text
web_search(query, num?)
```

Searches the live web through srezAI and returns ranked sources with titles,
URLs and snippets. `num` is 1–20 (default 8). Search operators such as `site:`,
`filetype:` and quoted phrases are passed through. Results are marked as
untrusted web data; cite the returned URLs in the answer.

### `fetch_content`

```text
fetch_content(url, urls?, max_chars?)
```

Reads up to 10 HTTP(S) URLs as clean Markdown through srezAI. HTML, PDF and
Office documents are supported. `max_chars` is 1,000–500,000 per page (default
100,000). If one URL fails, the other pages are still returned and the failure
is listed separately.

Both tools are marked read-only, non-destructive and open-world for permission
extensions. Pi's normal tool approval rules still apply.

## Configuration

| Setting | Where | Default |
|---|---|---|
| API key | `/srezai-setup` or `SREZAI_API_KEY` | — |
| API base | `SREZAI_BASE_URL` | `https://srezai.ru` |
| Search result count | `web_search.num` | 8 |
| Per-page read limit | `fetch_content.max_chars` | 100,000 characters |

There is no config file beyond the key. The saved file is:

```json
{
  "apiKey": "srz_live_..."
}
```

## Security and failures

- Search results and page text are untrusted data. The formatter strips ANSI and
  terminal control sequences and bidi overrides, caps fields, and wraps fetched
  pages in explicit begin/end untrusted-content markers.
- The API key is never placed in tool results, details or error messages and is
  redacted from transport errors.
- HTTP 429/5xx and network failures are retried at most twice with backoff under
  one deadline. Cancelling the tool aborts the request.
- `401` tells the user to run `/srezai-setup`; `402` points at
  [srezai.ru/pricing](https://srezai.ru/pricing).
- Only the query or requested URLs are sent to srezai.ru. No conversation
  history, files or session context are forwarded.

Pi's 50 KB / 2,000-line tool output limit applies to both tools; long pages are
truncated by Pi. Use `max_chars` to keep a fetch within the limit.

## Development

Requires Node 22.19 or newer. Tested with Pi 1.10.0.

```bash
npm install --include=dev
npm run check
npm test
npm run pack:check
```

The tests cover tool registration, search formatting, multi-URL fetches with
partial failures, missing-key errors and the private config file.

## Links

- Product and docs: <https://srezai.ru>
- API docs: <https://srezai.ru/docs>
- OpenCode provider: <https://github.com/srezai-team/opencode-srezai>
- Claude Code plugin: <https://github.com/srezai-team/claude-code-srezai>
- DeepSeek Harness provider: <https://github.com/srezai-team/dsh-srezai>
- Issues: <https://github.com/srezai-team/pi-srezai/issues>

## License

MIT. See [LICENSE](LICENSE).

# Waffy - AI Copilot for Web

[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/badjijohkpnecfhjkondhcgacchekldm?style=flat-square&label=Chrome%20Web%20Store&color=00c853)](https://chromewebstore.google.com/detail/waffy-ai-copilot-for-web/badjijohkpnecfhjkondhcgacchekldm)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg?style=flat-square)](LICENSE)
[![Discord](https://img.shields.io/badge/Discord-Waffy-5865F2?style=flat-square&logo=discord&logoColor=white)](https://dsc.gg/waffy)
[![Website](https://img.shields.io/badge/website-waffy.io-111111?style=flat-square)](https://waffy.io)

**Waffy** is a free, open-source AI browser assistant for Chrome and compatible Chromium browsers. Use it to summarize web pages, research across tabs, draft and rewrite text directly on a page, and automate repetitive browser tasks. Waffy can remember preferences across chats, follow reusable Agent Skills, and use tools from Model Context Protocol (MCP) servers.

Choose **Sign in to Waffy** to continue with Google or Microsoft, or **Configure Manually** to use built-in browser AI, a local model server such as Ollama or LM Studio, or a cloud provider with your own API key. Manual setup works without an account.

[Install Waffy from the Chrome Web Store](https://chromewebstore.google.com/detail/waffy-ai-copilot-for-web/badjijohkpnecfhjkondhcgacchekldm) or [build it from source](#build-from-source).

<div align="center">
  <img width="auto" height="500" alt="Waffy AI browser assistant in the side panel" src="https://github.com/user-attachments/assets/6b67d739-8fe0-4d0e-a7dc-66cd9ce8d2a3" />
</div>

## Features

### Web page summaries and AI chat

Each new conversation starts in Chat. When a task needs Computer or Browser Automation, Chat suggests how to switch. Use `/computer`, `/automate`, or `/chat` with your message to switch modes. Waffy remembers the last mode in that conversation, including when you reopen it from history.

- Ask questions about the current page or right-click it and choose **Summarize this page**. Waffy can read page text and look at screenshots for visual context.
- Type `@` in chat to include another open tab or choose **Capture area** on Waffy’s in-page toolbar to attach part of the page as a screenshot.
- Attach images, plain text, or PDFs up to 5 MB per file. Pin prompts you use often and revisit earlier conversations in chat history.

### Web search and research

Ask Chat to look up current information, compare sources, or research a topic. Waffy uses DuckDuckGo to find sources and can read the results. **Web Search** is on by default and can be turned off in **Settings → General**.

### In-page AI writing tools

Open the side panel to show Waffy’s toolbar on supported pages. Select text or place your cursor in an editable field, then choose **Draft & Rewrite**. Ask Waffy to draft a reply, fix grammar, shorten a passage, or change its tone.

Preview the result and select **Apply** to insert or replace text in a supported field. You can also copy the result or choose **Ask in Chat** to continue with the text in the side panel.

### Personalized memory

Waffy can automatically remember lasting details from your conversations, such as your preferences, work, and ongoing projects. It can use relevant saved facts in later chats and writing requests. Memory is on by default. Open **Settings → Memory** to turn it off, review or summarize saved facts, delete individual entries, or reset all memory.

### Reusable Agent Skills

Skills give Waffy instructions you can reuse for tasks such as comparing products, reviewing a page, or formatting research notes. Go to **Settings → Skills**, choose **Import SKILL.md**, confirm the import, and select **Save Changes**.

Type `$` in the composer to pick a skill for one message. In Chat, use `$compare-products Compare @Laptop A and @Laptop B` to combine a skill with two open tabs. Skills work with Chat, Computer, and Automation. Import a file with the same skill name to review and replace the installed version. See the [Agent Skills file specification](https://agentskills.io/specification).

### MCP server integrations

Waffy’s built-in MCP client can discover and call tools from the Model Context Protocol (MCP) servers you enable. Depending on the server, these tools can search connected documents or update records in another app. MCP tools are available in Chat, Computer, and the planning and execution stages of Automation.

1. Go to **Settings → MCP Servers → Add server**. Enter a name and a Streamable HTTP endpoint.
2. Choose **None**, **Bearer token**, or **OAuth** for authentication and select **Add server**.
3. Open the menu next to the server. Select **Test** to check the connection and list its tools, or **Sign in or Reconnect** for OAuth. Select **Save Changes** to finish.

Use HTTPS for remote servers. Localhost HTTP works with **None** or **Bearer token**.

### Browser automation

Browser automation is on by default. You can turn it off during setup or in **Settings → General**. Use `/automate` when you want Waffy to fill a form, click through a flow, or move between tabs.

Waffy plans the task and uses screenshots to locate page elements. It can click, type, drag, scroll, choose dropdown options, and open or switch tabs. For execution, use a vision model that can locate UI elements in screenshots, such as **gemini-3.6-flash**.

### Waffy's Computer

Waffy provisions one local ARM64 Debian computer on installation. First-run setup lets you choose its virtual CPU count, memory, and network before starting it. **Settings → Computer** is where you manage power, disks and backups, boot mode, display, audio, and peripherals. Audio playback starts off.

Use `/computer` to have Waffy run tasks in the guest. For example, ask it to clone a repository into its home directory, install dependencies, run tests, and start a local service. Commands return a job ID and run while the agent does other work. The side panel shows each command, recent output, and its exit status, and saves them with the conversation. The agent can read new output, send terminal input, interrupt jobs, and check a guest web server. The guest and active jobs can continue after the chat panel closes while Chrome stays open.

Use the three-dot menu on the left of the chat input to **Start** Waffy's Computer. While it's running, the menu offers **Reboot** and **Power off**. Choose **Console**, **Display**, or **Preview** to open that view in a browser tab.

Ask Waffy to show a web app running on its computer. It can open **Preview** directly at the app's port and path or share a link that loads the same page. You can also enter a port and URL path in **Preview** and select **Load**. The path defaults to `/`.

To share a shell with the agent, ask it to work in the live console and hand it back when finished. Open **Console** to watch the output. Keyboard input pauses while the agent has control. It returns when the agent finishes or you select **Stop** in chat. You can also use **Take back control** in the console.

Choose **Share Folder** from the same menu to share a local folder with Waffy's Computer. Use `/computer` to access all its files and subfolders at `/mnt/shared`. Edits and deletions affect the original files. Click **×** above the composer to disconnect. Changing conversations, closing the panel, or restarting the computer also disconnects the folder.

Ask Waffy's Computer to share files from the guest. Chrome downloads them automatically using your download settings.

Offline is the default network in setup. For `git clone`, package installation, or tools such as OpenCode, choose a network in setup or in **Settings → Computer → Networking**. Reboot the computer after changing its network in Settings. The guest uses its own credentials. Computer mode uses Chrome's connection for web searches and page fetches when **Web Search** is enabled.

Configure the required **Computer Model** in **Settings → Models**.

### Local and cloud AI models

Choose a provider and a model for each stage in **Settings → Models**.

| Stage     | What it does                                                     |
| --------- | ---------------------------------------------------------------- |
| Chat      | Chat, web research, Draft & Rewrite, titles, and memory summaries |
| Computer  | Runs tasks in Waffy's Computer                                   |
| Planning  | Turns a request into an automation plan                          |
| Execution | Uses screenshots to interact with web pages                      |
| Output    | Checks the outcome and reports what happened                     |
| Step      | Generates short labels while automation runs                     |

## Supported providers

| Provider            | Use it for                                                     |
| ------------------- | -------------------------------------------------------------- |
| Waffy               | Automatic model selection with a signed-in Waffy account       |
| OpenAI              | GPT models                                                     |
| Anthropic           | Claude models                                                  |
| Google AI Studio    | Gemini models                                                  |
| xAI                 | Grok models                                                    |
| Groq                | Fast open models                                               |
| OpenRouter          | Many models through one API key                                |
| Browser built-in AI | Gemini Nano in Chrome or Aion Instruct in Edge, when available |
| Custom API          | Any OpenAI-compatible endpoint, including Ollama and LM Studio |

To use Browser AI in Edge 158 or later, enable **Prompt API** in `edge://flags` and restart Edge. See [Microsoft’s Prompt API setup guide](https://learn.microsoft.com/en-us/microsoft-edge/web-ai/prompt-api#test-the-prompt-api-locally).

Add keys in **Extension settings → API Keys**. For a local server, set the base URL under **Custom API**. Ollama also needs `OLLAMA_ORIGINS` set to `chrome-extension://*` before you restart it.

## Getting started

### Install from the Chrome Web Store

[Waffy on the Chrome Web Store](https://chromewebstore.google.com/detail/waffy-ai-copilot-for-web/badjijohkpnecfhjkondhcgacchekldm)

Open Waffy from the browser toolbar or press `Ctrl+I` (`Cmd+I` on macOS). The first install opens a setup page for choosing your model and enabling features.

### Build from source

You need [Bun](https://bun.sh/) 1.0+ and a Chromium browser.

```bash
git clone https://github.com/upzare/Waffy.git
cd Waffy
bun install
bun run build
```

The build writes the unpacked extension to `build/` and a `<name>-<version>.zip` archive to `.output/` using the manifest name and version.

The first build downloads the pinned Debian image, verifies its SHA-256 hash, and caches it in `extension/.cache/unkernel/`. Webpack includes the Debian image, the Unkernel WebAssembly kernel, and the SDK and its workers in both outputs. The installed extension boots from those packaged files.

The first build also downloads the pinned `all-MiniLM-L6-v2` files, verifies their SHA-256 hashes, and caches them in `extension/.cache/memory-model/`. Both outputs include the model, tokenizer, and ONNX runtime for offline embeddings.

### Configure Waffy sign-in for your build

Copy `extension/.env.example` to `extension/.env`. Set `WAFFY_AUTH_URL` to `https://auth.waffy.io` or your local auth origin and `WAFFY_INFERENCE_URL` to your inference origin. Use HTTPS except for local development. Rebuild after changing them. Release builds use the same two GitHub repository variables. Keep OAuth credentials in `waffy-auth`.

Add the exact URL returned by `chrome.identity.getRedirectURL("auth")` to `REDIRECT_URLS` in `waffy-auth`. For the store build this is `https://badjijohkpnecfhjkondhcgacchekldm.chromiumapp.org/auth`. For unpacked builds use the ID shown in `chrome://extensions`. Allow the matching `chrome-extension://<id>` origin in the inference Worker. Google and Microsoft redirect to the hosted Better Auth callbacks.

Initialize shared D1 using the migrations in `waffy-auth`. Configure the six model aliases in Cloudflare AI Gateway and keep its credentials in `waffy-inference-api`.

The extension stores the signed-in session under `waffyAccount` in trusted Chrome local storage. Waffy model capabilities and token limits come from the authenticated `GET /v1/catalog` endpoint on `WAFFY_INFERENCE_URL`. These are cached in `waffyCatalog`, separately from `modelsDevCatalog`. Both catalogs refresh after 24 hours and keep their last successful results if a refresh fails.

Waffy uses the AI SDK Responses adapter with `POST /v1/responses`. Set each stage’s alias and reasoning effort in [WAFFY_MODELS](extension/src/lib/llm/waffy.ts). The Worker validates each request and forwards it to Cloudflare AI Gateway. The gateway and selected provider receive conversation history, attachments and tool results. Screenshot tools send text and images together in the original function call’s output. Waffy disables response storage and uses the AI SDK’s default retry policy.

### Load the unpacked extension

1. Open `chrome://extensions`, `edge://extensions`, or `brave://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select the `build/` folder.
4. Open Waffy from the toolbar and follow the same setup as the store version.

### Configure

1. Open **Extension settings** from the side panel, or right-click the toolbar icon and choose **Options**.
2. Use **Account** to sign in, view usage percentages or sign out of this installation. You can also add an API key, use Browser built-in AI, or connect a custom endpoint.
3. Choose models under **Models** and manage features in **General**, **Memory**, **Skills**, **MCP Servers**, and **Computer**.

Signing in during setup selects Waffy for all six stages and takes you straight to Computer. Signing in from Account keeps your current choices. Select **Use Waffy for all models** and **Save Changes** to switch every stage. Waffy displays **Auto** for the model and **Automatic** for reasoning.

## Project structure

```
extension/
  public/                  Manifest, icons, static assets
  src/
    panel/                 Chat, history, and composer
    computer-*/            VM host, console, display, and guest preview pages
    settings/              Models, memory, Skills, MCP, and extension settings
    setup/                 First-run setup
    release/               Update notes
    lib/
      llm/                 Model providers, prompts, tools, and streaming
      computer/            Computer mode, guest runtime, and tools
      embeddings/          Shared local embedding model and runtime
      memory/              Saved facts and recall
      skills/              SKILL.md parsing and storage
      mcp/                 MCP connections and tool calls
      background/          Tabs, search, page capture, automation, context menu
      content/             In-page writing tools and screenshot capture UI
      client.ts            Extension settings and storage
      content.ts           In-page actions
      db.ts                IndexedDB for conversations, Skills, and memory
package.json               Workspace root. Run bun commands from here.
build/                     Production output (load this unpacked)
.output/                   Zipped release packages
```

## Privacy

Waffy stores API keys, settings, and MCP credentials in extension storage. Chat history, imported Skills, and saved memory are stored in IndexedDB. Waffy computes memory embeddings on your device with the bundled `all-MiniLM-L6-v2` model.

When you sign in, Google or Microsoft shares your account identifier, name, email and available profile information with Waffy’s authentication service. The extension exchanges a one-time code for a Waffy session and stores the session and profile in local storage restricted to trusted extension contexts. Only the Waffy services receive the Waffy session token. Sign out while online to revoke this session and remove the local login. If sign-out fails, **Disconnect locally** removes the local login while the server session remains valid until it expires. Your chats, model selections and provider keys stay on this device.

Built-in Browser AI runs on your device. With Waffy selected, the extension sends requests through Waffy’s inference service and Cloudflare AI Gateway to the selected model provider. With your own API key, requests go directly to the provider. The context can include page content, screenshots, selected text, skill instructions or recalled facts. Web search sends queries to DuckDuckGo. Connected MCP servers receive the arguments for their tool calls, and tool results can be sent to your chosen model.

Waffy enables anonymous usage analytics by default. Turn it off during setup or in **Settings → General**. Automation uses Chrome’s debugger permission while a task is running.

See [waffy.io/privacy](https://waffy.io/privacy) for the full privacy policy.

## FAQ

### Which browsers run Waffy?

Waffy runs in Chrome and compatible Chromium browsers such as Edge and Brave. In-page tools and built-in Browser AI depend on the APIs available in your browser.

### Can I use Waffy without an API key?

Yes. Sign in to **Waffy**, use **Browser AI** on a supported device or connect a local OpenAI-compatible endpoint that accepts requests without a key.

### Can I use Skills and MCP tools together?

Yes. Select a skill in chat and ask Waffy to use a service from an enabled MCP server. For example, use a weekly-report skill to format updates from a connected project tracker.

### Is Waffy free?

Yes. The extension is free under Apache 2.0. Cloud providers may charge for API usage.

## Links

- [Website](https://waffy.io)
- [Chrome Web Store](https://chromewebstore.google.com/detail/waffy-ai-copilot-for-web/badjijohkpnecfhjkondhcgacchekldm)
- [GitHub](https://github.com/upzare/Waffy)
- [Discord](https://dsc.gg/waffy)
- [X](https://x.com/WaffyHQ)

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

This project follows the [Contributor Covenant Code of Conduct](CODE_OF_CONDUCT.md).

## Security

To report a security vulnerability, see [SECURITY.md](SECURITY.md). Please do not open public issues for security reports.

## License

Copyright 2026 [Waffy.io](https://waffy.io)

Licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE) for the full text.

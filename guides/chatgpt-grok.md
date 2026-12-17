# ChatGPT (OpenAI) and Grok (xAI)

VOID Workshop can run tasks on OpenAI's GPT models and xAI's Grok models with your own API key, so you don't need a Claude account to use it. Each chat keeps its own provider: one chat can run on Claude while another runs on ChatGPT, Grok or a local Ollama model.

## Setup

1. Create an API key:
   - OpenAI: <https://platform.openai.com/api-keys> (needs API billing; a ChatGPT Plus/Pro subscription does not include API access)
   - xAI: <https://console.x.ai>
2. In VOID Workshop: **Settings → Provider & model**, choose **ChatGPT** or **Grok**, paste the key and save it. The key is checked against the provider's Models API and stored in your desktop keyring.
3. Choose a model. The list comes from the provider's Models API for your key, filtered to chat models.

The provider chosen in Settings is the default for new chats. To move an existing chat, open the model menu under the message box: models are grouped by provider (Claude, ChatGPT, Grok, Ollama). Switching continues the same conversation on the new provider; it is possible while the chat is idle.

## Limits and differences

- **Spending.** The per-task and daily dollar limits, the budget confirmation, the effort setting and web search apply only to Claude models. Turn limits, approvals, the sandbox and path rules apply to every provider. Set a usage limit in your OpenAI or xAI account for a hard cap.
- **Quality.** The agent runtime and its tools were built around Claude. Tools work with GPT and Grok models, but how well a model plans, edits and follows instructions varies. Prefer recent models trained for tool use.
- **Billing.** Requests are billed by OpenAI or xAI to your key, at their prices.

## How it works

The Claude Agent SDK speaks the Anthropic Messages API. For a ChatGPT or Grok session the sidecar starts a small gateway on `127.0.0.1` that translates each request into the OpenAI Chat Completions format (text, images, tool calls and tool results, streaming included) and the answer back.

- The runtime only gets the gateway's address and a random per-process token, never your OpenAI or xAI key.
- The gateway rejects requests without that token, adds your real key, and forwards only to `api.openai.com` or `api.x.ai`.
- Before the first message is sent, VOID Workshop checks that the runtime is using the gateway and not your Anthropic credentials, and stops otherwise.

## What about the ChatGPT app or a Grok subscription?

Consumer subscriptions (ChatGPT Plus/Pro, SuperGrok, X Premium) have no API access, and tools that drive them through a web login break the providers' terms, so VOID Workshop only supports API keys.

import { CSV_TOOL_DECLARATIONS } from './csvTools';
import { JSON_TOOL_DECLARATIONS } from './jsonTools';

const API_URL = process.env.REACT_APP_API_URL || '';

export const CODE_KEYWORDS = /\b(plot|chart|graph|analyz|statistic|regression|correlat|histogram|visualiz|calculat|compute|run code|write code|execute|pandas|numpy|matplotlib|csv|data)\b/i;

// Convert Gemini-style tool declarations to OpenAI function format
function convertToolsToOpenAI(declarations) {
  return declarations.map((decl) => ({
    type: 'function',
    function: {
      name: decl.name,
      description: decl.description,
      parameters: {
        type: 'object',
        properties: Object.fromEntries(
          Object.entries(decl.parameters.properties).map(([key, val]) => [
            key,
            {
              type: val.type.toLowerCase(),
              description: val.description,
            },
          ])
        ),
        required: decl.parameters.required || [],
      },
    },
  }));
}

// ── Streaming chat (via backend SSE endpoint) ─────────────────────────────────
// Yields:
//   { type: 'text', text }  — streaming text chunks

export const streamChat = async function* (history, newMessage, imageParts = [], useCodeExecution = false, userName = '') {
  const response = await fetch(`${API_URL}/api/chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      history,
      message: newMessage,
      imageParts: imageParts.length > 0 ? imageParts : undefined,
      userName: userName || undefined,
    }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ error: 'Unknown error' }));
    throw new Error(err.error || `HTTP ${response.status}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const data = line.slice(6).trim();
      if (data === '[DONE]') return;

      try {
        const parsed = JSON.parse(data);
        if (parsed.error) throw new Error(parsed.error);
        if (parsed.text) yield { type: 'text', text: parsed.text };
      } catch (e) {
        if (e.message && !e.message.includes('JSON')) throw e;
      }
    }
  }
};

// ── Function-calling chat for CSV tools ───────────────────────────────────────
// Backend calls OpenAI with tool declarations → returns tool_calls →
// client executes tools locally → sends results back → gets final answer.

export const chatWithCsvTools = async (history, newMessage, csvHeaders, executeFn, userName = '') => {
  const tools = convertToolsToOpenAI(CSV_TOOL_DECLARATIONS);

  const msgWithContext = csvHeaders?.length
    ? `[CSV columns: ${csvHeaders.join(', ')}]\n\n${newMessage}`
    : newMessage;

  // First call: send message with tools
  let response = await fetch(`${API_URL}/api/chat/tools`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ history, message: msgWithContext, tools, userName: userName || undefined }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ error: 'Unknown error' }));
    throw new Error(err.error || `HTTP ${response.status}`);
  }

  let result = await response.json();

  const charts = [];
  const toolCalls = [];

  // Build messages array for continuation calls
  // We need the full message history for multi-round tool calling
  const messages = [];
  // System prompt is handled server-side, so just add history + user message
  for (const m of (history || [])) {
    messages.push({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: m.content || '',
    });
  }
  messages.push({ role: 'user', content: msgWithContext });

  // Function-calling loop
  for (let round = 0; round < 5; round++) {
    if (result.finish_reason !== 'tool_calls' || !result.tool_calls?.length) break;

    // Add assistant message with tool calls
    messages.push(result.message);

    // Execute each tool call client-side
    for (const tc of result.tool_calls) {
      const { name } = tc.function;
      const args = JSON.parse(tc.function.arguments || '{}');
      console.log('[CSV Tool]', name, args);
      const toolResult = executeFn(name, args);
      console.log('[CSV Tool result]', toolResult);

      toolCalls.push({ name, args, result: toolResult });

      if (toolResult?._chartType) {
        charts.push(toolResult);
      }

      // Add tool result to messages
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: JSON.stringify(toolResult),
      });
    }

    // Continue conversation with tool results
    response = await fetch(`${API_URL}/api/chat/tools/continue`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages, tools }),
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({ error: 'Unknown error' }));
      throw new Error(err.error || `HTTP ${response.status}`);
    }

    result = await response.json();
  }

  return { text: result.content || '', charts, toolCalls };
};

// ── Function-calling chat for JSON tools ──────────────────────────────────────

export const chatWithJsonTools = async (history, newMessage, executeFn, userName = '') => {
  const tools = convertToolsToOpenAI(JSON_TOOL_DECLARATIONS);

  // First call: send message with tools
  let response = await fetch(`${API_URL}/api/chat/tools`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ history, message: newMessage, tools, userName: userName || undefined }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ error: 'Unknown error' }));
    throw new Error(err.error || `HTTP ${response.status}`);
  }

  let result = await response.json();

  const charts = [];
  const videoCards = [];
  const generatedImages = [];
  const toolCalls = [];

  const messages = [];
  for (const m of (history || [])) {
    messages.push({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: m.content || '',
    });
  }
  messages.push({ role: 'user', content: newMessage });

  // Function-calling loop
  for (let round = 0; round < 5; round++) {
    if (result.finish_reason !== 'tool_calls' || !result.tool_calls?.length) break;

    messages.push(result.message);

    for (const tc of result.tool_calls) {
      const { name } = tc.function;
      const args = JSON.parse(tc.function.arguments || '{}');
      console.log('[JSON Tool]', name, args);

      let toolResult;

      if (name === 'generateImage') {
        // Image generation goes through the server
        try {
          const imgResp = await fetch(`${API_URL}/api/generate-image`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt: args.prompt }),
          });
          const imgData = await imgResp.json();
          if (imgData.url) {
            toolResult = { _imageType: 'generated', url: imgData.url, prompt: args.prompt };
            generatedImages.push(toolResult);
          } else {
            toolResult = { error: imgData.error || 'Image generation failed' };
          }
        } catch (err) {
          toolResult = { error: 'Image generation failed: ' + err.message };
        }
      } else {
        toolResult = executeFn(name, args);
      }

      console.log('[JSON Tool result]', toolResult);
      toolCalls.push({ name, args, result: toolResult });

      if (toolResult?._chartType) charts.push(toolResult);
      if (toolResult?._cardType === 'video') videoCards.push(toolResult);

      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: JSON.stringify(toolResult),
      });
    }

    response = await fetch(`${API_URL}/api/chat/tools/continue`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages, tools }),
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({ error: 'Unknown error' }));
      throw new Error(err.error || `HTTP ${response.status}`);
    }

    result = await response.json();
  }

  return { text: result.content || '', charts, videoCards, generatedImages, toolCalls };
};

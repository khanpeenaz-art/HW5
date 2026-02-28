require('dotenv').config();
const express = require('express');
const { MongoClient, ObjectId } = require('mongodb');
const bcrypt = require('bcryptjs');
const cors = require('cors');
const OpenAI = require('openai').default;
const { registerYouTubeRoutes } = require('./youtube');
const fs = require('fs');
const path = require('path');
const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

const URI = process.env.REACT_APP_MONGODB_URI || process.env.MONGODB_URI || process.env.REACT_APP_MONGO_URI;
const DB = 'chatapp';

let db;

async function connect() {
  const client = await MongoClient.connect(URI);
  db = client.db(DB);
  console.log('MongoDB connected');
}

app.get('/', (req, res) => {
  res.send(`
    <html>
      <body style="font-family:sans-serif;padding:2rem;background:#00356b;color:white;min-height:100vh;display:flex;align-items:center;justify-content:center;margin:0">
        <div style="text-align:center">
          <h1>Chat API Server</h1>
          <p>Backend is running. Use the React app at <a href="http://localhost:3000" style="color:#ffd700">localhost:3000</a></p>
          <p><a href="/api/status" style="color:#ffd700">Check DB status</a></p>
        </div>
      </body>
    </html>
  `);
});

app.get('/api/status', async (req, res) => {
  try {
    const usersCount = await db.collection('users').countDocuments();
    const sessionsCount = await db.collection('sessions').countDocuments();
    res.json({ usersCount, sessionsCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Users ────────────────────────────────────────────────────────────────────

app.post('/api/users', async (req, res) => {
  try {
    const { username, password, email, firstName, lastName } = req.body;
    if (!username || !password)
      return res.status(400).json({ error: 'Username and password required' });
    const name = String(username).trim().toLowerCase();
    const existing = await db.collection('users').findOne({ username: name });
    if (existing) return res.status(400).json({ error: 'Username already exists' });
    const hashed = await bcrypt.hash(password, 10);
    await db.collection('users').insertOne({
      username: name,
      password: hashed,
      email: email ? String(email).trim().toLowerCase() : null,
      firstName: firstName ? String(firstName).trim() : '',
      lastName: lastName ? String(lastName).trim() : '',
      createdAt: new Date().toISOString(),
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/users/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password)
      return res.status(400).json({ error: 'Username and password required' });
    const name = username.trim().toLowerCase();
    const user = await db.collection('users').findOne({ username: name });
    if (!user) return res.status(401).json({ error: 'User not found' });
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(401).json({ error: 'Invalid password' });
    res.json({ ok: true, username: name, firstName: user.firstName || '', lastName: user.lastName || '' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── JSON file uploads ────────────────────────────────────────────────────────

const uploadsDir = path.join(__dirname, '..', 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

app.post('/api/upload-json', (req, res) => {
  try {
    const { filename, data } = req.body;
    if (!filename || !data) return res.status(400).json({ error: 'filename and data required' });
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const filePath = path.join(uploadsDir, safeName);
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
    res.json({ ok: true, path: filePath, filename: safeName });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/uploads/:filename', (req, res) => {
  const filePath = path.join(uploadsDir, req.params.filename);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File not found' });
  res.sendFile(filePath);
});

// ── Sessions ─────────────────────────────────────────────────────────────────

app.get('/api/sessions', async (req, res) => {
  try {
    const { username } = req.query;
    if (!username) return res.status(400).json({ error: 'username required' });
    const sessions = await db
      .collection('sessions')
      .find({ username })
      .sort({ createdAt: -1 })
      .toArray();
    res.json(
      sessions.map((s) => ({
        id: s._id.toString(),
        agent: s.agent || null,
        title: s.title || null,
        createdAt: s.createdAt,
        messageCount: (s.messages || []).length,
      }))
    );
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/sessions', async (req, res) => {
  try {
    const { username, agent } = req.body;
    if (!username) return res.status(400).json({ error: 'username required' });
    const { title } = req.body;
    const result = await db.collection('sessions').insertOne({
      username,
      agent: agent || null,
      title: title || null,
      createdAt: new Date().toISOString(),
      messages: [],
    });
    res.json({ id: result.insertedId.toString() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/sessions/:id', async (req, res) => {
  try {
    await db.collection('sessions').deleteOne({ _id: new ObjectId(req.params.id) });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/sessions/:id/title', async (req, res) => {
  try {
    const { title } = req.body;
    await db.collection('sessions').updateOne(
      { _id: new ObjectId(req.params.id) },
      { $set: { title } }
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Messages ─────────────────────────────────────────────────────────────────

app.post('/api/messages', async (req, res) => {
  try {
    const { session_id, role, content, imageData, charts, toolCalls } = req.body;
    if (!session_id || !role || content === undefined)
      return res.status(400).json({ error: 'session_id, role, content required' });
    const msg = {
      role,
      content,
      timestamp: new Date().toISOString(),
      ...(imageData && {
        imageData: Array.isArray(imageData) ? imageData : [imageData],
      }),
      ...(charts?.length && { charts }),
      ...(toolCalls?.length && { toolCalls }),
    };
    await db.collection('sessions').updateOne(
      { _id: new ObjectId(session_id) },
      { $push: { messages: msg } }
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/messages', async (req, res) => {
  try {
    const { session_id } = req.query;
    if (!session_id) return res.status(400).json({ error: 'session_id required' });
    const doc = await db
      .collection('sessions')
      .findOne({ _id: new ObjectId(session_id) });
    const raw = doc?.messages || [];
    const msgs = raw.map((m, i) => {
      const arr = m.imageData
        ? Array.isArray(m.imageData)
          ? m.imageData
          : [m.imageData]
        : [];
      return {
        id: `${doc._id}-${i}`,
        role: m.role,
        content: m.content,
        timestamp: m.timestamp,
        images: arr.length
          ? arr.map((img) => ({ data: img.data, mimeType: img.mimeType }))
          : undefined,
        charts: m.charts?.length ? m.charts : undefined,
        toolCalls: m.toolCalls?.length ? m.toolCalls : undefined,
      };
    });
    res.json(msgs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── OpenAI Chat ──────────────────────────────────────────────────────────────

const OPENAI_KEY = process.env.REACT_APP_OPENAI_API_KEY || process.env.OPENAI_API_KEY || '';
const openai = new OpenAI({ apiKey: OPENAI_KEY });
const CHAT_MODEL = 'gpt-4o-mini';

// Load system prompt from public folder
let cachedSystemPrompt = null;

function loadSystemPrompt() {
  if (cachedSystemPrompt !== null) return cachedSystemPrompt;
  try {
    const promptPath = path.join(__dirname, '..', 'public', 'prompt_chat.txt');
    cachedSystemPrompt = fs.readFileSync(promptPath, 'utf-8').trim();
  } catch {
    cachedSystemPrompt = '';
  }
  return cachedSystemPrompt;
}

// Streaming chat endpoint (SSE)
app.post('/api/chat/stream', async (req, res) => {
  try {
    const { history, message, imageParts, userName } = req.body;
    let systemPrompt = loadSystemPrompt();

    // Inject user's name into system prompt
    if (userName) {
      systemPrompt = (systemPrompt ? systemPrompt + '\n\n' : '') +
        `The user you are chatting with is named ${userName}. Greet them by their first name in your first message and refer to them by name naturally throughout the conversation.`;
    }

    const messages = [];
    if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });

    for (const m of (history || [])) {
      messages.push({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: m.content || '',
      });
    }

    // Build user message with optional images
    if (imageParts && imageParts.length > 0) {
      const content = [
        { type: 'text', text: message },
        ...imageParts.map((img) => ({
          type: 'image_url',
          image_url: {
            url: `data:${img.mimeType || 'image/png'};base64,${img.data}`,
          },
        })),
      ];
      messages.push({ role: 'user', content });
    } else {
      messages.push({ role: 'user', content: message });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const stream = await openai.chat.completions.create({
      model: CHAT_MODEL,
      messages,
      stream: true,
    });

    for await (const chunk of stream) {
      const delta = chunk.choices?.[0]?.delta?.content;
      if (delta) {
        res.write(`data: ${JSON.stringify({ text: delta })}\n\n`);
      }
    }

    res.write('data: [DONE]\n\n');
    res.end();
  } catch (err) {
    console.error('[Chat Stream Error]', err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    } else {
      res.write(`data: ${JSON.stringify({ error: err.message })}\n\n`);
      res.end();
    }
  }
});

// Function-calling chat endpoint (CSV tools)
app.post('/api/chat/tools', async (req, res) => {
  try {
    const { history, message, tools, userName } = req.body;
    let systemPrompt = loadSystemPrompt();

    // Inject user's name into system prompt
    if (userName) {
      systemPrompt = (systemPrompt ? systemPrompt + '\n\n' : '') +
        `The user you are chatting with is named ${userName}. Greet them by their first name in your first message and refer to them by name naturally throughout the conversation.`;
    }

    const messages = [];
    if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });

    for (const m of (history || [])) {
      messages.push({
        role: m.role === 'user' ? 'user' : 'assistant',
        content: m.content || '',
      });
    }

    messages.push({ role: 'user', content: message });

    let response = await openai.chat.completions.create({
      model: CHAT_MODEL,
      messages,
      tools: tools || [],
    });

    // Return the response — the client will handle tool execution and loop
    const choice = response.choices?.[0];
    res.json({
      content: choice?.message?.content || '',
      tool_calls: choice?.message?.tool_calls || null,
      finish_reason: choice?.finish_reason,
      message: choice?.message,
    });
  } catch (err) {
    console.error('[Chat Tools Error]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Function-calling continuation (send tool results back)
app.post('/api/chat/tools/continue', async (req, res) => {
  try {
    const { messages, tools } = req.body;

    let response = await openai.chat.completions.create({
      model: CHAT_MODEL,
      messages,
      tools: tools || [],
    });

    const choice = response.choices?.[0];
    res.json({
      content: choice?.message?.content || '',
      tool_calls: choice?.message?.tool_calls || null,
      finish_reason: choice?.finish_reason,
      message: choice?.message,
    });
  } catch (err) {
    console.error('[Chat Tools Continue Error]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Image generation (DALL-E) ────────────────────────────────────────────────

app.post('/api/generate-image', async (req, res) => {
  try {
    const { prompt } = req.body;
    if (!prompt) return res.status(400).json({ error: 'prompt is required' });

    // Use b64_json to get image data directly (avoids Azure blob DNS issues)
    const result = await openai.images.generate({
      model: 'dall-e-3',
      prompt,
      n: 1,
      size: '1024x1024',
      response_format: 'b64_json',
    });

    const b64Data = result.data?.[0]?.b64_json;
    if (!b64Data) return res.status(500).json({ error: 'No image data returned' });

    // Save the image locally
    const imageName = `generated_${Date.now()}.png`;
    const imagePath = path.join(uploadsDir, imageName);
    fs.writeFileSync(imagePath, Buffer.from(b64Data, 'base64'));

    // Return a local URL that the browser can always reach
    const localUrl = `/api/uploads/${imageName}`;
    console.log('[Image Gen] Saved:', imagePath);
    res.json({ url: localUrl, prompt });
  } catch (err) {
    console.error('[Image Gen Error]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── YouTube ──────────────────────────────────────────────────────────────────

registerYouTubeRoutes(app);

// ─────────────────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 3001;

connect()
  .then(() => {
    app.listen(PORT, () => console.log(`Server on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error('MongoDB connection failed:', err.message);
    process.exit(1);
  });

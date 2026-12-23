// A stand-in for Anthropic's API, for trying Settings → AI Document Scanning without a key or a bill.
// Run it, then start the server with ANTHROPIC_BASE_URL=http://localhost:3196 (api-check-claude in
// .claude/launch.json) and save any key without "bad" in it. It lists newer versions of each kind of
// Claude; Opus 5.7 refuses every request, so Opus should settle on 5.6 and say why.
import http from 'node:http';

const PORT = Number(process.env.PORT ?? 3196);
const MODELS = ['Opus 5.7', 'Opus 5.6', 'Sonnet 5.6', 'Fable 5.2', 'Opus 5.5', 'Sonnet 5.5', 'Haiku 5.5'].map((name) => ({
  type: 'model',
  id: `claude-${name.toLowerCase().replace(/[ .]/g, '-')}`,
  display_name: `Claude ${name}`,
  created_at: '2026-12-01T00:00:00Z',
}));

http
  .createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const send = (status, body) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      const fail = (status, type, message) => send(status, { type: 'error', error: { type, message } });
      const { pathname } = new URL(req.url, `http://localhost:${PORT}`);
      if ((req.headers['x-api-key'] ?? req.headers.authorization ?? 'bad').includes('bad')) return fail(401, 'authentication_error', 'invalid x-api-key');
      if (pathname === '/v1/models') return send(200, { data: MODELS, has_more: false, first_id: MODELS[0].id, last_id: MODELS.at(-1).id });
      if (pathname.startsWith('/v1/models/')) {
        const model = MODELS.find((m) => m.id === pathname.split('/').at(-1));
        return model ? send(200, model) : fail(404, 'not_found_error', 'model not found');
      }
      if (pathname !== '/v1/messages') return fail(404, 'not_found_error', 'Not found');
      const { model } = JSON.parse(raw);
      console.log(`Reading with ${model}`);
      if (model === 'claude-opus-5-7') return fail(400, 'invalid_request_error', 'output_config.effort: not supported on this model');
      const reply = {
        date: '2026-03-14',
        payee: 'Sample Supplies Ltd',
        invoiceNumber: 'SAMPLE-1',
        orderNumber: '',
        amazonOrder: false,
        temuOrder: false,
        paymentMethod: 'card',
        lineItems: [{ description: 'Glass beads and postage', amount: '18.00', categoryId: '1' }],
        discounts: [],
        total: '18.00',
      };
      send(200, {
        id: 'msg_fake',
        type: 'message',
        role: 'assistant',
        model,
        content: [{ type: 'text', text: JSON.stringify(reply) }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      });
    });
  })
  .listen(PORT, () => console.log(`Fake Anthropic API on http://localhost:${PORT}`));

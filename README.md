# Véu Relay — servidor de mensagens

Servidor do app **Véu**. Ele é uma "caixa postal": guarda envelopes
**cifrados de ponta a ponta** e entrega quando o app do destinatário pede.
O servidor nunca vê o conteúdo das mensagens nem sabe quem conversa com
quem (o endereço da caixa é o hash do ID do destinatário).

## Rodar localmente

```bash
node server.js            # porta 8080
curl localhost:8080/v1/health
```

Sem dependências — só Node.js 18+.

## Publicar na internet (escolha um)

O app precisa de um endereço **HTTPS** público. Opções simples:

1. **Render** (grátis para testar): New → Web Service → conecte esta pasta
   → Build: *(vazio)* → Start: `node server.js`. O Render dá um endereço
   `https://seu-servico.onrender.com`. Atenção: no plano grátis o serviço
   "dorme" sem uso e demora ~1 min para acordar; os dados somem ao reiniciar.
2. **Railway / Fly.io**: detectam o `Dockerfile` automaticamente.
3. **VPS própria** (Hetzner, Oracle Cloud grátis, etc.):
   `docker build -t veu-relay . && docker run -d -p 8080:8080 -v veu-data:/data veu-relay`
   e coloque um proxy HTTPS na frente (Caddy faz isso sozinho).

## Variáveis de ambiente

| Variável       | Padrão                    | Para quê                          |
|----------------|---------------------------|-----------------------------------|
| `PORT`         | `8080`                    | porta HTTP                        |
| `VEU_DATA`     | `./veu-relay-data.json`   | arquivo onde os envelopes ficam   |
| `VEU_TTL_DAYS` | `7`                       | dias até um envelope expirar      |

## API

- `POST /<topico>` — publica um envelope (corpo em texto, até 64 KB)
- `GET /<topico>/json?poll=1&since=<segundos>` — lê envelopes novos
- `GET /v1/health` — saúde, nº de caixas e envelopes

Limites: 1000 envelopes por caixa, 240 requisições/min por IP.

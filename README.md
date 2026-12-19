# TikTok Live Penalty

Jogo de pênaltis 2D automatizado para LIVE no TikTok. Espectadores entram na fila enviando **presentes** configurados ou **seguindo** a conta; o jogo cobra os pênaltis sozinho, com goleiro controlado por IA, placar, fila, áudio e painel administrativo.

> Estado honesto do projeto: tudo foi testado **offline** (modo de teste, navegador automatizado, 9:16 e 16:9). A ligação com a LIVE real do TikTok **não pôde ser testada aqui** (sem rede/conta). Veja "Integração com o TikTok" e "Limitações".

## Início rápido

```bash
cd tiktok-live-penalty
npm install            # instala o conector do TikTok (opcional p/ testes locais)
cp .env.example .env   # edite ADMIN_TOKEN e TIKTOK_USERNAME
npm start
```

- Jogo (tela pública): `http://localhost:3000/`
- Painel: `http://localhost:3000/admin` (senha = `ADMIN_TOKEN`)
- Sem `npm install` o servidor **também sobe** (WebSocket e HTTP são próprios, zero dependências); só a conexão real com o TikTok exige `tiktok-live-connector`.
- Teste agora: abra o painel → aba **Testes** → clique em qualquer presente. A pré-visualização aparece ao lado.

URLs úteis: `/?layout=portrait` (1080×1920), `/?layout=landscape` (1920×1080), `/?debug=1` (FPS/áudio). Padrão: automático pela proporção da janela.

## Variáveis de ambiente (.env)

| Variável | Uso |
|---|---|
| `ADMIN_TOKEN` | senha do painel (se vazio, o servidor gera uma temporária e imprime no console) |
| `TIKTOK_USERNAME` | @ da conta que faz a LIVE |
| `EULER_API_KEY` | opcional, chave do Euler Stream (limites maiores) |
| `WEBHOOK_SECRET` | opcional, ativa `POST /api/events` para provedores externos |
| `ALLOW_TEST` | `0` bloqueia o modo de teste |
| `PORT`, `HOST`, `TRUST_PROXY` | rede |

Segredos ficam só no servidor: nunca são enviados ao navegador nem gravados em `data/config.json`.

## Integração com o TikTok (o que existe de verdade)

O TikTok **não oferece API pública oficial** para ler presentes/seguidores de uma LIVE pessoal. Este projeto usa a biblioteca **não oficial** [`tiktok-live-connector`](https://www.npmjs.com/package/tiktok-live-connector) (engenharia reversa do protocolo Webcast). Segundo o README da biblioteca:

- é "unofficial, unaffiliated with ByteDance" e **não é uma API pronta para produção**; o TikTok pode quebrá-la sem aviso;
- a conexão precisa de um **servidor de assinatura do Euler Stream** (há limite gratuito da comunidade; uma chave `EULER_API_KEY` aumenta os limites);
- eventos usados: `gift` (nome, id, `repeatCount`, `repeatEnd`, tipo de combo) e `follow`;
- o uso pode ter implicações nos Termos do TikTok; avalie por sua conta e risco.

O que o servidor faz: normaliza os eventos, junta combos (só conta no fim da sequência, ou após 6 s de inatividade), deduplica por ID e envia para a fila. Se a biblioteca faltar ou a conexão cair, o painel mostra o erro e tenta reconectar sozinho (backoff até 60 s; 30 s se a conta estiver offline). Eventos perdidos durante uma queda **não são recuperáveis** (o TikTok não reenvia).

Alternativa: qualquer serviço que consiga chamar `POST /api/events` com `Authorization: Bearer <WEBHOOK_SECRET>` e JSON `{ "id", "type":"gift"|"follow", "user":{"uniqueId","nickname","avatarUrl"}, "gift":{"id","name","count"} }`.

Eventos do **modo de teste** são sempre marcados `simulated` e aparecem com a etiqueta **TESTE** no jogo e **SIMULADO** no painel.

Presentes: o casamento é por **nome** (sem diferenciar maiúsculas) ou **ID**. Os 10 iniciais usam nomes em inglês; se o seu TikTok exibir outro nome, o presente chega na lista "Presentes recebidos sem configuração" (aba Conexão) e você o liga com um clique em **mapear**.

## Hospedagem com HTTPS

O TikTok LIVE Studio precisa de um link `https://`. Opções:

1. **VPS + Caddy** (mais simples): `caddy reverse-proxy --from jogo.seudominio.com --to localhost:3000`, com `TRUST_PROXY=1`. HTTPS e WebSocket (`wss`) funcionam automaticamente. Mantenha o Node rodando com `pm2 start server/index.js --name penalty` ou systemd.
2. **Cloudflare Tunnel** (sem abrir portas): `cloudflared tunnel --url http://localhost:3000` gera um `https://...trycloudflare.com` (para uso fixo, crie um túnel nomeado).
3. **PaaS** (Render, Railway, Fly): serviço Node com `npm start`; configure as variáveis. Escolha plano que **não durma** e com disco persistente para `data/`.

Depois de subir, abra `https://SEU-LINK/admin`, entre com o token e confira "TikTok: connected".

## Adicionar no TikTok LIVE Studio

No TikTok LIVE Studio (PC): Editor de cena → **+ Adicionar fonte** → **Link** → cole `https://SEU-LINK/` → escolha resolução (vertical 1080×1920) → Pré-visualizar. Segundo um guia de terceiros, a fonte vale para as cenas horizontal e vertical. Disponibilidade depende da versão/elegibilidade da sua conta; não consegui confirmar requisitos oficiais. O link só **exibe** o jogo; presentes chegam pelo servidor.

Áudio: normalmente toca sem clique na fonte do Studio. Se ficar mudo, abra o link em um navegador e clique uma vez, ou use **Ativar áudio** no painel (libera a pré-visualização e os testes). O áudio de cada página só é liberado por gesto do usuário (regra dos navegadores).

## Como o jogo decide (IA)

Não é aprendizado de máquina; é um modelo de decisão no servidor (`server/ai.js`):
1. Sorteia o resultado (gol/defesa/trave/fora) com pesos do painel, multiplicados por dificuldade (5 níveis), bônus do presente e proteção anti-sequência, usando `crypto.randomInt`.
2. Escolhe alvo e tipo de chute (rasteiro, colocado, forte, alto, canto, cavadinha, efeito).
3. O goleiro "lê" o chute: direção, tempo de reação e alcance; em gols vai ao lado errado, fica parado ou chega tarde; defesas são simples (agarra) ou difíceis (espalma).
O navegador só anima o plano; a física visual (voo, curva, rotação, rede, trave) é do front-end.

## Estrutura

```
server/    index.js (HTTP+WS) · engine.js (fila, dedup, estatísticas, estado) · ai.js · config.js
           wsLite.js (WebSocket sem dependências) · avatarProxy.js · logger.js
           providers/tiktok.js (real) · providers/mock.js (teste)
public/    index.html (jogo) · js/{util,audio,avatars,view,actors,fx,hud,director,net,main}.js
           admin/ (painel) · assets/audio/ (os 18 WAV fornecidos)
data/      config.json e state.json (criados em execução; fila e placar sobrevivem a reinício)
```

Sequências por presente em `public/js/director.js` (`SEQ.rose`, `SEQ.galaxy`, `SEQ.gg`, ...). Mapa de sons em `public/js/audio.js`.

## Presentes (cada um com sequência própria)

Rose normal · Heart Me (gesto de coração, corrida controlada, chute colocado) · TikTok (entrada rápida, chute forte com linhas de velocidade) · Finger Heart (gesto antes e comemoração própria) · Doughnut (óculos, rosquinhas, corrida em slalom, efeito) · Hand Heart (queda do céu, coração gigante) · Galaxy (transição de céu, entrada cinematográfica, condução, embaixadinhas, câmera lenta, bola cósmica, "GOL GALÁCTICO") · Mini Lion / Lion (juba, impacto, rugido; Lion com condução técnica, rastro dourado e comemoração longa) · GG (tiki-taka com 3 auxiliares e finalização de primeira). Cada presente pode ser desativado ou reconfigurado no painel.

## Fila, robustez

Fila ordenada, uma cobrança por vez; IDs únicos + deduplicação (6000 IDs); combos tratados; seguidor entra uma vez por sessão (configurável); estado salvo em disco (a cobrança interrompida volta ao início da fila); navegador reconecta sozinho e retoma a cobrança; watchdog de 100 s; pausa mantém a fila; sem espectador (jogo fechado), a fila espera. Exceções não derrubam o servidor.

## Testes feitos

Navegador automatizado: 10 sequências de presente + seguidor em 9:16 e 16:9, sem erros no console; painel (login, bloqueio de token inválido, edição, teste, 18 áudios carregados); servidor: dedup, combos, webhook com/sem senha, anti-SSRF do proxy de avatar, path traversal, persistência após reinício, 12 eventos simultâneos sem perda.

## Limitações conhecidas

- **Não testado com uma LIVE real** (ver acima). Nomes/IDs de presentes e campos do conector podem exigir ajuste fino em `providers/tiktok.js`.
- **Phaser não foi usado**: o ambiente de desenvolvimento não tinha acesso ao npm. O jogo usa um motor Canvas 2D próprio (vetor, sem spritesheets; personagens articulados desenhados por código, pré-renderização do cenário e pool de partículas limitado a 380).
- Fotos de perfil: só testado com avatar alternativo (sem URL real). O proxy aceita apenas domínios de CDN do TikTok.
- Sem som específico de trave: reutiliza `goalkeeper_save` e `ball_kick` com tom alterado.
- Desempenho medido só em Chromium sem GPU (~50–60 FPS). Teste no seu PC com `/?debug=1`.
- Personagens vistos de trás (câmera atrás do batedor); a foto é a cabeça, estilo "bobblehead".

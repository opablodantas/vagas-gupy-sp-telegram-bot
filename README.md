
# 🤖 São Paulo Jobs Scout — Bot de Monitoramento Gupy no Telegram

[![Python Version](https://img.shields.io/badge/python-3.8%2B-blue)](https://www.python.org/)
[![Status](https://img.shields.io/badge/status-24%2F7%20online-brightgreen)](https://t.me/vagasgupysp)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## 🎯 O que é isso?

Um **robô de caça** que varre silenciosamente a plataforma Gupy em busca de oportunidades no estado de **São Paulo** e as entrega fresquinhas no Telegram, sem há necessidade do usuário ficar recarregando páginas o dia todo.

O bot foi projetado para rodar **24 horas por dia**, verificar novas vagas a cada 5 minutos. Quando encontra algo novo, *katchau!*, as informações da vaga são enviadas diretamente para o grupo.

---

## 📱 Veja funcionando ao vivo

👉 **[Grupo Telegram: Vagas Gupy | São Paulo](https://web.telegram.org/k/#@vagasgupysp)**

Lá o robô está ativo 24/7. Entre, veja o formato das mensagens e acompanhe as oportunidades em tempo real.

---

## 🌐 Site: vagas-gupy.vercel.app (novo)

Além do Telegram, as vagas agora alimentam um site com filtros por cargo, estado, cidade, data de criação e modelo de trabalho, cards das vagas mais recentes e aviso de "novas vagas" em tempo real.

```
Gupy (API) ──> bot (app.py, GitHub Actions) ──> Supabase (tabela vagas) ──> site Next.js (Vercel)
                         └──> Telegram
```

- **Banco:** Supabase (plano gratuito). A tabela `vagas` substitui o SQLite: evita vagas repetidas e é lida pelo site.
- **Limpeza automática:** um job diário (`pg_cron`, 03h de Brasília) apaga vagas publicadas há mais de 30 dias.
- **Intervalo da consulta:** `INTERVALO_MINUTOS` no `.env` (padrão 5).
- **Abrangência:** o bot coleta vagas de **todos os estados** para o site (`ESTADO_BUSCA` vazio) e envia ao Telegram só as de `ESTADO_TELEGRAM` (padrão: São Paulo).
- **Telegram opcional:** sem `TELEGRAM_TOKEN`/`CHAT_ID_GRUPO`, o bot só alimenta o site.
- **Site:** pasta `site/` (Next.js). Variáveis na Vercel: `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (chave pública, somente leitura).

### 📊 Logs para análise

| Onde | O que registra |
|---|---|
| `logs/bot.log` (na VM) | Log detalhado do bot, com rotação automática (5 arquivos de 5 MB) |
| Tabela `coletor_execucoes` | Um registro por ciclo: duração, páginas, vagas lidas e novas, envios ao Telegram, status e erro |
| Tabela `eventos` | Uso anônimo do site: visitas, consultas (filtros e total de resultados), cliques em vagas, "mostrar novas vagas" e erros. Sem nome, e-mail ou IP |

Visões prontas no Supabase (SQL Editor): `v_uso_diario`, `v_termos_buscados`, `v_filtros_usados` e `v_coletor_saude`. Exemplo: `select * from v_termos_buscados where sem_resultado > 0;` mostra o que as pessoas procuram e não encontram. Logs com mais de 90 dias são apagados automaticamente.

> Primeira execução: com o banco vazio, o bot faz uma **carga inicial** das vagas dos últimos 30 dias de todo o Brasil **sem enviar nada ao Telegram** (pode levar alguns minutos). Depois disso, só as vagas novas vão para o grupo.

> Endpoint: o bot usa a API pública do portal (`https://portal.gupy.io/api/job-search/jobs`). A antiga (`employability-portal.gupy.io/api/v1/jobs`) foi desativada pela Gupy.

### ☁️ Onde o bot roda: GitHub Actions (grátis, sem servidor)

O workflow **Coletar vagas** (`.github/workflows/coletar-vagas.yml`) roda `python app.py --uma-vez` a cada 5 minutos. Não precisa de computador nem VM ligada.

Para ativar, crie os segredos do repositório em **Settings › Secrets and variables › Actions › New repository secret**:

| Segredo | Onde pegar |
|---|---|
| `SUPABASE_SECRET_KEY` | Supabase › Project Settings › API Keys › Secret key (`sb_secret_...`) |
| `TELEGRAM_TOKEN` | @BotFather no Telegram › /mybots › seu bot › API Token |
| `CHAT_ID_GRUPO` *(opcional)* | Padrão `@vagasgupysp`. Só crie se o grupo usar outro identificador |

Depois, em **Actions › Coletar vagas › Run workflow**, rode uma vez para fazer a carga inicial. Os logs de cada execução ficam na aba **Actions** e na tabela `coletor_execucoes`.

> Sem `SUPABASE_SECRET_KEY`, o workflow só registra "coleta pulada". O GitHub pode atrasar execuções agendadas em alguns minutos nos horários de pico.

<details><summary>Alternativa: rodar em uma VM própria (loop contínuo)</summary>

```bash
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # preencha as chaves
sudo cp deploy/vagas-gupy.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now vagas-gupy
```
Não rode a VM e o GitHub Actions ao mesmo tempo, ou as vagas chegam em dobro no Telegram.
</details>

---

## 🧠 Como funciona — sem firula

Diferente de bots que abrem navegador e consomem memória, este aqui foi pensado e projetado para:

- **Interceptar a API oculta** da Gupy (a mesma que o site usa)
- **Consomir JSON puro** — rápido e leve
- **Usar Supabase (Postgres)** como memória de elefante: nunca repete a mesma vaga
- **Traduzir automaticamente** dados UTC para horário de Brasília
- **Converte termos técnicos** (remote → Remoto, on-site → Presencial)

Ou seja: você recebe a vaga formatada, bonita e no fuso certo, sem duplicação.

---

## 🧩 O que ele entrega no Telegram?

Abaixo está um exemplo de como cada mensagem de uma nova vaga é enviada pelo bot, assim contendo as seguintes informações:

```
🎯 VAGA GUPY - SÃO PAULO!

💼 Vaga: Analista de Dados Pleno
🏢 Empresa: Nubank
📍 Local: São Paulo - SP
💻 Modelo: Híbrido
📄 Tipo: Efetivo
♿ PCD: Não informado
📅 Data: 15/05/2026 às 14:32

🔗 Clique aqui para se candidatar
```

Tudo com **links diretos** e formatação limpa para mobile e pra ser prático.

---

## 🛡️ Diferenciais técnicos (a parte que interessa pra quem programa)

| Característica | Abordagem aqui | Abordagem comum |
|----------------|----------------|------------------|
| Extração | API direct (requests) | Selenium (navegador) |
| Consumo RAM | ~50MB | 500MB+ |
| Velocidade por vaga | < 0.5s | 3-5s |
| Controle de duplicatas | SQLite persistente | Memória volátil |
| Execução contínua | Loop com signal handler | Cron job / agendador |

**Tratamento de interrupção incluso**: se o bot for parado de propósito (Ctrl+C) ou por alguma problema na aplicação, ele avisa o grupo que entrou em manutenção e avisa quando voltar.

---

## 🚀 Instalação em 4 passos

### 1. Clone o repositório
```bash
git clone https://github.com/opablodantas/vagas-gupy-sp-telegram-bot
cd vagas-gupy-sp-telegram-bot
```

### 2. Ambiente virtual e dependências
```bash
python -m venv venv
source venv/bin/activate  # ou venv\Scripts\activate no Windows
pip install -r requirements.txt
```

### 3. Configure o `.env` (modelo em `.env.example`)
```env
SUPABASE_URL=https://seu-projeto.supabase.co
SUPABASE_SECRET_KEY=sua_chave_secreta
INTERVALO_MINUTOS=5
TELEGRAM_TOKEN=seu_token_aqui
CHAT_ID_GRUPO=numero_do_grupo_aqui
```

### 4. Rode
```bash
python app.py
```

Pronto. Ele vai começar a varrer e enviar vagas.

---

## ⚙️ Quer mudar para outro estado? Fácil

No `.env`, ajuste `ESTADO_BUSCA` e `NOME_FILTRO`:

```env
ESTADO_TELEGRAM=Rio Grande do Sul   # estado das vagas enviadas ao grupo
ESTADO_BUSCA=                       # vazio = site com todos os estados
```


## 🔄 Execução contínua vs. Agendada

Este código foi modificado para rodar **em loop infinito**, diferente do original que rodava uma vez e parava.

- **Loop padrão**: verifica a cada 5 minutos
- **Para parar**: `Ctrl+C` (ele avisa o grupo antes de sair)
- **Para rodar em segundo plano** (Linux/macOS): `nohup python app.py &`
- **Para Windows**: pode usar Task Scheduler ou manter o terminal aberto

Se quiser o comportamento original (uma execução e para), basta remover o `while` do `main()`.

---

## 📁 Estrutura do projeto

```
.
├── app.py               # Bot: coleta na Gupy, grava no Supabase e envia no Telegram
├── deploy/              # Serviço systemd para rodar 24h na VM
├── site/                # Site Next.js (Vercel)
├── .env                 # Suas credenciais (não comitar!)
├── requirements.txt     # Dependências
└── README.md            # Este arquivo
```

---

## 🙏 Créditos e inspiração

Este projeto foi **fortemente inspirado** no trabalho original do **[Lucas Nunes](https://github.com/lucasnunestrabalho99-sudo)** e seu repositório:

🔗 **[telegram-vagas-gupy-bot](https://github.com/lucasnunestrabalho99-sudo/telegram-vagas-gupy-bot/tree/main)**

O código original cobria vagas para **Rio de Janeiro + Home Office** com uma execução única.  
A versão que você está vendo agora:

- Adaptou para **apenas São Paulo** (state filter)
- Adicionou **execução contínua** (loop de 5 minutos)
- Incluiu **avisos de manutenção** (start/stop no Telegram)
- Manteve o core de API + SQLite intacto

**Todo respeito ao trabalho original.** Se você quer ver a implementação base ou entender como funciona a interceptação da API da Gupy, o repositório do Lucas é o melhor ponto de partida.

---

## 📄 Licença

MIT — Use, modifique, compartilhe. Só não esquece de dar os créditos, combinado?

---

**Grupo ao vivo:** [@vagasgupysp](https://web.telegram.org/k/#@vagasgupysp)

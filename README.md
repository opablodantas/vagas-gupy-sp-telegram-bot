
# 🤖 São Paulo Jobs Scout — Bot de Monitoramento Gupy no Telegram

[![Python Version](https://img.shields.io/badge/python-3.10%2B-blue)](https://www.python.org/)
[![CI](https://github.com/opablodantas/vagas-gupy-sp-telegram-bot/actions/workflows/ci.yml/badge.svg)](https://github.com/opablodantas/vagas-gupy-sp-telegram-bot/actions/workflows/ci.yml)
[![Status](https://img.shields.io/badge/status-24%2F7%20online-brightgreen)](https://t.me/vagasgupysp)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## 🎯 O que é isso?

Um **robô de caça** que varre silenciosamente a plataforma Gupy em busca de oportunidades no estado de **São Paulo** e as entrega fresquinhas no Telegram, sem há necessidade do usuário ficar recarregando páginas o dia todo.

O bot roda sozinho no **GitHub Actions** a cada 10 minutos, sem precisar de um computador ligado (ou em loop no seu computador, se preferir). Quando encontra algo novo, *katchau!*, as informações da vaga são enviadas diretamente para o grupo.

---

## 📱 Veja funcionando ao vivo

👉 **[Grupo Telegram: Vagas Gupy | São Paulo](https://t.me/vagasgupysp)**

Lá o robô está ativo 24/7. Entre, veja o formato das mensagens e acompanhe as oportunidades em tempo real.

---

## 🧠 Como funciona — sem firula

Diferente de bots que abrem navegador e consomem memória, este aqui foi pensado e projetado para:

- **Consultar a mesma API que o portal da Gupy usa** (`portal.gupy.io/api/job-search/jobs`)
- **Consomir JSON puro** — rápido e leve
- **Guardar as vagas já enviadas** (SQLite no computador ou Supabase na nuvem): nunca repete a mesma vaga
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

## 🛡️ Diferenciais técnicos

| Característica | Como funciona aqui |
|----------------|--------------------|
| Extração | Chamadas diretas à API do portal (`requests`), sem abrir navegador |
| Duplicatas | Cada vaga é registrada **só depois** que o Telegram confirma o envio |
| Limite do Telegram | Até ~17 mensagens por minuto e espera automática quando o Telegram pede (HTTP 429) |
| Primeira execução | Com a memória vazia, registra as vagas atuais **sem enviar**, para não lotar o grupo |
| Mudança na API | Erro claro (`ErroGupy`) e execução marcada como falha no GitHub, que avisa por e-mail |
| Qualidade | Testes automatizados (`pytest`) e lint (`ruff`) rodando em todo PR |

---

## ☁️ Rodar sem computador ligado (GitHub Actions + Supabase)

O workflow `.github/workflows/buscar-vagas.yml` roda `python app.py --uma-vez` a cada 10 minutos.
Como cada execução começa do zero, a memória das vagas enviadas fica no **Supabase** (tabela `vagas_enviadas`).

1. **Supabase:** a tabela já foi criada no projeto. Em *Project Settings → API Keys*, copie a **URL do projeto** e uma **secret key** (`sb_secret_...`).
2. **GitHub:** em *Settings → Secrets and variables → Actions → New repository secret*, crie:

| Segredo | Valor |
|---------|-------|
| `TELEGRAM_TOKEN` | Token do bot (BotFather) |
| `CHAT_ID_GRUPO` | ID do grupo (ex.: `-100...`) |
| `SUPABASE_URL` | `https://<projeto>.supabase.co` |
| `SUPABASE_SECRET_KEY` | A secret key do Supabase |

3. Na aba **Actions**, abra *Buscar vagas* e clique em **Run workflow** para testar na hora.
4. **Desligue o bot do seu computador** depois disso, para os dois não enviarem as mesmas vagas.

Sem os segredos configurados, o workflow apenas pula a busca (não dá erro).

> A primeira execução na nuvem só registra as vagas atuais. As vagas novas começam a chegar a partir da segunda.
> O GitHub desativa workflows agendados em repositórios sem nenhum commit por 60 dias: basta reativar na aba Actions.

---

## 💻 Rodar no seu computador

```bash
git clone https://github.com/opablodantas/vagas-gupy-sp-telegram-bot
cd vagas-gupy-sp-telegram-bot
python -m venv venv
source venv/bin/activate        # no Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env            # e preencha TELEGRAM_TOKEN e CHAT_ID_GRUPO
python app.py                   # loop a cada 5 minutos (Ctrl+C para parar)
python app.py --uma-vez         # uma busca e termina
```

Sem as variáveis do Supabase no `.env`, o bot usa o arquivo local `vagas_gupy.db`. Um `vagas_gupy.db` de versões anteriores continua valendo.

---

## ⚙️ Quer mudar ou adicionar estados?

Em `app.py`, edite a lista `REGIOES`. Cada região pode ir para um grupo diferente:

```python
REGIOES = [
    Regiao(nome="SÃO PAULO", estado="São Paulo", variavel_chat="CHAT_ID_GRUPO"),
    Regiao(nome="RIO DE JANEIRO", estado="Rio de Janeiro", variavel_chat="CHAT_ID_RJ"),
]
```

---

## 🧪 Testes

```bash
pip install -r requirements-dev.txt
pytest -q          # testes (sem acessar a internet)
ruff check .       # lint
```

---

## 📁 Estrutura do projeto

```
.
├── app.py                 # Orquestra a busca: regiões, modos loop e --uma-vez
├── gupy.py                # Consulta a API da Gupy e monta a mensagem
├── envio_telegram.py      # Envio para o Telegram com limite de mensagens
├── armazenamento.py       # Memória das vagas: SQLite (local) ou Supabase (nuvem)
├── tests/                 # Testes automatizados
├── .github/workflows/     # CI e busca agendada
├── requirements.txt       # Dependências
├── requirements-dev.txt   # Dependências de desenvolvimento (pytest, ruff)
└── .env.example           # Modelo das variáveis de ambiente
```

---

## 🙏 Créditos e inspiração

Este projeto foi **fortemente inspirado** no trabalho original do **[Lucas Nunes](https://github.com/lucasnunestrabalho99-sudo)** e seu repositório:

🔗 **[telegram-vagas-gupy-bot](https://github.com/lucasnunestrabalho99-sudo/telegram-vagas-gupy-bot/tree/main)**

O código original cobria vagas para **Rio de Janeiro + Home Office** com uma execução única.  
A versão que você está vendo agora:

- Adaptou para **apenas São Paulo** (state filter)
- Adicionou **execução contínua** (loop de 5 minutos) e **execução agendada no GitHub Actions**
- Incluiu **avisos de manutenção** (start/stop no Telegram)
- Migrou para a **nova API da Gupy** (dez/2026) e adicionou memória no Supabase, testes e CI

**Todo respeito ao trabalho original.** Se você quer ver a implementação base ou entender como funciona a interceptação da API da Gupy, o repositório do Lucas é o melhor ponto de partida.

---

## 📄 Licença

MIT — Use, modifique, compartilhe. Só não esquece de dar os créditos, combinado?

---

**Grupo ao vivo:** [@vagasgupysp](https://t.me/vagasgupysp)

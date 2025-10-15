import puppeteer from "puppeteer";
import TelegramBot from "node-telegram-bot-api";
import fs from "fs";
import dotenv from "dotenv";

dotenv.config();

const TOKEN = process.env.TOKEN;
const CHAT_ID = process.env.CHAT_ID;
const URL = "https://betesporte.bet.br/sports/desktop/sport-league/999/4200000001";
const CASA = "BetEsporte";
const SAVE_FILE = "./super_odds_cache.json";

// Apenas mercados de Mais/Menos de gols
const MERCADOS_DESEJADOS = ["mais de gols", "menos de gols"];

const bot = new TelegramBot(TOKEN);

// Cache de odds já enviadas
let lastOdds = fs.existsSync(SAVE_FILE) ? JSON.parse(fs.readFileSync(SAVE_FILE, "utf-8")) : {};
let enviadoPrimeiraExecucaoHoje = false;
let ultimoDia = new Date().toDateString();

// Mensagem inicial
bot.sendMessage(CHAT_ID, "✅ Bot de Super Odds iniciado e funcionando!").catch(err => console.error(err));

// Função sleep para esperar carregamento
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Função para formatar mercado corretamente
function formatarMercado(texto) {
  const lower = texto.toLowerCase();

  // Apenas Mais/Menos de Gols
  if ((lower.includes("mais") && lower.includes("gol")) ||
      (lower.includes("menos") && lower.includes("gol"))) {
    const match = texto.match(/(\d+(\.\d+)?)/);
    const gols = match ? match[0] : "?";
    return `${lower.includes("mais") ? "⚽ Mais" : "⚽ Menos"} de ${gols} Gols`;
  }

  return null; // ignora outros mercados
}

// Função para extrair Time A e Time B quando possível
function extrairTimes(texto) {
  const lower = texto.toLowerCase();
  if (lower.includes("mais") || lower.includes("menos")) {
    const match = texto.match(/([A-ZÁ-Ú][a-zA-ZÁ-Úá-ú ]+)/g);
    if (match && match.length >= 2) {
      return { timeA: match[0].trim(), timeB: match[1].trim() };
    }
  }
  return { timeA: texto, timeB: "" };
}

// --- Enviar mensagem ---
async function enviarMensagem(tipo, timeA, timeB, horario, mercado, odd) {
  const msg =
    `*${tipo}*\n\n` +
    `🏠 *Casa:* [${CASA}](${URL})\n\n` +
    `🆚 *Jogo:* ${timeA}${timeB ? " x " + timeB : ""}\n\n` +
    `⏰ *Horário:* ${horario || "N/A"}\n\n` +
    `🎲 *Mercado:* ${mercado}\n\n` +
    `💰 *Cotação:* ${odd}`;

  try {
    await bot.sendMessage(CHAT_ID, msg, { parse_mode: "Markdown" });
    console.log(`[${tipo}] ${timeA}${timeB ? " x " + timeB : ""} (${mercado}) - ${odd}`);
  } catch (err) {
    console.error("❌ Erro ao enviar mensagem:", err.message);
  }
}

// --- Verificar Super Odds ---
async function verificarSuperOdds(page) {
  await page.goto(URL, { waitUntil: "networkidle2" });
  await sleep(8000); // espera 8s para carregamento

  const odds = await page.evaluate(() => {
    const resultados = [];
    const jogos = document.querySelectorAll(".countryCard-game");

    jogos.forEach(jogo => {
      const tituloEl = jogo.querySelector(".countryCard-game-teams .name");
      const titulo = tituloEl ? tituloEl.innerText.trim() : "N/A";

      const horarioEl = jogo.querySelector(".countryCard-game-date-time");
      const horario = horarioEl ? horarioEl.innerText.trim() : "N/A";

      const oddsEls = jogo.querySelectorAll(".countryCard-game-odds .oddValue");
      oddsEls.forEach(oddEl => {
        const odd = oddEl.innerText.trim();
        resultados.push({ titulo, horario, odd });
      });
    });

    return resultados;
  });

  for (const o of odds) {
    const mercadoFormatado = formatarMercado(o.titulo);
    if (!mercadoFormatado) continue; // ignora outros mercados

    const { timeA, timeB } = extrairTimes(o.titulo);
    const chave = `${o.titulo} ${o.horario}`;

    // ✅ Envio inicial do dia
    if (!enviadoPrimeiraExecucaoHoje) {
      await enviarMensagem("🆕 ABERTURA DE ODD", timeA, timeB, o.horario, mercadoFormatado, o.odd);
    }
    // 🔁 Mudança de odd existente
    else if (lastOdds[chave] && lastOdds[chave] !== o.odd) {
      await enviarMensagem("🔁 MUDANÇA DE ODD", timeA, timeB, o.horario, mercadoFormatado, o.odd);
    }
    // ✅ Novas odds após envio inicial
    else if (!lastOdds[chave]) {
      await enviarMensagem("🆕 NOVA ODD", timeA, timeB, o.horario, mercadoFormatado, o.odd);
    }

    lastOdds[chave] = o.odd;
  }

  fs.writeFileSync(SAVE_FILE, JSON.stringify(lastOdds, null, 2), "utf-8");
  enviadoPrimeiraExecucaoHoje = true;
}

// --- Loop principal ---
async function main() {
  console.log("🔄 Bot de Super Odds iniciado...");
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage();

  while (true) {
    try {
      const hoje = new Date().toDateString();

      if (ultimoDia !== hoje) {
        enviadoPrimeiraExecucaoHoje = false;
        ultimoDia = hoje;
      }

      await verificarSuperOdds(page);
    } catch (err) {
      console.error("Erro ao verificar Super Odds:", err.message);
    }

    await new Promise(r => setTimeout(r, 60000));
  }
}

process.on("unhandledRejection", err => console.error("⚠️ Erro não tratado:", err));

main().catch(console.error);

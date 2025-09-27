import "dotenv/config";
import {
  Client,
  GatewayIntentBits,
  Partials,
  Events,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  MessageFlags, // ← para respuestas efímeras modernas
} from "discord.js";
import { fileURLToPath } from "url";
import { dirname, resolve } from "path";
import { readFileSync } from "fs";
import { chatWithAI } from "./src/openai.js";
import { searchGif, randomGif } from "./src/gif-handler.js";
import { createMusicController } from "./src/music.js";

// ---------- util de paths ----------
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const PATH = (p) => resolve(__dirname, p);

function loadJSON(rel, fb = {}) {
  try {
    return JSON.parse(readFileSync(PATH(rel), "utf8"));
  } catch {
    return fb;
  }
}

// ---------- datos ----------
const profile = loadJSON("./data/profile.json", {
  name: "Fernando Romera",
  birthday: "2004-01-16",
  bio: "Soy Fernando Romera, actualmente estudiando Ingeniería en Informática, me gusta mucho la velocidad y no puede faltarme el gimnasio en mi día a día.",
});
const qaPairs = loadJSON("./data/qa.json", {
  triggers: [
    {
      keywords: ["hola", "buenas", "hello", "holis"],
      reply: "¡Hola! ¿Cómo va, che?",
      gifQuery: "hello",
    },
    {
      keywords: ["gracias", "thank you"],
      reply: "¡De nada! ✌️",
      gifQuery: "thanks",
    },
    {
      keywords: ["adios", "chau", "nos vemos"],
      reply: "¡Nos vemos!",
      gifQuery: "goodbye",
    },
  ],
});
const config = loadJSON("./data/config.json", {
  defaultVolume: 0.3,
  autoGifReplies: true,
});

// ---------- env ----------
const TOKEN = process.env.DISCORD_TOKEN;
const GUILD_ID = process.env.GUILD_ID;
if (!TOKEN) {
  console.error("Falta DISCORD_TOKEN en .env");
  process.exit(1);
}

// ---------- cliente ----------
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
  ],
  partials: [Partials.Channel],
});

// ---------- helpers ----------
function calcAge(birthdayISO) {
  const b = new Date(birthdayISO),
    t = new Date();
  let age = t.getFullYear() - b.getFullYear();
  const m = t.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && t.getDate() < b.getDate())) age--;
  return age;
}
function daysUntilNextBirthday(birthdayISO) {
  const t = new Date(),
    b = new Date(birthdayISO);
  const year =
    t.getMonth() > b.getMonth() ||
    (t.getMonth() === b.getMonth() && t.getDate() > b.getDate())
      ? t.getFullYear() + 1
      : t.getFullYear();
  const next = new Date(year, b.getMonth(), b.getDate());
  const diff = next - new Date(t.getFullYear(), t.getMonth(), t.getDate());
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}
// detectar si el mensaje es sobre Fernando explícitamente
function isAboutFernando(text) {
  if (!text) return false;
  const t = text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
  const keys = [
    "fernando",
    "romera",
    "fer romera",
    "quien es fernando",
    "sobre vos",
    "tu bio",
    "tu cumple",
    "cumpleanos",
    "cumpleaños",
    "gimnasio",
    "velocidad",
  ];
  return keys.some((k) => t.includes(k));
}

// ---------- slash commands ----------
const commands = [
  new SlashCommandBuilder()
    .setName("perfil")
    .setDescription("Muestra el perfil de Fernando."),
  new SlashCommandBuilder()
    .setName("cumple")
    .setDescription("Info del cumpleaños y cuenta regresiva."),
  new SlashCommandBuilder()
    .setName("chat")
    .setDescription("Habla con IA.")
    .addStringOption((o) =>
      o.setName("mensaje").setDescription("Tu mensaje").setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("gif")
    .setDescription("Busca un GIF en Tenor.")
    .addStringOption((o) =>
      o.setName("busqueda").setDescription("Texto a buscar").setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("gif-random")
    .setDescription("GIF aleatorio por categoría")
    .addStringOption((o) =>
      o
        .setName("categoria")
        .setDescription("Ej: cats, gym, racing")
        .setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("play")
    .setDescription("Reproduce audio de YouTube por URL")
    .addStringOption((o) =>
      o.setName("url").setDescription("URL de YouTube").setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("skip")
    .setDescription("Salta la canción actual"),
  new SlashCommandBuilder()
    .setName("stop")
    .setDescription("Detiene la música y sale del canal"),
  new SlashCommandBuilder()
    .setName("queue")
    .setDescription("Muestra la cola de canciones"),
  new SlashCommandBuilder()
    .setName("ai-status")
    .setDescription("Muestra qué IA está usando el bot actualmente"),
].map((c) => c.toJSON());

async function deployCommands() {
  if (!GUILD_ID) {
    console.warn("No hay GUILD_ID; se omite deploy de slash commands.");
    return;
  }
  const rest = new REST({ version: "10" }).setToken(TOKEN);
  const appId =
    client.application?.id ?? (await client.application?.fetch())?.id;
  await rest.put(Routes.applicationGuildCommands(appId, GUILD_ID), {
    body: commands,
  });
  console.log("Slash commands desplegados.");
}

// ---------- música ----------
const music = createMusicController({ defaultVolume: config.defaultVolume });

// ---------- ready ----------
client.once(Events.ClientReady, async (c) => {
  console.log(`✅ Logueado como ${c.user.tag}`);
  try {
    await deployCommands();
  } catch (e) {
    console.error("Deploy error:", e);
  }
});

// ---------- interacciones ----------
client.on(Events.InteractionCreate, async (i) => {
  if (!i.isChatInputCommand()) return;
  const { commandName } = i;
  try {
    if (commandName === "perfil") {
      const age = calcAge(profile.birthday);
      const embed = new EmbedBuilder()
        .setTitle("Perfil — Fernando Romera")
        .addFields(
          { name: "Nombre", value: profile.name, inline: true },
          { name: "Edad", value: String(age), inline: true },
          {
            name: "Cumpleaños",
            value: new Date(profile.birthday).toLocaleDateString("es-AR"),
            inline: true,
          }
        )
        .setDescription(profile.bio)
        .setColor(0x00aeef);
      if (profile.image) embed.setImage(profile.image); // imagen grande al final
      await i.reply({ embeds: [embed] });
    } else if (commandName === "cumple") {
      const age = calcAge(profile.birthday);
      const days = daysUntilNextBirthday(profile.birthday);
      await i.reply(
        `🎂 Cumpleaños: **${new Date(profile.birthday).toLocaleDateString(
          "es-AR"
        )}**\nEdad actual: **${age}**\nFaltan **${days}** día(s).`
      );
    } else if (commandName === "ai-status") {
      const usingOpenAI = !!process.env.OPENAI_API_KEY;
      const model = usingOpenAI
        ? "OpenAI (gpt-4o-mini)"
        : `Ollama (${process.env.OLLAMA_MODEL || "desconocido"})`;
      await i.reply({
        embeds: [
          {
            color: 0x5865f2,
            title: "🤖 Estado de la IA",
            description: `Actualmente estoy usando: **${model}**`,
          },
        ],
      });
    } else if (commandName === "chat") {
      const message = i.options.getString("mensaje", true);
      const about = isAboutFernando(message);

      await i.deferReply();

      const soft = setTimeout(() => {
        try {
          i.editReply("🧠 Estoy pensando… dame un segundo 🤔");
        } catch {}
      }, 8000);

      try {
        const answer = await chatWithAI(message, profile, {
          aboutFernando: about,
        });
        clearTimeout(soft);
        await i.editReply(answer || "No tengo respuesta ahora mismo.");
      } catch (e) {
        clearTimeout(soft);
        console.error("[/chat ERROR]", e);
        await i.editReply("No pude conectar con la IA ahora mismo 😵‍💫");
      }
    } else if (commandName === "gif") {
      const q = i.options.getString("busqueda", true);
      const url = await searchGif(q);
      await i.reply(url ?? "No pude traer un GIF ahora mismo 😅");
    } else if (commandName === "gif-random") {
      const cat = i.options.getString("categoria", true);
      const url = await randomGif(cat);
      await i.reply(url ?? "No pude traer un GIF ahora mismo 😅");
    } else if (commandName === "play") {
      const url = i.options.getString("url", true);
      const member = await i.guild.members.fetch(i.user.id);
      const channel = member.voice.channel;
      if (!channel) {
        return i.reply({
          content: "Debes estar en un canal de voz.",
          flags: MessageFlags.Ephemeral,
        });
      }
      await i.deferReply();
      const res = await music.play(i.guild.id, channel, url, i.user);
      await i.editReply(res.message);
    } else if (commandName === "skip") {
      const res = music.skip(i.guild.id);
      await i.reply(res.message);
    } else if (commandName === "stop") {
      const res = music.stop(i.guild.id);
      await i.reply(res.message);
    } else if (commandName === "queue") {
      const q = music.getQueue(i.guild.id);
      if (!q || q.tracks.length === 0) return i.reply("La cola está vacía.");
      const list = q.tracks
        .map(
          (t, idx) =>
            `${idx === 0 ? "▶️" : `${idx}.`} ${t.title ?? t.url} — <@${
              t.requestedBy.id
            }>`
        )
        .join("\n");
      await i.reply(list.slice(0, 1900));
    }
  } catch (err) {
    console.error("Command error:", err);
    const msg = err?.message || "Ocurrió un error";
    if (i.deferred) i.editReply(`❌ ${msg}`);
    else
      i.reply({ content: `❌ ${msg}`, flags: MessageFlags.Ephemeral }).catch(
        () => {}
      );
  }
});

// ---------- mensajes normales ----------
client.on(Events.MessageCreate, async (msg) => {
  if (msg.author.bot || !msg.guild) return;
  if (msg.content.startsWith("/")) return;

  const lower = msg.content.toLowerCase();

  // 1) Triggers rápidos
  for (const t of qaPairs.triggers || []) {
    if (t.keywords.some((k) => lower.includes(k))) {
      try {
        if (config.autoGifReplies) {
          const gif = await searchGif(t.gifQuery || t.keywords[0]);
          if (gif) return msg.reply(`${t.reply}\n${gif}`);
        }
        return msg.reply(t.reply);
      } catch {
        return msg.reply(t.reply);
      }
    }
  }

  // 2) Solo si es MUY claro que preguntan por vos
  if (isAboutFernando(lower)) {
    const matches = [
      "fernando",
      "romera",
      "cumple",
      "bio",
      "gimnasio",
      "velocidad",
    ].filter((k) => lower.includes(k));
    if (matches.length >= 2) {
      const b = new Date(profile.birthday),
        now = new Date();
      let age = now.getFullYear() - b.getFullYear();
      const m = now.getMonth() - b.getMonth();
      if (m < 0 || (m === 0 && now.getDate() < b.getDate())) age--;
      return msg.reply(
        `Soy **${profile.name}** 🤖. Cumplo el ${new Date(
          profile.birthday
        ).toLocaleDateString("es-AR")} y tengo ${age} años.\nBio: ${
          profile.bio
        }`
      );
    }
  }

  // 3) Todo lo demás → IA general (sin tu bio)
  try {
    await msg.channel.sendTyping();
    const answer = await chatWithAI(msg.content, profile, {
      aboutFernando: false,
    });
    return msg.reply(answer);
  } catch (e) {
    console.error("[Chat IA ERROR]", e);
    return msg.reply("Ahora no puedo pensar 😵‍💫");
  }
});

// ---------- login ----------
client.login(TOKEN);

// (opcional) deploy manual: `node index.mjs deploy`
if (process.argv[2] === "deploy") {
  (async () => {
    try {
      const rest = new REST({ version: "10" }).setToken(TOKEN);
      if (!GUILD_ID) throw new Error("Falta GUILD_ID para deploy.");
      const app = await client.application?.fetch();
      await rest.put(Routes.applicationGuildCommands(app?.id, GUILD_ID), {
        body: commands,
      });
      console.log("Deploy OK");
    } finally {
      process.exit(0);
    }
  })();
}
